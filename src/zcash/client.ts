/**
 * Zcash RPC client for regtest network operations
 * Handles viewing key import, transaction monitoring, and memo decryption
 */

import { MemoData } from './memo.js';
import { ValidationError, createErrorMessage } from '../utils/validation.js';

/**
 * Zcash RPC error class
 */
export class ZcashRPCError extends Error {
  constructor(
    message: string,
    public code?: number,
    public method?: string,
    public retryable: boolean = false
  ) {
    super(message);
    this.name = 'ZcashRPCError';
  }
}

/**
 * Zcash RPC configuration
 */
export interface ZcashRPCConfig {
  host: string;
  port: number;
  username: string;
  password: string;
  timeout?: number;
}

/**
 * Zcash transaction with memo data
 */
export interface ZcashTransaction {
  txid: string;
  amount: number;
  memo?: string;
  confirmations: number;
  blockheight?: number;
  blocktime?: number;
  change: boolean;
}

/**
 * Shielded note information
 */
export interface ShieldedNote {
  txid: string;
  jsindex: number;
  jsoutindex: number;
  confirmations: number;
  blockheight?: number;
  blocktime?: number;
  change: boolean;
  amount: number;
  memo: string;
  memoDecoded?: MemoData;
}

/**
 * Zcash RPC client for interacting with zcashd
 */
export class ZcashRPCClient {
  private readonly config: ZcashRPCConfig;
  private readonly baseUrl: string;

  constructor(config: ZcashRPCConfig) {
    // Validate configuration
    if (!config.host || typeof config.host !== 'string') {
      throw new ZcashRPCError('RPC host is required', undefined, undefined, false);
    }

    if (!config.port || config.port < 1 || config.port > 65535) {
      throw new ZcashRPCError(`Invalid RPC port: ${config.port}`, undefined, undefined, false);
    }

    if (!config.username || !config.password) {
      throw new ZcashRPCError('RPC username and password are required', undefined, undefined, false);
    }

    this.config = {
      timeout: 30000,
      ...config
    };

    // Validate timeout
    if (this.config.timeout! < 1000 || this.config.timeout! > 300000) {
      throw new ZcashRPCError(
        `Invalid timeout: ${this.config.timeout}ms (must be 1000-300000)`,
        undefined,
        undefined,
        false
      );
    }

    this.baseUrl = `http://${config.host}:${config.port}`;
  }

