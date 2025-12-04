// Validation utilities for the reporting system

/**
 * Validation error class for structured error handling
 */
export class ValidationError extends Error {
  constructor(
    message: string,
    public field?: string,
    public code?: string,
    public suggestions?: string[]
  ) {
    super(message);
    this.name = 'ValidationError';
  }
}

/**
 * Validate IPFS CID format with detailed error messages
 */
export function validateCID(cid: string): boolean {
  if (!cid || typeof cid !== 'string') {
    throw new ValidationError(
      'CID must be a non-empty string',
      'cid',
      'INVALID_TYPE',
      ['Provide a valid IPFS CID string']
    );
  }

  // Basic CID validation - should start with 'bafybei' for CIDv1 or 'Qm' for CIDv0
  const cidPattern = /^(bafy[a-z2-7]{55}|Qm[1-9A-HJ-NP-Za-km-z]{44})$/;
  
  if (!cidPattern.test(cid)) {
    throw new ValidationError(
      `Invalid CID format: ${cid}`,
      'cid',
      'INVALID_FORMAT',
      [
        'CIDv1 should start with "bafy" followed by 55 base32 characters',
        'CIDv0 should start with "Qm" followed by 44 base58 characters',
        'Example: bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi'
      ]
    );
  }

  return true;
}

/**
 * Validate hex string format with detailed error messages
 */
export function validateHexString(hex: string, expectedLength?: number): boolean {
  if (!hex || typeof hex !== 'string') {
    throw new ValidationError(
      'Hex string must be a non-empty string',
      'hex',
      'INVALID_TYPE',
      ['Provide a valid hex string starting with "0x"']
    );
  }

  const hexPattern = /^0x[0-9a-fA-F]+$/;
  
  if (!hexPattern.test(hex)) {
    throw new ValidationError(
      `Invalid hex string format: ${hex}`,
      'hex',
      'INVALID_FORMAT',
      [
        'Hex string must start with "0x"',
        'Only hexadecimal characters (0-9, a-f, A-F) are allowed',
        'Example: 0x1234567890abcdef'
      ]
    );
  }

  if (expectedLength && hex.length !== expectedLength + 2) { // +2 for '0x' prefix
    throw new ValidationError(
      `Invalid hex string length: expected ${expectedLength} characters (plus 0x prefix), got ${hex.length - 2}`,
      'hex',
      'INVALID_LENGTH',
      [`Provide exactly ${expectedLength} hex characters after "0x" prefix`]
    );
  }

  return true;
}

/**
 * Validate nullifier hash format (32 bytes)
 */
export function validateNullifierHash(hash: string): boolean {
  try {
    validateHexString(hash, 64);
    return true;
  } catch (error) {
    if (error instanceof ValidationError) {
      throw new ValidationError(
        `Invalid nullifier hash: ${error.message}`,
        'nullifierHash',
        error.code,
        [
          'Nullifier hash must be exactly 32 bytes (64 hex characters)',
          'Generated using keccak256(reporter_secret + external_nullifier)',
          'Example: 0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef'
        ]
      );
    }
    throw error;
  }
}

/**
 * Validate signal hash format (32 bytes)
 */
export function validateSignalHash(hash: string): boolean {
  try {
    validateHexString(hash, 64);
    return true;
  } catch (error) {
    if (error instanceof ValidationError) {
      throw new ValidationError(
        `Invalid signal hash: ${error.message}`,
        'signalHash',
        error.code,
        [
          'Signal hash must be exactly 32 bytes (64 hex characters)',
          'Generated using keccak256(IPFS_CID)',
          'Example: 0xabcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890'
        ]
      );
    }
    throw error;
  }
}

/**
 * Validate memo size for Zcash transactions
 */
export function validateMemoSize(memo: string): boolean {
  if (!memo || typeof memo !== 'string') {
    throw new ValidationError(
      'Memo must be a non-empty string',
      'memo',
      'INVALID_TYPE',
      ['Provide a valid memo string']
    );
  }

  // Zcash memo limit is 512 bytes when hex-encoded
  // Each byte becomes 2 hex characters, so max 1024 hex characters
  if (memo.length > 1024) {
    throw new ValidationError(
      `Memo too large: ${memo.length} characters (max 1024 for 512 bytes)`,
      'memo',
      'SIZE_EXCEEDED',
      [
        'Reduce memo content size',
        'Use IPFS fallback for large payloads',
        'Current limit: 512 bytes (1024 hex characters)'
      ]
    );
  }

  return true;
}

/**
 * Validate Zcash Sapling address format for specific network
 */
