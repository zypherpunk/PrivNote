import { IPFSClient, IPFSClientConfig, IPFSRetrievalResult } from './client.js';

/**
 * Retrieve and validate encrypted report from IPFS
 */
export async function retrieveEncryptedReport(
  cid: string,
  config: IPFSClientConfig
): Promise<IPFSRetrievalResult> {
  if (!cid) {
    throw new Error('CID is required for retrieval');
  }

  const client = new IPFSClient(config);
  const result = await client.retrieveReport(cid);

  // Validate that we got the expected CID
  if (result.cid !== cid) {
    throw new Error(`CID mismatch: expected ${cid}, got ${result.cid}`);
  }

  return result;
}

/**
 * Retrieve and parse JSON memo data from IPFS
 */
export async function retrieveMemoData(
  cid: string,
  config: IPFSClientConfig
): Promise<object> {
  const result = await retrieveEncryptedReport(cid, config);
  
  try {
    const jsonString = new TextDecoder().decode(result.data);
    return JSON.parse(jsonString);
  } catch (error) {
    throw new Error(`Failed to parse memo JSON from CID ${cid}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/**
 * Batch retrieve multiple reports from IPFS
 */
export async function batchRetrieveReports(
  cids: string[],
  config: IPFSClientConfig,
  concurrency: number = 3
): Promise<Map<string, IPFSRetrievalResult>> {
  if (cids.length === 0) {
    return new Map();
  }

  const results = new Map<string, IPFSRetrievalResult>();
  const errors = new Map<string, Error>();

  // Process in batches to avoid overwhelming the network
  for (let i = 0; i < cids.length; i += concurrency) {
    const batch = cids.slice(i, i + concurrency);
    
    const promises = batch.map(async (cid) => {
      try {
        const result = await retrieveEncryptedReport(cid, config);
        results.set(cid, result);
      } catch (error) {
        errors.set(cid, error instanceof Error ? error : new Error(String(error)));
      }
    });

    await Promise.all(promises);
  }

  // If any retrievals failed, include error information
  if (errors.size > 0) {
    const errorMessages = Array.from(errors.entries())
      .map(([cid, error]) => `${cid}: ${error.message}`)
      .join(', ');
    
    console.warn(`Failed to retrieve ${errors.size} out of ${cids.length} reports: ${errorMessages}`);
  }

  return results;
}

/**
 * Validate retrieval configuration
 */
export function validateRetrievalConfig(config: IPFSClientConfig): void {
  if (!config.web3StorageToken) {
    throw new Error('WEB3_STORAGE_TOKEN environment variable is required');
  }

  if (config.timeout !== undefined && config.timeout < 5000) {
    throw new Error('Retrieval timeout should be at least 5000ms for network operations');
  }
}

/**
 * Check if CID exists and is accessible
 */
export async function checkCIDExists(
  cid: string,
  config: IPFSClientConfig
): Promise<boolean> {
  try {
    await retrieveEncryptedReport(cid, config);
    return true;
  } catch (error) {
    return false;
  }
}