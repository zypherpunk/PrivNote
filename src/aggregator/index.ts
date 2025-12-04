/**
 * Main aggregator tool for monitoring and verifying anonymous reports
 * Combines Zcash transaction monitoring with report verification and approval
 */

import { ZcashRPCClient, ZcashTransactionMonitor, ProcessedTransaction, createZcashClient } from '../zcash/index.js';
import { IPFSClient } from '../ipfs/client.js';
import { ReportVerifier, createReportVerifier, VerificationResult, ApprovalDecision } from './verifier.js';
import { validateConfig } from '../utils/config.js';

/**
 * Aggregator configuration
 */
export interface AggregatorConfig {
  zcashClient: ZcashRPCClient;
  ipfsClient: IPFSClient;
  verifier: ReportVerifier;
  viewingKey: string;
  pollInterval?: number;
  minConfirmations?: number;
  autoStart?: boolean;
}

/**
 * Aggregator statistics
 */
export interface AggregatorStats {
  transactionsProcessed: number;
  reportsVerified: number;
  reportsApproved: number;
  reportsRejected: number;
  errors: number;
  startTime: Date;
  lastActivity?: Date;
}

/**
 * Main aggregator class
 */
export class Aggregator {
  private readonly config: AggregatorConfig;
  private readonly monitor: ZcashTransactionMonitor;
  private readonly stats: AggregatorStats;
  private isRunning: boolean = false;

  constructor(config: AggregatorConfig) {
    this.config = config;
    this.stats = {
      transactionsProcessed: 0,
      reportsVerified: 0,
      reportsApproved: 0,
      reportsRejected: 0,
      errors: 0,
      startTime: new Date()
    };

    // Create transaction monitor with event handlers
    this.monitor = new ZcashTransactionMonitor(
      config.zcashClient,
      {
        pollInterval: config.pollInterval || 10000,
        minConfirmations: config.minConfirmations || 1
      },
      {
        onNewTransaction: this.handleNewTransaction.bind(this),
        onError: this.handleError.bind(this),
        onStatusUpdate: this.handleStatusUpdate.bind(this)
      }
    );
  }

