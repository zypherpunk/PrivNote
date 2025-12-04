/**
 * Zcash memo construction and validation utilities
 * Handles JSON memo creation with size validation and IPFS fallback
 */

import { IPFSClient } from '../ipfs/client.js';

/**
 * Memo data structure for Zcash Sapling transactions
 */
export interface MemoData {
  cid: string;
  nullifierHash: string;
  signalHash: string;
  externalNullifier: string;
}

/**
 * Memo construction result
 */
export interface MemoResult {
  memo: string;
  hexEncoded: string;
  size: number;
  usedFallback: boolean;
  fallbackCid?: string;
}

/**
 * Configuration for memo builder
 */
export interface MemoBuilderConfig {
  maxMemoSize?: number; // Maximum memo size in bytes (default: 512)
  ipfsClient?: IPFSClient | undefined; // IPFS client for fallback storage
}

/**
 * Zcash memo builder class
 */
export class MemoBuilder {
  private readonly maxMemoSize: number;
  private readonly ipfsClient?: IPFSClient | undefined;

  constructor(config: MemoBuilderConfig = {}) {
    this.maxMemoSize = config.maxMemoSize ?? 512;
    this.ipfsClient = config.ipfsClient;
  }

  /**
   * Build memo JSON with size validation and IPFS fallback
   * 
   * @param data - Memo data containing CID, hashes, and external nullifier
   * @returns Memo construction result with hex encoding
   */
  async buildMemo(data: MemoData): Promise<MemoResult> {
    // Validate input data
    this.validateMemoData(data);

    // Create minified JSON memo
    const memoJson = this.createMemoJson(data);
    const hexEncoded = this.hexEncode(memoJson);
    const size = Buffer.from(hexEncoded, 'hex').length;

    // Check if memo fits within size limit
    if (size <= this.maxMemoSize) {
      return {
        memo: memoJson,
        hexEncoded,
        size,
        usedFallback: false
      };
    }

    // If memo is too large, use IPFS fallback
    if (!this.ipfsClient) {
      throw new Error(`Memo size (${size} bytes) exceeds limit (${this.maxMemoSize} bytes) and no IPFS client provided for fallback`);
    }

    return await this.createFallbackMemo(data, memoJson);
  }

  /**
   * Create minified JSON memo string
   */
  private createMemoJson(data: MemoData): string {
    // Create compact JSON without spaces
    const memo = {
      cid: data.cid,
      nullifierHash: data.nullifierHash,
      signalHash: data.signalHash,
      externalNullifier: data.externalNullifier
    };

    return JSON.stringify(memo);
  }

  /**
   * Hex encode memo for z_sendmany compatibility
   */
  private hexEncode(memo: string): string {
    return Buffer.from(memo, 'utf8').toString('hex');
  }

  /**
   * Create fallback memo using IPFS storage
   */
  private async createFallbackMemo(data: MemoData, originalMemo: string): Promise<MemoResult> {
    if (!this.ipfsClient) {
      throw new Error('IPFS client required for fallback memo creation');
    }

    // Upload original memo to IPFS
    const memoBytes = Buffer.from(originalMemo, 'utf8');
    const uploadResult = await this.ipfsClient.uploadReport(
      new Uint8Array(memoBytes),
      `memo-${Date.now()}.json`
    );

    // Create fallback memo with just the CID
    const fallbackData: MemoData = {
      cid: uploadResult.cid,
      nullifierHash: data.nullifierHash,
      signalHash: data.signalHash,
      externalNullifier: data.externalNullifier
    };

    const fallbackMemo = this.createMemoJson(fallbackData);
    const hexEncoded = this.hexEncode(fallbackMemo);
    const size = Buffer.from(hexEncoded, 'hex').length;

    // Verify fallback memo fits
    if (size > this.maxMemoSize) {
      throw new Error(`Even fallback memo size (${size} bytes) exceeds limit (${this.maxMemoSize} bytes)`);
    }

    return {
      memo: fallbackMemo,
      hexEncoded,
      size,
      usedFallback: true,
      fallbackCid: uploadResult.cid
    };
  }

