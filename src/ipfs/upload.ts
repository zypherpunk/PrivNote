import { IPFSClient, IPFSClientConfig, IPFSUploadResult } from './client.js';

/**
 * Upload encrypted report to IPFS using web3.storage
 */
export async function uploadEncryptedReport(
  encryptedData: Uint8Array,
  config: IPFSClientConfig,
  filename?: string
): Promise<IPFSUploadResult> {
  if (!encryptedData || encryptedData.length === 0) {
    throw new Error('Encrypted data cannot be empty');
  }

  const client = new IPFSClient(config);
  return client.uploadReport(encryptedData, filename);
}

/**
 * Upload JSON memo data to IPFS (fallback for oversized memos)
 */
export async function uploadMemoData(
  memoData: object,
  config: IPFSClientConfig
): Promise<IPFSUploadResult> {
  const jsonString = JSON.stringify(memoData);
  const data = new TextEncoder().encode(jsonString);
  
  const client = new IPFSClient(config);
  return client.uploadReport(data, `memo-${Date.now()}.json`);
}

/**
 * Validate upload configuration
 */
export function validateUploadConfig(config: IPFSClientConfig): void {
  if (!config.web3StorageToken) {
    throw new Error('WEB3_STORAGE_TOKEN environment variable is required');
  }

  if (config.retryAttempts !== undefined && config.retryAttempts < 1) {
    throw new Error('Retry attempts must be at least 1');
  }

  if (config.retryDelay !== undefined && config.retryDelay < 0) {
    throw new Error('Retry delay must be non-negative');
  }

  if (config.timeout !== undefined && config.timeout < 1000) {
    throw new Error('Timeout must be at least 1000ms');
  }
}