export function validateSaplingAddress(address: string, networkMode: string): boolean {
  if (!address || typeof address !== 'string') {
    throw new ValidationError(
      'Sapling address must be a non-empty string',
      'saplingAddress',
      'INVALID_TYPE',
      ['Provide a valid Zcash Sapling address']
    );
  }

  if (!networkMode || typeof networkMode !== 'string') {
    throw new ValidationError(
      'Network mode must be specified',
      'networkMode',
      'MISSING_NETWORK',
      ['Specify network: regtest, testnet, or mainnet']
    );
  }

  let expectedPrefix: string;
  let exampleAddress: string;

  switch (networkMode.toLowerCase()) {
    case 'regtest':
      expectedPrefix = 'zregtestsapling1';
      exampleAddress = 'zregtestsapling1...';
      break;
    case 'testnet':
      expectedPrefix = 'ztestsapling1';
      exampleAddress = 'ztestsapling1...';
      break;
    case 'mainnet':
      expectedPrefix = 'zs1';
      exampleAddress = 'zs1...';
      break;
    default:
      throw new ValidationError(
        `Invalid network mode: ${networkMode}`,
        'networkMode',
        'INVALID_NETWORK',
        ['Valid networks: regtest, testnet, mainnet']
      );
  }

  if (!address.startsWith(expectedPrefix)) {
    throw new ValidationError(
      `Invalid Sapling address for ${networkMode}: ${address}`,
      'saplingAddress',
      'INVALID_PREFIX',
      [
        `${networkMode} addresses must start with "${expectedPrefix}"`,
        `Example: ${exampleAddress}`,
        'Check that you are using the correct network'
      ]
    );
  }

  return true;
}

/**
 * Validate Mina public key format
 */
export function validateMinaPublicKey(publicKey: string): boolean {
  if (!publicKey || typeof publicKey !== 'string') {
    throw new ValidationError(
      'Mina public key must be a non-empty string',
      'minaPublicKey',
      'INVALID_TYPE',
      ['Provide a valid Mina public key']
    );
  }

  // Mina public keys are base58 encoded and start with 'B62'
  const publicKeyPattern = /^B62[1-9A-HJ-NP-Za-km-z]{52}$/;
  
  if (!publicKeyPattern.test(publicKey)) {
    throw new ValidationError(
      `Invalid Mina public key format: ${publicKey}`,
      'minaPublicKey',
      'INVALID_FORMAT',
      [
        'Mina public keys must start with "B62"',
        'Must be exactly 55 characters long',
        'Must use base58 encoding (no 0, O, I, l)',
        'Example: B62qmQsEHcsPUs5xdtHKjEmWqqhUPRSF2GNmdguqnNvpEZpKftPC69e'
      ]
    );
  }

  return true;
}

/**
 * Validate Mina private key format
 */
export function validateMinaPrivateKey(privateKey: string): boolean {
  if (!privateKey || typeof privateKey !== 'string') {
    throw new ValidationError(
      'Mina private key must be a non-empty string',
      'minaPrivateKey',
      'INVALID_TYPE',
      ['Provide a valid Mina private key']
    );
  }

  // Mina private keys are base58 encoded and start with 'EK'
  const privateKeyPattern = /^EK[1-9A-HJ-NP-Za-km-z]+$/;
  
  if (!privateKeyPattern.test(privateKey)) {
    throw new ValidationError(
      `Invalid Mina private key format: ${privateKey}`,
      'minaPrivateKey',
      'INVALID_FORMAT',
      [
        'Mina private keys must start with "EK"',
        'Must use base58 encoding (no 0, O, I, l)',
        'Example: EKE1Lp4gieAqVbcEjjNS8bEEJGASQq8ZLkqgBuDzHQbZPmcJ8uQF'
      ]
    );
  }

  return true;
}

/**
 * Validate HTTPS URL format
 */
export function validateHttpsUrl(url: string, fieldName: string = 'url'): boolean {
  if (!url || typeof url !== 'string') {
    throw new ValidationError(
      `${fieldName} must be a non-empty string`,
      fieldName,
      'INVALID_TYPE',
      ['Provide a valid HTTPS URL']
    );
  }

  try {
    const parsedUrl = new URL(url);
    
    if (parsedUrl.protocol !== 'https:') {
      throw new ValidationError(
        `${fieldName} must use HTTPS protocol: ${url}`,
        fieldName,
        'INSECURE_PROTOCOL',
        [
          'Use HTTPS for security',
          'Example: https://example.com/api',
          'HTTP is not allowed for production use'
        ]
      );
    }

    return true;
  } catch (error) {
    if (error instanceof ValidationError) {
      throw error;
    }
    
    throw new ValidationError(
      `Invalid URL format: ${url}`,
      fieldName,
      'INVALID_URL',
      [
        'Provide a valid HTTPS URL',
        'Example: https://example.com/api',
        'Include protocol, domain, and optional path'
      ]
    );
  }
}

/**
 * Validate API token format (basic checks)
 */
export function validateApiToken(token: string, tokenType: string = 'API token'): boolean {
  if (!token || typeof token !== 'string') {
    throw new ValidationError(
      `${tokenType} must be a non-empty string`,
      'apiToken',
      'INVALID_TYPE',
      [`Provide a valid ${tokenType}`]
    );
  }

  // Basic token validation - should be reasonably long and not contain obvious placeholders
  if (token.length < 10) {
    throw new ValidationError(
      `${tokenType} too short: ${token.length} characters (minimum 10)`,
      'apiToken',
      'TOKEN_TOO_SHORT',
      [
        `${tokenType} should be at least 10 characters`,
        'Check that you have the complete token',
        'Regenerate token if necessary'
      ]
    );
  }

  // Check for placeholder values
  const placeholders = ['your-token', 'api-key', 'token-here', 'changeme', 'example'];
  const lowerToken = token.toLowerCase();
  
  for (const placeholder of placeholders) {
    if (lowerToken.includes(placeholder)) {
      throw new ValidationError(
        `${tokenType} appears to be a placeholder: ${token}`,
        'apiToken',
        'PLACEHOLDER_TOKEN',
        [
          `Replace placeholder with actual ${tokenType}`,
          'Get a real token from the service provider',
          'Check your environment configuration'
        ]
      );
    }
  }

  return true;
}

