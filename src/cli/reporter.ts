#!/usr/bin/env node

import { Command } from 'commander';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { loadIPFSConfig, loadEncryptionKeys, loadSystemConfig } from '../utils/config.js';
import { sealedBoxEncrypt, generateReporterSecret } from '../crypto/encryption.js';
import { IPFSClient } from '../ipfs/client.js';
import { generateNullifierHash, generateSignalHash } from '../crypto/hashing.js';
import { sanitizeForLogging } from '../utils/validation.js';
import { MemoBuilder, MemoData, MemoResult } from '../zcash/memo.js';

interface ReportSubmissionOptions {
  reportFile: string;
  reporterSecret?: string;
  output?: string;
  verbose?: boolean;
}

interface ReportSubmissionResult {
  cid: string;
  nullifierHash: string;
  signalHash: string;
  externalNullifier: string;
  uploadedAt: Date;
  memo: MemoResult;
}

/**
 * Reporter CLI tool for submitting encrypted reports to IPFS
 */
class ReporterCLI {
  private program: Command;

  constructor() {
    this.program = new Command();
    this.setupCommands();
  }

  private setupCommands(): void {
    this.program
      .name('reporter')
      .description('Cross-chain anonymous report submission tool')
      .version('1.0.0');

    this.program
      .command('submit')
      .description('Submit an encrypted report to IPFS')
      .requiredOption('-f, --report-file <file>', 'Path to the report file to submit')
      .option('-s, --reporter-secret <secret>', 'Reporter secret (hex string). If not provided, a random one will be generated')
      .option('-o, --output <file>', 'Output file for submission details (JSON format)')
      .option('-v, --verbose', 'Enable verbose logging')
      .action(async (options: ReportSubmissionOptions) => {
        try {
          await this.submitReport(options);
        } catch (error) {
          console.error('Error:', error instanceof Error ? error.message : 'Unknown error');
          process.exit(1);
        }
      });

    this.program
      .command('generate-secret')
      .description('Generate a new reporter secret')
      .action(async () => {
        try {
          const secret = await generateReporterSecret();
          console.log('Generated reporter secret:', secret);
          console.log('\nIMPORTANT: Save this secret securely. You will need it to generate consistent nullifiers.');
        } catch (error) {
          console.error('Error generating secret:', error instanceof Error ? error.message : 'Unknown error');
          process.exit(1);
        }
      });
  }