  /**
   * Make RPC call to zcashd with comprehensive error handling
   */
  private async rpcCall(method: string, params: any[] = []): Promise<any> {
    if (!method || typeof method !== 'string') {
      throw new ZcashRPCError('RPC method is required', undefined, method, false);
    }

    const auth = Buffer.from(`${this.config.username}:${this.config.password}`).toString('base64');
    const requestId = Date.now();
    
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), this.config.timeout!);

      const response = await fetch(this.baseUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Basic ${auth}`
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: requestId,
          method,
          params
        }),
        signal: controller.signal
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        const isRetryable = response.status >= 500 || response.status === 429;
        
        throw new ZcashRPCError(
          `RPC call failed: ${response.status} ${response.statusText}`,
          response.status,
          method,
          isRetryable
        );
      }

      let result;
      try {
        result = await response.json();
      } catch (parseError) {
        throw new ZcashRPCError(
          `Invalid JSON response from RPC server`,
          undefined,
          method,
          true
        );
      }
      
      if (result.error) {
        const isRetryable = this.isRetryableRPCError(result.error.code);
        
        throw new ZcashRPCError(
          `RPC error: ${result.error.message}`,
          result.error.code,
          method,
          isRetryable
        );
      }

      return result.result;
    } catch (error) {
      if (error instanceof ZcashRPCError) {
        throw error;
      }

      // Handle fetch errors
      if (error instanceof Error) {
        if (error.name === 'AbortError') {
          throw new ZcashRPCError(
            `RPC call timeout after ${this.config.timeout}ms`,
            undefined,
            method,
            true
          );
        }

        if (error.message.includes('ECONNREFUSED') || error.message.includes('fetch')) {
          throw new ZcashRPCError(
            `Cannot connect to zcashd at ${this.baseUrl}. Is zcashd running?`,
            undefined,
            method,
            true
          );
        }
      }

      throw new ZcashRPCError(
        `RPC call failed: ${error instanceof Error ? error.message : 'Unknown error'}`,
        undefined,
        method,
        true
      );
    }
  }

  /**
   * Determine if RPC error code indicates a retryable condition
   */
  private isRetryableRPCError(code: number): boolean {
    // Common retryable RPC error codes
    const retryableCodes = [
      -28, // Verifying blocks
      -10, // Node is not ready
      -1,  // Miscellaneous error (sometimes temporary)
    ];

    return retryableCodes.includes(code);
  }

  /**
   * Import viewing key into wallet with validation
   */
  async importViewingKey(viewingKey: string, rescan: boolean = false): Promise<void> {
    if (!viewingKey || typeof viewingKey !== 'string') {
      throw new ZcashRPCError('Viewing key is required', undefined, 'z_importviewingkey', false);
    }

    if (!viewingKey.startsWith('zxviews1')) {
      throw new ZcashRPCError(
        `Invalid viewing key format: ${viewingKey}. Expected format starting with 'zxviews1'`,
        undefined,
        'z_importviewingkey',
        false
      );
    }

    try {
      await this.rpcCall('z_importviewingkey', [viewingKey, rescan ? 'yes' : 'no']);
    } catch (error) {
      if (error instanceof ZcashRPCError) {
        // Add context to the error
        throw new ZcashRPCError(
          `Failed to import viewing key: ${error.message}`,
          error.code,
          error.method,
          error.retryable
        );
      }
      
      throw new ZcashRPCError(
        `Failed to import viewing key: ${error instanceof Error ? error.message : 'Unknown error'}`,
        undefined,
        'z_importviewingkey',
        true
      );
    }
  }

  /**
   * List received notes for shielded addresses with validation
   */
  async listReceivedNotes(minConfirmations: number = 1, includeWatchOnly: boolean = true): Promise<ShieldedNote[]> {
    if (minConfirmations < 0 || minConfirmations > 1000) {
      throw new ZcashRPCError(
        `Invalid minConfirmations: ${minConfirmations} (must be 0-1000)`,
        undefined,
        'z_listreceivedbyaddress',
        false
      );
    }

    try {
      const notes = await this.rpcCall('z_listreceivedbyaddress', [undefined, minConfirmations, includeWatchOnly]);
      
      if (!Array.isArray(notes)) {
        throw new ZcashRPCError(
          'Invalid response format: expected array of notes',
          undefined,
          'z_listreceivedbyaddress',
          true
        );
      }

      return notes.map((note: any, index: number) => {
        try {
          const shieldedNote: ShieldedNote = {
            txid: note.txid || '',
            jsindex: note.jsindex || 0,
            jsoutindex: note.jsoutindex || 0,
            confirmations: note.confirmations || 0,
            blockheight: note.blockheight,
            blocktime: note.blocktime,
            change: note.change || false,
            amount: note.amount || 0,
            memo: note.memo || ''
          };
          
          const decodedMemo = this.decodeMemo(note.memo);
          if (decodedMemo) {
            shieldedNote.memoDecoded = decodedMemo;
          }
          
          return shieldedNote;
        } catch (error) {
          throw new ZcashRPCError(
            `Invalid note format at index ${index}: ${error instanceof Error ? error.message : 'Unknown error'}`,
            undefined,
            'z_listreceivedbyaddress',
            false
          );
        }
      });
    } catch (error) {
      if (error instanceof ZcashRPCError) {
        throw error;
      }
      
      throw new ZcashRPCError(
        `Failed to list received notes: ${error instanceof Error ? error.message : 'Unknown error'}`,
        undefined,
        'z_listreceivedbyaddress',
        true
      );
    }
  }

  /**
   * Get transaction details
   */
  async getTransaction(txid: string): Promise<any> {
    try {
      return await this.rpcCall('gettransaction', [txid]);
    } catch (error) {
      throw new Error(`Failed to get transaction ${txid}: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Get blockchain info
   */
  async getBlockchainInfo(): Promise<any> {
    try {
      return await this.rpcCall('getblockchaininfo');
    } catch (error) {
      throw new Error(`Failed to get blockchain info: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Check if wallet is synced
   */
  async isWalletSynced(): Promise<boolean> {
    try {
      const info = await this.getBlockchainInfo();
      return info.verificationprogress >= 0.99999;
    } catch (error) {
      return false;
    }
  }

  /**
   * Decode memo from hex string
   */
  private decodeMemo(hexMemo: string): MemoData | undefined {
    if (!hexMemo || hexMemo === '00'.repeat(512)) {
      return undefined;
    }

    try {
      // Remove trailing zeros
      const cleanHex = hexMemo.replace(/00+$/, '');
      if (cleanHex.length === 0) {
        return undefined;
      }

      // Convert hex to UTF-8
      const memoText = Buffer.from(cleanHex, 'hex').toString('utf8');
      
      // Try to parse as JSON
      const parsed = JSON.parse(memoText);
      
      // Validate required fields
      if (parsed.cid && parsed.nullifierHash && parsed.signalHash && parsed.externalNullifier) {
        return {
          cid: parsed.cid,
          nullifierHash: parsed.nullifierHash,
          signalHash: parsed.signalHash,
          externalNullifier: parsed.externalNullifier
        };
      }
      
      return undefined;
    } catch (error) {
      // Not a valid JSON memo, return undefined
      return undefined;
    }
  }

  /**
   * Test RPC connection with detailed error information
   */
  async testConnection(): Promise<{ success: boolean; error?: string; details?: any }> {
    try {
      const info = await this.rpcCall('getinfo');
      return { 
        success: true, 
        details: {
          version: info.version,
          blocks: info.blocks,
          connections: info.connections
        }
      };
    } catch (error) {
      if (error instanceof ZcashRPCError) {
        return { 
          success: false, 
          error: error.message,
          details: {
            code: error.code,
            method: error.method,
            retryable: error.retryable
          }
        };
      }
      
      return { 
        success: false, 
        error: error instanceof Error ? error.message : 'Unknown error'
      };
    }
  }

  /**
   * Get wallet balance
   */
  async getBalance(): Promise<{ transparent: number; shielded: number }> {
    try {
      const transparentBalance = await this.rpcCall('getbalance');
      const shieldedBalance = await this.rpcCall('z_gettotalbalance');
      
      return {
        transparent: transparentBalance,
        shielded: parseFloat(shieldedBalance.private)
      };
    } catch (error) {
      throw new Error(`Failed to get wallet balance: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * List shielded addresses in wallet
   */
  async listShieldedAddresses(): Promise<string[]> {
    try {
      return await this.rpcCall('z_listaddresses');
    } catch (error) {
      throw new Error(`Failed to list shielded addresses: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }
}

/**
 * Create Zcash RPC client from environment variables
 */
export function createZcashClient(): ZcashRPCClient {
  const config: ZcashRPCConfig = {
    host: process.env.ZCASH_RPC_HOST || 'localhost',
    port: parseInt(process.env.ZCASH_RPC_PORT || '18232'),
    username: process.env.ZCASH_RPC_USER || 'user',
    password: process.env.ZCASH_RPC_PASSWORD || 'pass'
  };

  return new ZcashRPCClient(config);
}