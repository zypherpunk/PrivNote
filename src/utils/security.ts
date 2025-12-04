/**
 * Security validation utilities for the cross-chain anonymous report system
 * Provides security checks, safe defaults, and production hardening
 */

import { ValidationError, validateHttpsUrl, validateApiToken } from './validation.js';
import { createErrorMessage } from './validation.js';

/**
 * Security validation error class
 */
export class SecurityError extends Error {
  constructor(
    message: string,
    public severity: 'low' | 'medium' | 'high' | 'critical' = 'medium',
    public code?: string,
    public suggestions?: string[]
  ) {
    super(message);
    this.name = 'SecurityError';
  }
}

/**
 * Security configuration interface
 */
export interface SecurityConfig {
  enforceHttps: boolean;
  validateTokens: boolean;
  validateStartup: boolean;
  logSecurityEvents: boolean;
  allowWeakPasswords: boolean;
  requireSecureDefaults: boolean;
}

/**
 * Default security configuration
 */
export const DEFAULT_SECURITY_CONFIG: SecurityConfig = {
  enforceHttps: true,
  validateTokens: true,
  validateStartup: true,
  logSecurityEvents: true,
  allowWeakPasswords: false,
  requireSecureDefaults: true
};

/**
 * Load security configuration from environment
 */
export function loadSecurityConfig(): SecurityConfig {
  return {
    enforceHttps: process.env.ENFORCE_HTTPS !== 'false',
    validateTokens: process.env.VALIDATE_TOKENS !== 'false',
    validateStartup: process.env.VALIDATE_STARTUP !== 'false',
    logSecurityEvents: process.env.LOG_SECURITY_EVENTS !== 'false',
    allowWeakPasswords: process.env.ALLOW_WEAK_PASSWORDS === 'true',
    requireSecureDefaults: process.env.REQUIRE_SECURE_DEFAULTS !== 'false'
  };
}

/**
 * Validate HTTPS endpoint with security enforcement
 */
export function validateSecureEndpoint(url: string, fieldName: string, config: SecurityConfig = DEFAULT_SECURITY_CONFIG): boolean {
  if (!config.enforceHttps) {
    return true; // Skip validation if not enforced
  }

  try {
    validateHttpsUrl(url, fieldName);
    return true;
  } catch (error) {
    throw new SecurityError(
      `Insecure endpoint detected: ${createErrorMessage(error)}`,
      'high',
      'INSECURE_ENDPOINT',
      [
        'Use HTTPS for all external endpoints',
        'Update configuration to use secure URLs',
        'Set ENFORCE_HTTPS=false only for development'
      ]
    );
  }
}

/**
 * Validate API token with security checks
 */
export function validateSecureApiToken(token: string, tokenType: string, config: SecurityConfig = DEFAULT_SECURITY_CONFIG): boolean {
  if (!config.validateTokens) {
    return true; // Skip validation if not enforced
  }

  try {
    validateApiToken(token, tokenType);
    
    // Additional security checks
    if (token.length < 32) {
      throw new SecurityError(
        `${tokenType} is too short for secure use: ${token.length} characters`,
        'medium',
        'WEAK_TOKEN',
        [
          'Use tokens with at least 32 characters',
          'Generate new token from service provider',
          'Ensure token has sufficient entropy'
        ]
      );
    }

    // Check for common weak patterns
    const weakPatterns = [
      /^[a-zA-Z]+$/, // Only letters
      /^[0-9]+$/, // Only numbers
      /(.)\1{4,}/, // Repeated characters
      /^(test|demo|example|sample)/i // Test patterns
    ];

    for (const pattern of weakPatterns) {
      if (pattern.test(token)) {
        throw new SecurityError(
          `${tokenType} appears to have weak entropy or test pattern`,
          'medium',
          'WEAK_TOKEN_PATTERN',
          [
            'Generate a new token with better entropy',
            'Avoid test or demo tokens in production',
            'Use cryptographically secure token generation'
          ]
        );
      }
    }

    return true;
  } catch (error) {
    if (error instanceof SecurityError) {
      throw error;
    }
    
    throw new SecurityError(
      `Token validation failed: ${createErrorMessage(error)}`,
      'high',
      'TOKEN_VALIDATION_FAILED',
      [
        'Check token format and validity',
        'Regenerate token if necessary',
        'Verify token permissions'
      ]
    );
  }
}

/**
 * Validate password strength
 */