  /**
   * Validate memo data structure
   */
  private validateMemoData(data: MemoData): void {
    if (!data.cid || typeof data.cid !== 'string') {
      throw new Error('Invalid CID: must be a non-empty string');
    }

    if (!data.nullifierHash || typeof data.nullifierHash !== 'string') {
      throw new Error('Invalid nullifier hash: must be a non-empty string');
    }

    if (!data.signalHash || typeof data.signalHash !== 'string') {
      throw new Error('Invalid signal hash: must be a non-empty string');
    }

    if (!data.externalNullifier || typeof data.externalNullifier !== 'string') {
      throw new Error('Invalid external nullifier: must be a non-empty string');
    }

    // Validate hash formats (should be hex strings)
    if (!this.isValidHexHash(data.nullifierHash)) {
      throw new Error('Invalid nullifier hash format: expected hex string with 0x prefix');
    }

    if (!this.isValidHexHash(data.signalHash)) {
      throw new Error('Invalid signal hash format: expected hex string with 0x prefix');
    }

    // Validate CID format
    if (!this.isValidCID(data.cid)) {
      throw new Error('Invalid CID format');
    }
  }

  /**
   * Validate hex hash format
   */
  private isValidHexHash(hash: string): boolean {
    return /^0x[0-9a-fA-F]{64}$/.test(hash);
  }

  /**
   * Validate CID format
   */
  private isValidCID(cid: string): boolean {
    return /^(Qm[1-9A-HJ-NP-Za-km-z]{44}|bafy[a-z2-7]{55}|bafk[a-z2-7]{55}|bafz[a-z2-7]{55}|f0[0-9a-zA-Z]+)$/.test(cid);
  }

  /**
   * Parse memo JSON from hex-encoded string
   * 
   * @param hexMemo - Hex-encoded memo string
   * @returns Parsed memo data
   */
  static parseMemo(hexMemo: string): MemoData {
    try {
      // Convert hex to UTF-8
      const memoJson = Buffer.from(hexMemo, 'hex').toString('utf8');
      
      // Parse JSON
      const parsed = JSON.parse(memoJson);
      
      // Validate required fields
      if (!parsed.cid || !parsed.nullifierHash || !parsed.signalHash || !parsed.externalNullifier) {
        throw new Error('Missing required memo fields');
      }

      return {
        cid: parsed.cid,
        nullifierHash: parsed.nullifierHash,
        signalHash: parsed.signalHash,
        externalNullifier: parsed.externalNullifier
      };
    } catch (error) {
      throw new Error(`Failed to parse memo: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  }

  /**
   * Validate memo size without building
   * 
   * @param data - Memo data to validate
   * @returns Size information
   */
  validateMemoSize(data: MemoData): { size: number; withinLimit: boolean; hexEncoded: string } {
    this.validateMemoData(data);
    
    const memoJson = this.createMemoJson(data);
    const hexEncoded = this.hexEncode(memoJson);
    const size = Buffer.from(hexEncoded, 'hex').length;
    
    return {
      size,
      withinLimit: size <= this.maxMemoSize,
      hexEncoded
    };
  }
}

/**
 * Utility function to create a memo builder with IPFS client
 */
export function createMemoBuilder(ipfsClient?: IPFSClient, maxMemoSize?: number): MemoBuilder {
  const config: MemoBuilderConfig = {};
  if (ipfsClient !== undefined) {
    config.ipfsClient = ipfsClient;
  }
  if (maxMemoSize !== undefined) {
    config.maxMemoSize = maxMemoSize;
  }
  return new MemoBuilder(config);
}

/**
 * Utility function to quickly build a memo
 */
export async function buildMemo(
  data: MemoData,
  ipfsClient?: IPFSClient,
  maxMemoSize?: number
): Promise<MemoResult> {
  const builder = createMemoBuilder(ipfsClient, maxMemoSize);
  return await builder.buildMemo(data);
}