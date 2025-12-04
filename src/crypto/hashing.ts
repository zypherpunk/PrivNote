import { createHash } from 'crypto';
import { Field, Poseidon } from 'o1js';

/**
 * Generate nullifier hash using keccak256(reporter_secret + external_nullifier)
 * This creates a unique identifier that prevents double-spending while preserving anonymity
 * 
 * @param reporterSecret - Secret value known only to the reporter (hex string)
 * @param externalNullifier - Public identifier to scope nullifier uniqueness
 * @returns 32-byte hex string representing the nullifier hash
 */
export function generateNullifierHash(reporterSecret: string, externalNullifier: string): string {
  // Validate inputs
  if (!reporterSecret || typeof reporterSecret !== 'string') {
    throw new Error('Reporter secret must be a non-empty string');
  }
  
  if (!externalNullifier || typeof externalNullifier !== 'string') {
    throw new Error('External nullifier must be a non-empty string');
  }

  // Remove 0x prefix if present
  const cleanSecret = reporterSecret.startsWith('0x') ? reporterSecret.slice(2) : reporterSecret;
  
  // Validate hex format for reporter secret
  if (!/^[0-9a-fA-F]+$/.test(cleanSecret)) {
    throw new Error('Reporter secret must be a valid hex string');
  }

  // Concatenate reporter secret and external nullifier
  const combined = Buffer.concat([
    Buffer.from(cleanSecret, 'hex'),
    Buffer.from(externalNullifier, 'utf8')
  ]);

  // Generate keccak256 hash
  const hash = createHash('sha3-256').update(combined).digest('hex');
  
  return '0x' + hash;
}

/**
 * Generate signal hash using keccak256(CID)
 * This creates a cryptographic commitment to the IPFS content
 * 
 * @param cid - IPFS Content Identifier
 * @returns 32-byte hex string representing the signal hash
 */
export function generateSignalHash(cid: string): string {
  // Validate input
  if (!cid || typeof cid !== 'string') {
    throw new Error('CID must be a non-empty string');
  }

  // Basic CID format validation (should start with common prefixes)
  if (!cid.match(/^(Qm|bafy|bafk|bafz|f0)/)) {
    throw new Error('Invalid CID format');
  }

  // Generate keccak256 hash of the CID
  const hash = createHash('sha3-256').update(Buffer.from(cid, 'utf8')).digest('hex');
  
  return '0x' + hash;
}

/**
 * Convert hex string to Mina Field safely
 * Handles overflow by truncating to field size limits
 * 
 * @param hexString - Hex string to convert (with or without 0x prefix)
 * @returns Mina Field object
 */
export function hexToField(hexString: string): Field {
  // Remove 0x prefix if present
  const cleanHex = hexString.startsWith('0x') ? hexString.slice(2) : hexString;
  
  // Validate hex format
  if (!/^[0-9a-fA-F]+$/.test(cleanHex)) {
    throw new Error('Invalid hex string format');
  }

  try {
    // Try direct conversion first
    const bigIntValue = BigInt('0x' + cleanHex);
    return Field(bigIntValue);
  } catch (error) {
    // If overflow, hash the value to fit in field
    const hash = createHash('sha256').update(Buffer.from(cleanHex, 'hex')).digest('hex');
    // Take first 31 bytes to ensure it fits in field
    const truncatedHex = hash.slice(0, 62); // 31 bytes = 62 hex chars
    return Field(BigInt('0x' + truncatedHex));
  }
}

/**
 * Convert hex string to Poseidon hash (for future Mina integration)
 * Currently commented as it requires circuit compilation
 * 
 * @param hexString - Hex string to hash
 * @returns Poseidon hash as Field
 */
export function hexToPoseidonHash(hexString: string): Field {
  // Remove 0x prefix if present
  const cleanHex = hexString.startsWith('0x') ? hexString.slice(2) : hexString;
  
  // Validate hex format
  if (!/^[0-9a-fA-F]+$/.test(cleanHex)) {
    throw new Error('Invalid hex string format');
  }

  // Convert to field first
  const field = hexToField(hexString);
  
  // Use Poseidon hash for circuit compatibility
  // Note: This requires circuit compilation and may be used in future zkApp versions
  return Poseidon.hash([field]);
}

/**
 * Validate that a hash is properly formatted (32 bytes)
 * 
 * @param hash - Hash string to validate
 * @returns true if valid, false otherwise
 */
export function validateHashFormat(hash: string): boolean {
  if (!hash || typeof hash !== 'string') {
    return false;
  }

  // Remove 0x prefix if present
  const cleanHash = hash.startsWith('0x') ? hash.slice(2) : hash;
  
  // Check if it's exactly 64 hex characters (32 bytes)
  return /^[0-9a-fA-F]{64}$/.test(cleanHash);
}