export function validatePasswordStrength(password: string, fieldName: string, config: SecurityConfig = DEFAULT_SECURITY_CONFIG): boolean {
  if (config.allowWeakPasswords) {
    return true; // Skip validation if weak passwords are allowed
  }

  if (!password || password.length < 12) {
    throw new SecurityError(
      `${fieldName} is too short: ${password?.length || 0} characters (minimum 12)`,
      'high',
      'WEAK_PASSWORD',
      [
        'Use passwords with at least 12 characters',
        'Include uppercase, lowercase, numbers, and symbols',
        'Avoid common words and patterns'
      ]
    );
  }

  // Check for complexity requirements
  const hasUppercase = /[A-Z]/.test(password);
  const hasLowercase = /[a-z]/.test(password);
  const hasNumbers = /[0-9]/.test(password);
  const hasSymbols = /[^A-Za-z0-9]/.test(password);

  const complexityScore = [hasUppercase, hasLowercase, hasNumbers, hasSymbols].filter(Boolean).length;

  if (complexityScore < 3) {
    throw new SecurityError(
      `${fieldName} lacks complexity: include uppercase, lowercase, numbers, and symbols`,
      'medium',
      'INSUFFICIENT_COMPLEXITY',
      [
        'Add uppercase letters (A-Z)',
        'Add lowercase letters (a-z)',
        'Add numbers (0-9)',
        'Add symbols (!@#$%^&*)'
      ]
    );
  }

  // Check for common weak patterns
  const weakPatterns = [
    /password/i,
    /123456/,
    /qwerty/i,
    /admin/i,
    /changeme/i,
    /default/i
  ];

  for (const pattern of weakPatterns) {
    if (pattern.test(password)) {
      throw new SecurityError(
        `${fieldName} contains common weak pattern`,
        'high',
        'COMMON_WEAK_PATTERN',
        [
          'Avoid common words like "password", "admin"',
          'Avoid sequential patterns like "123456"',
          'Use unique, random passwords'
        ]
      );
    }
  }

  return true;
}

/**
 * Validate hex key strength
 */
export function validateKeyStrength(key: string, keyType: string, expectedLength: number = 64): boolean {
  if (!key || key.length !== expectedLength) {
    throw new SecurityError(
      `${keyType} has invalid length: ${key?.length || 0} (expected ${expectedLength})`,
      'critical',
      'INVALID_KEY_LENGTH',
      [
        `Generate ${keyType} with exactly ${expectedLength} hex characters`,
        'Use cryptographically secure random generation',
        'Verify key generation process'
      ]
    );
  }

  // Check for hex format
  if (!/^[0-9a-fA-F]+$/.test(key)) {
    throw new SecurityError(
      `${keyType} contains invalid hex characters`,
      'critical',
      'INVALID_HEX_FORMAT',
      [
        'Use only hexadecimal characters (0-9, a-f, A-F)',
        'Regenerate key with proper hex encoding',
        'Check key generation utility'
      ]
    );
  }

  // Check for weak patterns
  const weakPatterns = [
    /^0+$/, // All zeros
    /^f+$/i, // All F's
    /^(00|ff|aa|bb|cc|dd|ee){16,}$/i, // Repeated bytes
    /^(0123456789abcdef){4,}$/i, // Sequential pattern
  ];

  for (const pattern of weakPatterns) {
    if (pattern.test(key)) {
      throw new SecurityError(
        `${keyType} has weak entropy pattern`,
        'critical',
        'WEAK_KEY_ENTROPY',
        [
          'Generate new key with cryptographically secure randomness',
          'Avoid patterns and repeated values',
          'Use proper key generation utilities'
        ]
      );
    }
  }

  // Check entropy (simplified check for repeated characters)
  const uniqueChars = new Set(key.toLowerCase()).size;
  if (uniqueChars < 8) {
    throw new SecurityError(
      `${keyType} has insufficient entropy: only ${uniqueChars} unique characters`,
      'high',
      'LOW_ENTROPY',
      [
        'Generate new key with better randomness',
        'Ensure key generation uses secure random source',
        'Verify key has sufficient entropy'
      ]
    );
  }

  return true;
}

/**
 * Check for default/example values
 */