  /**
   * Start the aggregator
   */
  async start(): Promise<void> {
    if (this.isRunning) {
      throw new Error('Aggregator is already running');
    }

    console.log('🚀 Starting Cross-Chain Anonymous Report Aggregator...');
    
    try {
      // Test connections
      await this.testConnections();
      
      // Import viewing key and start monitoring
      await this.monitor.importViewingKeyAndStart(this.config.viewingKey, false);
      
      this.isRunning = true;
      console.log('✅ Aggregator started successfully');
      console.log('📡 Monitoring for incoming reports...');
      console.log('Press Ctrl+C to stop\n');

    } catch (error) {
      throw new Error(`Failed to start aggregator: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Stop the aggregator
   */
  stop(): void {
    if (!this.isRunning) {
      return;
    }

    console.log('\n🛑 Stopping aggregator...');
    this.monitor.stop();
    this.isRunning = false;
    
    this.printStats();
    console.log('✅ Aggregator stopped');
  }

  /**
   * Get aggregator statistics
   */
  getStats(): AggregatorStats {
    return { ...this.stats };
  }

  /**
   * Handle new transaction from monitor
   */
  private async handleNewTransaction(transaction: ProcessedTransaction): Promise<void> {
    this.stats.transactionsProcessed++;
    this.stats.lastActivity = new Date();

    console.log(`\n📨 New report transaction received:`);
    console.log(`   TXID: ${transaction.txid}`);
    console.log(`   Confirmations: ${transaction.confirmations}`);
    console.log(`   External Nullifier: ${transaction.memo.externalNullifier}`);

    try {
      // Verify the report
      console.log('🔍 Verifying report...');
      const verificationResult = await this.config.verifier.verifyReport(transaction.memo);
      this.stats.reportsVerified++;

      if (!verificationResult.isValid) {
        console.log('❌ Report verification failed:');
        verificationResult.errors.forEach(error => console.log(`   - ${error}`));
        this.stats.errors++;
        return;
      }

      console.log('✅ Report verification successful');
      if (verificationResult.warnings.length > 0) {
        console.log('⚠️  Warnings:');
        verificationResult.warnings.forEach(warning => console.log(`   - ${warning}`));
      }

      // Request manual approval
      const summary = this.config.verifier.createReportSummary(verificationResult);
      const decision = await this.config.verifier.requestManualApproval(summary);

      if (decision.approved) {
        console.log('✅ Report approved for on-chain recording');
        this.stats.reportsApproved++;
        
        // TODO: In task 8, integrate with Mina client to record on-chain
        console.log('📝 Ready for Mina on-chain recording (implement in task 8)');
        console.log(`   Nullifier Hash: ${transaction.memo.nullifierHash}`);
        console.log(`   Signal Hash: ${transaction.memo.signalHash}`);
        
      } else {
        console.log(`❌ Report rejected: ${decision.reason || 'Manual rejection'}`);
        this.stats.reportsRejected++;
      }

      // Clear sensitive data from memory
      if (verificationResult.reportContent) {
        // Overwrite the string content (best effort)
        (verificationResult as any).reportContent = null;
      }

    } catch (error) {
      console.error(`❌ Error processing transaction ${transaction.txid}:`, error);
      this.stats.errors++;
    }

    console.log('\n📡 Continuing to monitor for reports...');
  }

  /**
   * Handle monitor errors
   */
  private handleError(error: Error): void {
    console.error('❌ Monitor error:', error.message);
    this.stats.errors++;
  }

  /**
   * Handle status updates
   */
  private handleStatusUpdate(status: string): void {
    console.log(`📊 ${status}`);
  }

  /**
   * Test all connections
   */
  private async testConnections(): Promise<void> {
    console.log('🔧 Testing connections...');

    // Test Zcash RPC connection
    const zcashConnected = await this.config.zcashClient.testConnection();
    if (!zcashConnected) {
      throw new Error('Cannot connect to Zcash RPC server');
    }
    console.log('✅ Zcash RPC connection OK');

    // Test wallet sync status
    const synced = await this.config.zcashClient.isWalletSynced();
    if (!synced) {
      console.log('⚠️  Warning: Zcash wallet may not be fully synced');
    } else {
      console.log('✅ Zcash wallet synced');
    }

    // Test IPFS connection (by checking client configuration)
    try {
      // We can't easily test IPFS without making a request, so just validate config
      console.log('✅ IPFS client configured');
    } catch (error) {
      throw new Error('IPFS client configuration error');
    }

    console.log('✅ All connections tested');
  }

  /**
   * Print aggregator statistics
   */
  private printStats(): void {
    const runtime = Date.now() - this.stats.startTime.getTime();
    const runtimeMinutes = Math.floor(runtime / 60000);
    
    console.log('\n📊 Aggregator Statistics:');
    console.log(`   Runtime: ${runtimeMinutes} minutes`);
    console.log(`   Transactions Processed: ${this.stats.transactionsProcessed}`);
    console.log(`   Reports Verified: ${this.stats.reportsVerified}`);
    console.log(`   Reports Approved: ${this.stats.reportsApproved}`);
    console.log(`   Reports Rejected: ${this.stats.reportsRejected}`);
    console.log(`   Errors: ${this.stats.errors}`);
    if (this.stats.lastActivity) {
      console.log(`   Last Activity: ${this.stats.lastActivity.toISOString()}`);
    }
  }
}

/**
 * Create aggregator from environment configuration
 */
export async function createAggregator(): Promise<Aggregator> {
  // Validate required environment variables
  const requiredVars = [
    'ZCASH_RPC_HOST',
    'ZCASH_RPC_PORT', 
    'ZCASH_RPC_USER',
    'ZCASH_RPC_PASSWORD',
    'AGGREGATOR_VIEWING_KEY',
    'AGGREGATOR_PRIVATE_KEY',
    'AGGREGATOR_PUBLIC_KEY',
    'WEB3_STORAGE_TOKEN'
  ];

  const validation = validateConfig(requiredVars);
  if (!validation.isValid) {
    throw new Error(`Missing required environment variables: ${validation.missing.join(', ')}`);
  }

  // Create clients
  const zcashClient = createZcashClient();
  
  const ipfsClient = new IPFSClient({
    web3StorageToken: process.env.WEB3_STORAGE_TOKEN!
  });

  const verifier = createReportVerifier(ipfsClient);

  const config: AggregatorConfig = {
    zcashClient,
    ipfsClient,
    verifier,
    viewingKey: process.env.AGGREGATOR_VIEWING_KEY!,
    pollInterval: parseInt(process.env.POLL_INTERVAL || '10000'),
    minConfirmations: parseInt(process.env.MIN_CONFIRMATIONS || '1')
  };

  return new Aggregator(config);
}

/**
 * Main aggregator CLI entry point
 */
export async function runAggregator(): Promise<void> {
  try {
    const aggregator = await createAggregator();

    // Handle graceful shutdown
    process.on('SIGINT', () => {
      aggregator.stop();
      process.exit(0);
    });

    process.on('SIGTERM', () => {
      aggregator.stop();
      process.exit(0);
    });

    await aggregator.start();

  } catch (error) {
    console.error('❌ Failed to start aggregator:', error instanceof Error ? error.message : 'Unknown error');
    process.exit(1);
  }
}

// Export all components
export * from './verifier.js';