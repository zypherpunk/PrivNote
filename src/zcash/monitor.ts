/**
 * Zcash transaction monitor for aggregator
 * Polls for incoming shielded transactions and processes memos
 */

import { ZcashRPCClient, ShieldedNote } from './client.js';
import { MemoData } from './memo.js';

/**
 * Transaction monitoring configuration
 */
export interface MonitorConfig {
  pollInterval: number; // Polling interval in milliseconds
  minConfirmations: number; // Minimum confirmations required
  maxRetries: number; // Maximum retry attempts for failed operations
  retryDelay: number; // Delay between retries in milliseconds
}

/**
 * Processed transaction with memo data
 */
export interface ProcessedTransaction {
  txid: string;
  amount: number;
  confirmations: number;
  blockheight?: number | undefined;
  blocktime?: number | undefined;
  memo: MemoData;
  rawMemo: string;
}

/**
 * Transaction monitor event handlers
 */
export interface MonitorEventHandlers {
  onNewTransaction?: (transaction: ProcessedTransaction) => Promise<void>;
  onError?: (error: Error) => void;
  onStatusUpdate?: (status: string) => void;
}

/**
 * Zcash transaction monitor
 */
export class ZcashTransactionMonitor {
  private readonly client: ZcashRPCClient;
  private readonly config: MonitorConfig;
  private readonly handlers: MonitorEventHandlers;
  private isRunning: boolean = false;
  private lastProcessedHeight: number = 0;
  private processedTxids: Set<string> = new Set();
  private monitorInterval?: NodeJS.Timeout | undefined;

  constructor(
    client: ZcashRPCClient,
    config: Partial<MonitorConfig> = {},
    handlers: MonitorEventHandlers = {}
  ) {
    this.client = client;
    this.config = {
      pollInterval: 10000, // 10 seconds
      minConfirmations: 1,
      maxRetries: 3,
      retryDelay: 5000, // 5 seconds
      ...config
    };
    this.handlers = handlers;
  }

  /**
   * Start monitoring for transactions
   */
  async start(): Promise<void> {
    if (this.isRunning) {
      throw new Error('Monitor is already running');
    }

    this.handlers.onStatusUpdate?.('Starting transaction monitor...');

    // Test connection first
    const connected = await this.client.testConnection();
    if (!connected) {
      throw new Error('Cannot connect to Zcash RPC server');
    }

    // Check if wallet is synced
    const synced = await this.client.isWalletSynced();
    if (!synced) {
      this.handlers.onStatusUpdate?.('Warning: Wallet may not be fully synced');
    }

    // Get current blockchain height
    try {
      const info = await this.client.getBlockchainInfo();
      this.lastProcessedHeight = info.blocks;
      this.handlers.onStatusUpdate?.(`Starting from block height: ${this.lastProcessedHeight}`);
    } catch (error) {
      this.handlers.onError?.(new Error(`Failed to get blockchain info: ${error instanceof Error ? error.message : 'Unknown error'}`));
    }

    this.isRunning = true;
    this.handlers.onStatusUpdate?.('Transaction monitor started');

    // Start polling
    this.monitorInterval = setInterval(() => {
      this.pollTransactions().catch(error => {
        this.handlers.onError?.(error);
      });
    }, this.config.pollInterval);

    // Do initial poll
    await this.pollTransactions();
  }

  /**
   * Stop monitoring
   */
  stop(): void {
    if (!this.isRunning) {
      return;
    }

    this.isRunning = false;
    
    if (this.monitorInterval) {
      clearInterval(this.monitorInterval);
      this.monitorInterval = undefined;
    }

    this.handlers.onStatusUpdate?.('Transaction monitor stopped');
  }

  /**
   * Poll for new transactions
   */
  private async pollTransactions(): Promise<void> {
    if (!this.isRunning) {
      return;
    }

    try {
      // Get received notes
      const notes = await this.client.listReceivedNotes(this.config.minConfirmations, true);
      
      // Filter for new transactions with valid memos
      const newTransactions = notes.filter(note => 
        !this.processedTxids.has(note.txid) && 
        note.memoDecoded !== undefined &&
        note.confirmations >= this.config.minConfirmations
      );

      if (newTransactions.length > 0) {
        this.handlers.onStatusUpdate?.(`Found ${newTransactions.length} new transaction(s) with memos`);
      }

      // Process each new transaction
      for (const note of newTransactions) {
        await this.processTransaction(note);
      }

    } catch (error) {
      this.handlers.onError?.(new Error(`Failed to poll transactions: ${error instanceof Error ? error.message : 'Unknown error'}`));
    }
  }

  /**
   * Process a single transaction
   */
  private async processTransaction(note: ShieldedNote): Promise<void> {
    if (!note.memoDecoded) {
      return;
    }

    try {
      const processedTx: ProcessedTransaction = {
        txid: note.txid,
        amount: note.amount,
        confirmations: note.confirmations,
        blockheight: note.blockheight,
        blocktime: note.blocktime,
        memo: note.memoDecoded,
        rawMemo: note.memo
      };

      // Mark as processed
      this.processedTxids.add(note.txid);

      // Call handler
      if (this.handlers.onNewTransaction) {
        await this.handlers.onNewTransaction(processedTx);
      }

      this.handlers.onStatusUpdate?.(`Processed transaction: ${note.txid.substring(0, 16)}...`);

    } catch (error) {
      this.handlers.onError?.(new Error(`Failed to process transaction ${note.txid}: ${error instanceof Error ? error.message : 'Unknown error'}`));
    }
  }

  /**
   * Import viewing key and start monitoring
   */
  async importViewingKeyAndStart(viewingKey: string, rescan: boolean = false): Promise<void> {
    this.handlers.onStatusUpdate?.('Importing viewing key...');
    
    try {
      await this.client.importViewingKey(viewingKey, rescan);
      this.handlers.onStatusUpdate?.('Viewing key imported successfully');
      
      if (rescan) {
        this.handlers.onStatusUpdate?.('Rescanning blockchain (this may take a while)...');
        // Wait a bit for rescan to start
        await new Promise(resolve => setTimeout(resolve, 2000));
      }
      
      await this.start();
    } catch (error) {
      throw new Error(`Failed to import viewing key: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Get monitor status
   */
  getStatus(): { isRunning: boolean; processedCount: number; lastHeight: number } {
    return {
      isRunning: this.isRunning,
      processedCount: this.processedTxids.size,
      lastHeight: this.lastProcessedHeight
    };
  }

  /**
   * Clear processed transaction cache
   */
  clearProcessedCache(): void {
    this.processedTxids.clear();
    this.handlers.onStatusUpdate?.('Processed transaction cache cleared');
  }

  /**
   * Manually check for transactions (one-time poll)
   */
  async checkOnce(): Promise<ProcessedTransaction[]> {
    const notes = await this.client.listReceivedNotes(this.config.minConfirmations, true);
    
    const transactions: ProcessedTransaction[] = [];
    
    for (const note of notes) {
      if (note.memoDecoded) {
        transactions.push({
          txid: note.txid,
          amount: note.amount,
          confirmations: note.confirmations,
          blockheight: note.blockheight,
          blocktime: note.blocktime,
          memo: note.memoDecoded,
          rawMemo: note.memo
        });
      }
    }
    
    return transactions;
  }
}

/**
 * Create transaction monitor with default configuration
 */
export function createTransactionMonitor(
  client: ZcashRPCClient,
  handlers: MonitorEventHandlers = {}
): ZcashTransactionMonitor {
  return new ZcashTransactionMonitor(client, {}, handlers);
}