export function validateNotDefaultValue(value: string, fieldName: string, config: SecurityConfig = DEFAULT_SECURITY_CONFIG): boolean {
  if (!config.requireSecureDefaults) {
    return true; // Skip validation if not required
  }

  const defaultPatterns = [
    /your_.*_here/i,
    /example/i,
    /test/i,
    /demo/i,
    /changeme/i,
    /default/i,
    /placeholder/i,
    /sample/i
  ];

  for (const pattern of defaultPatterns) {
    if (pattern.test(value)) {
      throw new SecurityError(
        `${fieldName} appears to be a default/example value: ${value}`,
        'high',
        'DEFAULT_VALUE',
        [
          `Replace ${fieldName} with actual production value`,
          'Generate proper credentials for production use',
          'Review configuration template for guidance'
        ]
      );
    }
  }

  return true;
}

/**
 * Comprehensive security validation for startup
 */
export function validateSecurityConfiguration(): {
  isSecure: boolean;
  errors: SecurityError[];
  warnings: SecurityError[];
} {
  const config = loadSecurityConfig();
  const errors: SecurityError[] = [];
  const warnings: SecurityError[] = [];

  try {
    // Validate network mode
    const networkMode = process.env.NETWORK_MODE || 'regtest';
    if (networkMode === 'mainnet' && process.env.DEBUG_MODE === 'true') {
      errors.push(new SecurityError(
        'Debug mode enabled in mainnet configuration',
        'critical',
        'DEBUG_IN_PRODUCTION',
        ['Disable DEBUG_MODE for production use', 'Set DEBUG_MODE=false']
      ));
    }

    // Validate HTTPS endpoints
    const endpoints = [
      { url: process.env.MINA_ENDPOINT, name: 'MINA_ENDPOINT' },
      { url: process.env.IPFS_GATEWAY_URL, name: 'IPFS_GATEWAY_URL' }
    ];

    for (const { url, name } of endpoints) {
      if (url) {
        try {
          validateSecureEndpoint(url, name, config);
        } catch (error) {
          if (error instanceof SecurityError) {
            errors.push(error);
          }
        }
      }
    }

    // Validate API tokens
    const tokens = [
      { token: process.env.WEB3_STORAGE_TOKEN, name: 'Web3.Storage token' }
    ];

    for (const { token, name } of tokens) {
      if (token) {
        try {
          validateSecureApiToken(token, name, config);
        } catch (error) {
          if (error instanceof SecurityError) {
            if (error.severity === 'critical' || error.severity === 'high') {
              errors.push(error);
            } else {
              warnings.push(error);
            }
          }
        }
      }
    }

    // Validate passwords
    const passwords = [
      { password: process.env.ZCASH_RPC_PASSWORD, name: 'ZCASH_RPC_PASSWORD' }
    ];

    for (const { password, name } of passwords) {
      if (password) {
        try {
          validatePasswordStrength(password, name, config);
        } catch (error) {
          if (error instanceof SecurityError) {
            warnings.push(error);
          }
        }
      }
    }

    // Validate encryption keys
    const keys = [
      { key: process.env.AGGREGATOR_PRIVATE_KEY, name: 'Aggregator private key' },
      { key: process.env.AGGREGATOR_PUBLIC_KEY, name: 'Aggregator public key' },
      { key: process.env.REPORTER_SECRET, name: 'Reporter secret' }
    ];

    for (const { key, name } of keys) {
      if (key) {
        try {
          validateKeyStrength(key, name);
        } catch (error) {
          if (error instanceof SecurityError) {
            errors.push(error);
          }
        }
      }
    }

    // Check for default values
    const configValues = [
      { value: process.env.ZCASH_RPC_USER, name: 'ZCASH_RPC_USER' },
      { value: process.env.AGGREGATOR_SAPLING_ADDRESS, name: 'AGGREGATOR_SAPLING_ADDRESS' },
      { value: process.env.WEB3_STORAGE_TOKEN, name: 'WEB3_STORAGE_TOKEN' }
    ];

    for (const { value, name } of configValues) {
      if (value) {
        try {
          validateNotDefaultValue(value, name, config);
        } catch (error) {
          if (error instanceof SecurityError) {
            warnings.push(error);
          }
        }
      }
    }

  } catch (error) {
    errors.push(new SecurityError(
      `Security validation failed: ${createErrorMessage(error)}`,
      'critical',
      'VALIDATION_FAILED'
    ));
  }

  return {
    isSecure: errors.length === 0,
    errors,
    warnings
  };
}

/**
 * Log security event (without sensitive data)
 */