  private async submitReport(options: ReportSubmissionOptions): Promise<void> {
    if (options.verbose) {
      console.log('Starting report submission...');
      console.log('Options:', sanitizeForLogging(options));
    }

    // Validate environment configuration
    const ipfsConfig = loadIPFSConfig();
    const encryptionKeys = loadEncryptionKeys();
    const systemConfig = loadSystemConfig();

    if (options.verbose) {
      console.log('Configuration loaded successfully');
    }

    // Generate or use provided reporter secret
    const reporterSecret = options.reporterSecret || await generateReporterSecret();
    
    if (!options.reporterSecret && options.verbose) {
      console.log('Generated new reporter secret:', reporterSecret);
      console.log('IMPORTANT: Save this secret if you need to generate consistent nullifiers');
    }

    // Read and validate report file
    const reportPath = resolve(options.reportFile);
    let reportContent: string;
    
    try {
      reportContent = readFileSync(reportPath, 'utf-8');
    } catch (error) {
      throw new Error(`Failed to read report file: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }

    if (!reportContent.trim()) {
      throw new Error('Report file is empty');
    }

    if (options.verbose) {
      console.log(`Report file read successfully (${reportContent.length} characters)`);
    }

    // Create report object with metadata
    const reportData = {
      content: reportContent,
      timestamp: new Date().toISOString(),
      reportType: 'incident',
      metadata: {
        version: '1.0',
        schema: 'report-v1',
        submittedBy: 'reporter-cli'
      }
    };

    // Encrypt report using aggregator's public key
    if (options.verbose) {
      console.log('Encrypting report...');
    }

    const encryptedReport = await sealedBoxEncrypt(reportData, encryptionKeys.publicKey);
    const encryptedBytes = Buffer.from(encryptedReport, 'hex');

    // Upload to IPFS
    if (options.verbose) {
      console.log('Uploading to IPFS...');
    }

    const ipfsClient = new IPFSClient({
      web3StorageToken: ipfsConfig.web3StorageToken,
      retryAttempts: 3,
      timeout: 30000
    });

    const uploadResult = await ipfsClient.uploadReport(
      new Uint8Array(encryptedBytes),
      `report-${Date.now()}.enc`
    );

    if (options.verbose) {
      console.log(`Upload successful. CID: ${uploadResult.cid}`);
    }

    // Generate cryptographic commitments
    if (options.verbose) {
      console.log('Generating cryptographic commitments...');
    }

    const nullifierHash = generateNullifierHash(reporterSecret, systemConfig.externalNullifier);
    const signalHash = generateSignalHash(uploadResult.cid);

    // Build memo JSON with size validation and IPFS fallback
    if (options.verbose) {
      console.log('Building Zcash memo...');
    }

    const memoData: MemoData = {
      cid: uploadResult.cid,
      nullifierHash,
      signalHash,
      externalNullifier: systemConfig.externalNullifier
    };

    const memoBuilder = new MemoBuilder({ 
      maxMemoSize: 512,
      ipfsClient: ipfsClient 
    });

    const memoResult = await memoBuilder.buildMemo(memoData);

    if (options.verbose) {
      console.log(`Memo built successfully (${memoResult.size} bytes, fallback: ${memoResult.usedFallback})`);
      if (memoResult.usedFallback) {
        console.log(`Fallback CID: ${memoResult.fallbackCid}`);
      }
    }

    // Prepare submission result
    const result: ReportSubmissionResult = {
      cid: uploadResult.cid,
      nullifierHash,
      signalHash,
      externalNullifier: systemConfig.externalNullifier,
      uploadedAt: uploadResult.uploadedAt,
      memo: memoResult
    };

    // Output results
    console.log('\n=== Report Submission Successful ===');
    console.log(`CID: ${result.cid}`);
    console.log(`Nullifier Hash: ${result.nullifierHash}`);
    console.log(`Signal Hash: ${result.signalHash}`);
    console.log(`External Nullifier: ${result.externalNullifier}`);
    console.log(`Uploaded At: ${result.uploadedAt.toISOString()}`);
    
    console.log('\n=== Zcash Memo Information ===');
    console.log(`Memo Size: ${result.memo.size} bytes`);
    console.log(`Used IPFS Fallback: ${result.memo.usedFallback}`);
    if (result.memo.usedFallback) {
      console.log(`Fallback CID: ${result.memo.fallbackCid}`);
    }
    console.log(`Hex-Encoded Memo: ${result.memo.hexEncoded}`);

    if (!options.reporterSecret) {
      console.log(`\nReporter Secret: ${reporterSecret}`);
      console.log('IMPORTANT: Save this secret securely for future submissions');
    }

    // Save to output file if specified
    if (options.output) {
      const outputData = {
        ...result,
        reporterSecret: options.reporterSecret ? '[PROVIDED]' : reporterSecret
      };

      try {
        const { writeFileSync } = await import('fs');
        writeFileSync(options.output, JSON.stringify(outputData, null, 2));
        console.log(`\nSubmission details saved to: ${options.output}`);
      } catch (error) {
        console.warn(`Warning: Failed to save output file: ${error instanceof Error ? error.message : 'Unknown error'}`);
      }
    }

    console.log('\nNext steps:');
    console.log('1. Use the hex-encoded memo in a Zcash Sapling transaction:');
    console.log(`   zcash-cli z_sendmany "fromaddress" '[{"address":"${process.env.AGGREGATOR_SAPLING_ADDRESS || 'AGGREGATOR_ADDRESS'}","amount":0.0001,"memo":"${result.memo.hexEncoded}"}]'`);
    console.log('2. The aggregator will monitor for incoming transactions and process your report');
    console.log('3. After verification, the nullifier will be recorded on Mina blockchain');
  }

  public run(): void {
    this.program.parse();
  }
}

// Run CLI if this file is executed directly
if (import.meta.url === `file://${process.argv[1]}`) {
  const cli = new ReporterCLI();
  cli.run();
}

export { ReporterCLI, ReportSubmissionResult };