/**
 * Validate environment variable presence and format
 */
export function validateEnvironmentVariable(
  varName: string,
  value: string | undefined,
  validator?: (value: string) => boolean
): string {
  if (!value || value.trim() === '') {
    throw new ValidationError(
      `Missing required environment variable: ${varName}`,
      varName,
      'MISSING_ENV_VAR',
      [
        `Set ${varName} in your environment or .env file`,
        'Check .env.template for required variables',
        'Ensure the variable is exported in your shell'
      ]
    );
  }

  const trimmedValue = value.trim();

  if (validator) {
    try {
      validator(trimmedValue);
    } catch (error) {
      if (error instanceof ValidationError) {
        throw new ValidationError(
          `Invalid ${varName}: ${error.message}`,
          varName,
          error.code,
          error.suggestions
        );
      }
      throw error;
    }
  }

  return trimmedValue;
}

/**
 * Validate JSON string format
 */
export function validateJsonString(jsonStr: string, fieldName: string = 'JSON'): any {
  if (!jsonStr || typeof jsonStr !== 'string') {
    throw new ValidationError(
      `${fieldName} must be a non-empty string`,
      fieldName,
      'INVALID_TYPE',
      ['Provide a valid JSON string']
    );
  }

  try {
    return JSON.parse(jsonStr);
  } catch (error) {
    throw new ValidationError(
      `Invalid JSON format in ${fieldName}: ${error instanceof Error ? error.message : 'Parse error'}`,
      fieldName,
      'INVALID_JSON',
      [
        'Check JSON syntax (quotes, commas, brackets)',
        'Use a JSON validator to check format',
        'Ensure all strings are properly quoted'
      ]
    );
  }
}

/**
 * Validate memo JSON structure
 */
export function validateMemoJson(memoData: any): boolean {
  if (!memoData || typeof memoData !== 'object') {
    throw new ValidationError(
      'Memo data must be an object',
      'memoData',
      'INVALID_TYPE',
      ['Provide a valid memo object with required fields']
    );
  }

  const requiredFields = ['cid', 'nullifierHash', 'signalHash', 'externalNullifier'];
  const missingFields = requiredFields.filter(field => !(field in memoData));

  if (missingFields.length > 0) {
    throw new ValidationError(
      `Missing required memo fields: ${missingFields.join(', ')}`,
      'memoData',
      'MISSING_FIELDS',
      [
        'Include all required fields: cid, nullifierHash, signalHash, externalNullifier',
        'Check memo construction logic',
        'Verify field names match exactly'
      ]
    );
  }

  // Validate individual fields
  validateCID(memoData.cid);
  validateNullifierHash(memoData.nullifierHash);
  validateSignalHash(memoData.signalHash);

  if (!memoData.externalNullifier || typeof memoData.externalNullifier !== 'string') {
    throw new ValidationError(
      'External nullifier must be a non-empty string',
      'externalNullifier',
      'INVALID_TYPE',
      ['Provide a valid external nullifier string']
    );
  }

  return true;
}

/**
 * Sanitize data for safe logging (remove sensitive information)
 */
export function sanitizeForLogging(data: any): any {
  // Remove sensitive fields from objects for safe logging
  const sensitive = ['privateKey', 'secret', 'password', 'token', 'key', 'seed', 'mnemonic'];
  
  if (typeof data === 'object' && data !== null) {
    if (Array.isArray(data)) {
      return data.map(item => sanitizeForLogging(item));
    }
    
    const sanitized = { ...data };
    
    for (const key of Object.keys(sanitized)) {
      if (sensitive.some(s => key.toLowerCase().includes(s))) {
        sanitized[key] = '[REDACTED]';
      } else if (typeof sanitized[key] === 'object') {
        sanitized[key] = sanitizeForLogging(sanitized[key]);
      }
    }
    
    return sanitized;
  }
  
  return data;
}

/**
 * Create user-friendly error message with suggestions
 */
export function createErrorMessage(error: unknown, context?: string): string {
  if (error instanceof ValidationError) {
    let message = error.message;
    
    if (context) {
      message = `${context}: ${message}`;
    }
    
    if (error.suggestions && error.suggestions.length > 0) {
      message += '\n\nSuggestions:';
      error.suggestions.forEach((suggestion, index) => {
        message += `\n  ${index + 1}. ${suggestion}`;
      });
    }
    
    return message;
  }
  
  if (error instanceof Error) {
    return context ? `${context}: ${error.message}` : error.message;
  }
  
  return context ? `${context}: ${String(error)}` : String(error);
}