export function logSecurityEvent(
  event: string,
  severity: 'info' | 'warning' | 'error' | 'critical',
  details?: Record<string, any>
): void {
  const config = loadSecurityConfig();
  
  if (!config.logSecurityEvents) {
    return;
  }

  const timestamp = new Date().toISOString();
  const sanitizedDetails = details ? sanitizeSecurityLog(details) : {};

  const logEntry = {
    timestamp,
    event,
    severity,
    details: sanitizedDetails
  };

  switch (severity) {
    case 'critical':
      console.error(`🚨 SECURITY CRITICAL [${timestamp}]: ${event}`, sanitizedDetails);
      break;
    case 'error':
      console.error(`❌ SECURITY ERROR [${timestamp}]: ${event}`, sanitizedDetails);
      break;
    case 'warning':
      console.warn(`⚠️  SECURITY WARNING [${timestamp}]: ${event}`, sanitizedDetails);
      break;
    case 'info':
      console.info(`ℹ️  SECURITY INFO [${timestamp}]: ${event}`, sanitizedDetails);
      break;
  }
}

/**
 * Sanitize security log data (remove sensitive information)
 */
function sanitizeSecurityLog(data: Record<string, any>): Record<string, any> {
  const sensitiveFields = [
    'password', 'token', 'key', 'secret', 'private', 'seed', 'mnemonic',
    'privateKey', 'viewingKey', 'spendingKey', 'reporterSecret'
  ];

  const sanitized: Record<string, any> = {};

  for (const [key, value] of Object.entries(data)) {
    const isSensitive = sensitiveFields.some(field => 
      key.toLowerCase().includes(field.toLowerCase())
    );

    if (isSensitive) {
      sanitized[key] = '[REDACTED]';
    } else if (typeof value === 'object' && value !== null) {
      sanitized[key] = sanitizeSecurityLog(value);
    } else {
      sanitized[key] = value;
    }
  }

  return sanitized;
}

/**
 * Generate secure configuration template with random values
 */
export function generateSecureConfigTemplate(): string {
  const timestamp = new Date().toISOString();
  
  return `# Cross-Chain Anonymous Report System - Secure Configuration
# Generated on ${timestamp}
# 
# 🔒 SECURITY NOTICE:
# This configuration uses secure defaults and random values
# Review all settings before use in production
# Keep this file secure and never commit to version control

# =============================================================================
# ZCASH CONFIGURATION (Secure Defaults)
# =============================================================================
ZCASH_RPC_USER=zcashrpc_$(openssl rand -hex 8)
ZCASH_RPC_PASSWORD=$(openssl rand -hex 32)
ZCASH_RPC_HOST=localhost
ZCASH_RPC_PORT=18232
AGGREGATOR_SAPLING_ADDRESS=zregtestsapling1_REPLACE_WITH_ACTUAL_ADDRESS
AGGREGATOR_VIEWING_KEY=zxviews1_REPLACE_WITH_ACTUAL_KEY

# =============================================================================
# ENCRYPTION CONFIGURATION (Secure Random Keys)
# =============================================================================
AGGREGATOR_PRIVATE_KEY=$(openssl rand -hex 32)
AGGREGATOR_PUBLIC_KEY=DERIVE_FROM_PRIVATE_KEY_ABOVE
REPORTER_SECRET=$(openssl rand -hex 32)

# =============================================================================
# IPFS CONFIGURATION (Secure Defaults)
# =============================================================================
WEB3_STORAGE_TOKEN=REPLACE_WITH_ACTUAL_TOKEN_FROM_WEB3_STORAGE
IPFS_GATEWAY_URL=https://w3s.link/ipfs/

# =============================================================================
# MINA CONFIGURATION (Secure Defaults)
# =============================================================================
MINA_PRIVATE_KEY=REPLACE_WITH_ACTUAL_MINA_PRIVATE_KEY
MINA_PUBLIC_KEY=REPLACE_WITH_ACTUAL_MINA_PUBLIC_KEY
MINA_ENDPOINT=https://proxy.devnet.minaexplorer.com/graphql
ZKAPP_ADDRESS=REPLACE_WITH_DEPLOYED_ZKAPP_ADDRESS

# =============================================================================
# SYSTEM CONFIGURATION (Secure Defaults)
# =============================================================================
EXTERNAL_NULLIFIER=report-system-v1-$(date +%Y%m%d)
NETWORK_MODE=regtest
DEBUG_MODE=false

# =============================================================================
# SECURITY SETTINGS (Recommended for Production)
# =============================================================================
ENFORCE_HTTPS=true
VALIDATE_TOKENS=true
VALIDATE_STARTUP=true
LOG_SECURITY_EVENTS=true
ALLOW_WEAK_PASSWORDS=false
REQUIRE_SECURE_DEFAULTS=true
`;
}