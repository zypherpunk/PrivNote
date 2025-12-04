import { IPFSClientConfig } from './client.js';

/**
 * Create IPFS client configuration from environment variables
 */
export function createIPFSConfigFromEnv(): IPFSClientConfig {
  const web3StorageToken = process.env.WEB3_STORAGE_TOKEN;
  
  if (!web3StorageToken) {
    throw new Error('WEB3_STORAGE_TOKEN environment variable is required');
  }

  return {
    web3StorageToken,
    retryAttempts: process.env.IPFS_RETRY_ATTEMPTS ? parseInt(process.env.IPFS_RETRY_ATTEMPTS, 10) : 3,
    retryDelay: process.env.IPFS_RETRY_DELAY ? parseInt(process.env.IPFS_RETRY_DELAY, 10) : 1000,
    timeout: process.env.IPFS_TIMEOUT ? parseInt(process.env.IPFS_TIMEOUT, 10) : 30000,
  };
}

/**
 * Validate IPFS environment variables
 */
export function validateIPFSEnvironment(): void {
  const requiredVars = ['WEB3_STORAGE_TOKEN'];
  const missing = requiredVars.filter(varName => !process.env[varName]);
  
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }

  // Validate optional numeric environment variables
  const numericVars = [
    { name: 'IPFS_RETRY_ATTEMPTS', min: 1 },
    { name: 'IPFS_RETRY_DELAY', min: 0 },
    { name: 'IPFS_TIMEOUT', min: 1000 },
  ];

  for (const { name, min } of numericVars) {
    const value = process.env[name];
    if (value !== undefined) {
      const parsed = parseInt(value, 10);
      if (isNaN(parsed) || parsed < min) {
        throw new Error(`${name} must be a number >= ${min}, got: ${value}`);
      }
    }
  }
}