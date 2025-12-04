/**
 * Report verification and approval system for aggregator
 * Handles IPFS payload fetching, decryption, and cryptographic verification
 */

import { IPFSClient } from '../ipfs/client.js';
import { sealedBoxDecrypt } from '../crypto/encryption.js';
import { generateSignalHash, validateHashFormat } from '../crypto/hashing.js';
import { MemoData } from '../zcash/memo.js';

/**
 * Report verification configuration
 */
export interface VerifierConfig {
  aggregatorPrivateKey: string;
  aggregatorPublicKey: string;
  ipfsClient: IPFSClient;
  maxReportSize?: number; // Maximum report size in bytes
  timeout?: number; // Verification timeout in milliseconds
}

/**
 * Verification result
 */
export interface VerificationResult {
  isValid: boolean;
  reportContent?: string;
  errors: string[];
  warnings: string[];
  memo: MemoData;
  cid: string;
  verifiedAt: Date;
}

/**
 * Approval decision
 */
export interface ApprovalDecision {
  approved: boolean;
  reason?: string;
  decidedAt: Date;
  decidedBy: string;
}

/**
 * Report summary for manual review
 */
export interface ReportSummary {
  cid: string;
  nullifierHash: string;
  signalHash: string;
  externalNullifier: string;
  reportSize: number;
  verificationStatus: 'valid' | 'invalid' | 'warning';
  errors: string[];
  warnings: string[];
}

/**
 * Report verifier class
 */
export class ReportVerifier {
  private readonly config: Required<VerifierConfig>;

  constructor(config: VerifierConfig) {
    this.config = {
      maxReportSize: 1024 * 1024, // 1MB default
      timeout: 30000, // 30 seconds default
      ...config
    };

    this.validateConfig();
  }

  /**
   * Verify a report from memo data
   */
  async verifyReport(memo: MemoData): Promise<VerificationResult> {
    const result: VerificationResult = {
      isValid: false,
      errors: [],
      warnings: [],
      memo,
      cid: memo.cid,
      verifiedAt: new Date()
    };

    try {
      // Step 1: Validate memo structure
      this.validateMemoStructure(memo, result);

      // Step 2: Fetch encrypted report from IPFS
      const encryptedData = await this.fetchReportFromIPFS(memo.cid, result);
      if (!encryptedData) {
        return result;
      }

      // Step 3: Decrypt report content
      const reportContent = await this.decryptReport(encryptedData, result);
      if (!reportContent) {
        return result;
      }

      // Step 4: Verify cryptographic commitments
      await this.verifyCryptographicCommitments(memo, reportContent, result);

      // Step 5: Validate report content
      this.validateReportContent(reportContent, result);

      // Set final validation status
      result.isValid = result.errors.length === 0;
      if (result.isValid) {
        result.reportContent = reportContent;
      }

    } catch (error) {
      result.errors.push(`Verification failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
      result.isValid = false;
    }

    return result;
  }

  /**
   * Create report summary for manual review (without exposing content)
   */
  createReportSummary(verificationResult: VerificationResult): ReportSummary {
    const reportSize = verificationResult.reportContent 
      ? Buffer.from(verificationResult.reportContent, 'utf8').length 
      : 0;

    let status: 'valid' | 'invalid' | 'warning' = 'invalid';
    if (verificationResult.isValid) {
      status = verificationResult.warnings.length > 0 ? 'warning' : 'valid';
    }

    return {
      cid: verificationResult.cid,
      nullifierHash: verificationResult.memo.nullifierHash,
      signalHash: verificationResult.memo.signalHash,
      externalNullifier: verificationResult.memo.externalNullifier,
      reportSize,
      verificationStatus: status,
      errors: [...verificationResult.errors],
      warnings: [...verificationResult.warnings]
    };
  }

  /**
   * Request manual approval for a verified report
   */
  async requestManualApproval(summary: ReportSummary): Promise<ApprovalDecision> {
    console.log('\n=== REPORT VERIFICATION SUMMARY ===');
    console.log(`CID: ${summary.cid}`);
    console.log(`Nullifier Hash: ${summary.nullifierHash}`);
    console.log(`Signal Hash: ${summary.signalHash}`);
    console.log(`External Nullifier: ${summary.externalNullifier}`);
    console.log(`Report Size: ${summary.reportSize} bytes`);
    console.log(`Verification Status: ${summary.verificationStatus.toUpperCase()}`);

    if (summary.errors.length > 0) {
      console.log('\nERRORS:');
      summary.errors.forEach(error => console.log(`  - ${error}`));
    }

    if (summary.warnings.length > 0) {
      console.log('\nWARNINGS:');
      summary.warnings.forEach(warning => console.log(`  - ${warning}`));
    }

    console.log('\n=== APPROVAL DECISION REQUIRED ===');
    console.log('Please review the report verification summary above.');
    console.log('Type "approve" to approve this report for on-chain recording.');
    console.log('Type "reject" to reject this report.');
    console.log('Type "quit" to exit the aggregator.');

    return new Promise((resolve) => {
      const readline = require('readline');
      const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout
      });

      const askForDecision = () => {
        rl.question('\nDecision (approve/reject/quit): ', (answer: string) => {
          const decision = answer.trim().toLowerCase();
          
          switch (decision) {
            case 'approve':
              rl.close();
              resolve({
                approved: true,
                decidedAt: new Date(),
                decidedBy: 'manual-review'
              });
              break;
              
            case 'reject':
              rl.question('Reason for rejection (optional): ', (reason: string) => {
                rl.close();
                resolve({
                  approved: false,
                  reason: reason.trim() || 'Manual rejection',
                  decidedAt: new Date(),
                  decidedBy: 'manual-review'
                });
              });
              break;
              
            case 'quit':
              rl.close();
              console.log('Exiting aggregator...');
              process.exit(0);
              break;
              
            default:
              console.log('Invalid decision. Please type "approve", "reject", or "quit".');
              askForDecision();
          }
        });
      };

      askForDecision();
    });
  }

  /**
   * Validate memo structure
   */
  private validateMemoStructure(memo: MemoData, result: VerificationResult): void {
    if (!memo.cid || typeof memo.cid !== 'string') {
      result.errors.push('Invalid CID in memo');
    }

    if (!memo.nullifierHash || !validateHashFormat(memo.nullifierHash)) {
      result.errors.push('Invalid nullifier hash format');
    }

    if (!memo.signalHash || !validateHashFormat(memo.signalHash)) {
      result.errors.push('Invalid signal hash format');
    }

    if (!memo.externalNullifier || typeof memo.externalNullifier !== 'string') {
      result.errors.push('Invalid external nullifier');
    }

    // Validate CID format
    if (memo.cid && !memo.cid.match(/^(Qm|bafy|bafk|bafz|f0)/)) {
      result.errors.push('Invalid CID format');
    }
  }

  /**
   * Fetch encrypted report from IPFS
   */
  private async fetchReportFromIPFS(cid: string, result: VerificationResult): Promise<Uint8Array | null> {
    try {
      const retrievalResult = await this.config.ipfsClient.retrieveReport(cid);
      
      if (retrievalResult.data.length > this.config.maxReportSize) {
        result.errors.push(`Report size (${retrievalResult.data.length} bytes) exceeds maximum (${this.config.maxReportSize} bytes)`);
        return null;
      }

      return retrievalResult.data;
    } catch (error) {
      result.errors.push(`Failed to fetch report from IPFS: ${error instanceof Error ? error.message : 'Unknown error'}`);
      return null;
    }
  }

  /**
   * Decrypt report content
   */
  private async decryptReport(encryptedData: Uint8Array, result: VerificationResult): Promise<string | null> {
    try {
      // Convert Uint8Array to hex string for decryption
      const hexData = Array.from(encryptedData)
        .map(b => b.toString(16).padStart(2, '0'))
        .join('');

      const decryptedContent = await sealedBoxDecrypt(
        hexData,
        this.config.aggregatorPublicKey,
        this.config.aggregatorPrivateKey
      );

      return decryptedContent;
    } catch (error) {
      result.errors.push(`Failed to decrypt report: ${error instanceof Error ? error.message : 'Unknown error'}`);
      return null;
    }
  }

  /**
   * Verify cryptographic commitments
   */
  private async verifyCryptographicCommitments(
    memo: MemoData, 
    reportContent: string, 
    result: VerificationResult
  ): Promise<void> {
    try {
      // Verify signal hash matches CID
      const expectedSignalHash = generateSignalHash(memo.cid);
      if (memo.signalHash !== expectedSignalHash) {
        result.errors.push(`Signal hash mismatch: expected ${expectedSignalHash}, got ${memo.signalHash}`);
      }

      // Note: We cannot verify nullifier hash without the reporter's secret
      // This is by design to preserve anonymity
      result.warnings.push('Nullifier hash cannot be independently verified (preserves anonymity)');

    } catch (error) {
      result.errors.push(`Cryptographic verification failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Validate report content structure
   */
  private validateReportContent(reportContent: string, result: VerificationResult): void {
    try {
      // Try to parse as JSON to validate structure
      const parsed = JSON.parse(reportContent);
      
      // Basic validation of expected fields
      if (!parsed.timestamp) {
        result.warnings.push('Report missing timestamp field');
      }
      
      if (!parsed.content) {
        result.warnings.push('Report missing content field');
      }
      
      if (!parsed.reportType) {
        result.warnings.push('Report missing reportType field');
      }

    } catch (error) {
      // Not JSON, treat as plain text (still valid)
      result.warnings.push('Report content is not structured JSON');
    }

    // Check for minimum content length
    if (reportContent.length < 10) {
      result.warnings.push('Report content appears to be very short');
    }
  }

  /**
   * Validate configuration
   */
  private validateConfig(): void {
    if (!this.config.aggregatorPrivateKey) {
      throw new Error('Aggregator private key is required');
    }

    if (!this.config.aggregatorPublicKey) {
      throw new Error('Aggregator public key is required');
    }

    if (!this.config.ipfsClient) {
      throw new Error('IPFS client is required');
    }
  }
}

/**
 * Create report verifier from environment variables
 */
export function createReportVerifier(ipfsClient: IPFSClient): ReportVerifier {
  const config: VerifierConfig = {
    aggregatorPrivateKey: process.env.AGGREGATOR_PRIVATE_KEY || '',
    aggregatorPublicKey: process.env.AGGREGATOR_PUBLIC_KEY || '',
    ipfsClient
  };

  if (!config.aggregatorPrivateKey) {
    throw new Error('AGGREGATOR_PRIVATE_KEY environment variable is required');
  }

  if (!config.aggregatorPublicKey) {
    throw new Error('AGGREGATOR_PUBLIC_KEY environment variable is required');
  }

  return new ReportVerifier(config);
}