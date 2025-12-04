import dotenv from 'dotenv';
import { ZcashConfig, MinaConfig, IPFSConfig, SystemConfig, EncryptionKeys } from '../types/index.js';
import { 
  ValidationError, 
  validateEnvironmentVariable, 
  validateSaplingAddress, 
  validateMinaPublicKey, 
  validateMinaPrivateKey, 
  validateHttpsUrl, 
  validateApiToken,
  createErrorMessage 
} from './validation.js';
import { 
  SecurityError,
  validateSecureEndpoint,
  validateSecureApiToken,
  validatePasswordStrength,
  validateKeyStrength,
  validateNotDefaultValue,
  loadSecurityConfig,
  logSecurityEvent
} from './security.js';

// Load environment variables
dotenv.config();

/**
 * Configuration error class for structured error handling
 */
export class ConfigurationError extends Error {
  constructor(
    message: string,
    public field?: string,
    public suggestions?: string[]
  ) {
    super(message);
    this.name = 'ConfigurationError';
  }
}

export function loadZcashConfig(): ZcashConfig {
  try {
    const securityConfig = loadSecurityConfig();
    
    const rpcUser = validateEnvironmentVariable('ZCASH_RPC_USER', process.env.ZCASH_RPC_USER);
    const rpcPassword = validateEnvironmentVariable('ZCASH_RPC_PASSWORD', process.env.ZCASH_RPC_PASSWORD);
    const rpcHost = process.env.ZCASH_RPC_HOST || 'localhost';
    
    // Security validation for RPC credentials
    try {
      validateNotDefaultValue(rpcUser, 'ZCASH_RPC_USER', securityConfig);
      validatePasswordStrength(rpcPassword, 'ZCASH_RPC_PASSWORD', securityConfig);
    } catch (error) {
      if (error instanceof SecurityError) {
        logSecurityEvent('Weak Zcash RPC credentials detected', 'warning', { field: 'rpc_credentials' });
        // Continue with warning for development, but log the issue
      }
    }
    
    // Validate RPC port
    const rpcPortStr = process.env.ZCASH_RPC_PORT || '18232';
    const rpcPort = parseInt(rpcPortStr);
    
    if (isNaN(rpcPort) || rpcPort < 1 || rpcPort > 65535) {
      throw new ValidationError(
        `Invalid ZCASH_RPC_PORT: ${rpcPortStr}`,
        'ZCASH_RPC_PORT',
        'INVALID_PORT',
        [
          'Port must be a number between 1 and 65535',
          'Default regtest port is 18232',
          'Default mainnet port is 8232'
        ]
      );
    }

    const saplingAddress = validateEnvironmentVariable('AGGREGATOR_SAPLING_ADDRESS', process.env.AGGREGATOR_SAPLING_ADDRESS);
    const viewingKey = validateEnvironmentVariable('AGGREGATOR_VIEWING_KEY', process.env.AGGREGATOR_VIEWING_KEY);

    // Security validation for addresses and keys
    try {
      validateNotDefaultValue(saplingAddress, 'AGGREGATOR_SAPLING_ADDRESS', securityConfig);
      validateNotDefaultValue(viewingKey, 'AGGREGATOR_VIEWING_KEY', securityConfig);
    } catch (error) {
      if (error instanceof SecurityError) {
        logSecurityEvent('Default Zcash values detected', 'warning', { field: 'zcash_addresses' });
      }
    }

    const config = {
      rpcUser,
      rpcPassword,
      rpcHost,
      rpcPort,
      saplingAddress,
      viewingKey
    };

    validateZcashConfig(config);
    return config;
  } catch (error) {
    throw new ConfigurationError(
      createErrorMessage(error, 'Failed to load Zcash configuration'),
      'zcash',
      [
        'Check your .env file for required Zcash variables',
        'Ensure zcashd is properly configured',
        'Verify network settings match your node',
        'Use secure, non-default credentials'
      ]
    );
  }
}

export function loadMinaConfig(): MinaConfig {
  try {
    const privateKey = validateEnvironmentVariable(
      'MINA_PRIVATE_KEY', 
      process.env.MINA_PRIVATE_KEY,
      validateMinaPrivateKey
    );
    
    const publicKey = validateEnvironmentVariable(
      'MINA_PUBLIC_KEY', 
      process.env.MINA_PUBLIC_KEY,
      validateMinaPublicKey
    );
    
    const endpoint = process.env.MINA_ENDPOINT || 'https://proxy.devnet.minaexplorer.com/graphql';
    
    // Validate endpoint is HTTPS
    validateHttpsUrl(endpoint, 'MINA_ENDPOINT');

    const config = {
      privateKey,
      publicKey,
      endpoint,
      zkappAddress: process.env.ZKAPP_ADDRESS
    };

    validateMinaConfig(config);
    return config;
  } catch (error) {
    throw new ConfigurationError(
      createErrorMessage(error, 'Failed to load Mina configuration'),
      'mina',
      [
        'Check your .env file for required Mina variables',
        'Ensure keys are in correct base58 format',
        'Verify endpoint URL is accessible'
      ]
    );
  }
}

export function loadIPFSConfig(): IPFSConfig {
  try {
    const securityConfig = loadSecurityConfig();
    
    const web3StorageToken = validateEnvironmentVariable(
      'WEB3_STORAGE_TOKEN', 
      process.env.WEB3_STORAGE_TOKEN
    );
    
    // Enhanced security validation for API token
    validateSecureApiToken(web3StorageToken, 'Web3.Storage token', securityConfig);
    
    const gatewayUrl = process.env.IPFS_GATEWAY_URL || 'https://w3s.link/ipfs/';
    
    // Enhanced security validation for gateway URL
    validateSecureEndpoint(gatewayUrl, 'IPFS_GATEWAY_URL', securityConfig);

    const config = {
      web3StorageToken,
      gatewayUrl
    };

    validateIPFSConfig(config);
    
    logSecurityEvent('IPFS configuration loaded', 'info', { 
      gatewayUrl: config.gatewayUrl || 'default',
      tokenLength: web3StorageToken.length 
    });
    
    return config;
  } catch (error) {
    logSecurityEvent('IPFS configuration failed', 'error', { error: createErrorMessage(error) });
    
    throw new ConfigurationError(
      createErrorMessage(error, 'Failed to load IPFS configuration'),
      'ipfs',
      [
        'Get a Web3.Storage token from https://web3.storage/',
        'Ensure gateway URL uses HTTPS',
        'Check token format and validity',
        'Avoid using test or demo tokens'
      ]
    );
  }
}

export function loadSystemConfig(): SystemConfig {
  return {
    externalNullifier: process.env.EXTERNAL_NULLIFIER || 'report-system-v1',
    networkMode: (process.env.NETWORK_MODE as 'regtest' | 'testnet' | 'mainnet') || 'regtest',
    debugMode: process.env.DEBUG_MODE === 'true'
  };
}

export function loadEncryptionKeys(): EncryptionKeys {
  try {
    const securityConfig = loadSecurityConfig();
    
    const publicKey = validateEnvironmentVariable('AGGREGATOR_PUBLIC_KEY', process.env.AGGREGATOR_PUBLIC_KEY);
    const privateKey = validateEnvironmentVariable('AGGREGATOR_PRIVATE_KEY', process.env.AGGREGATOR_PRIVATE_KEY);

    // Enhanced security validation for encryption keys
    validateKeyStrength(privateKey, 'Aggregator private key');
    validateKeyStrength(publicKey, 'Aggregator public key');
    
    // Check for default values
    validateNotDefaultValue(privateKey, 'AGGREGATOR_PRIVATE_KEY', securityConfig);
    validateNotDefaultValue(publicKey, 'AGGREGATOR_PUBLIC_KEY', securityConfig);

    const keys = {
      publicKey,
      privateKey
    };

    validateEncryptionKeys(keys);
    
    logSecurityEvent('Encryption keys loaded', 'info', { 
      keyLength: privateKey.length,
      hasValidFormat: true 
    });
    
    return keys;
  } catch (error) {
    logSecurityEvent('Encryption key loading failed', 'error', { error: createErrorMessage(error) });
    
    throw new ConfigurationError(
      createErrorMessage(error, 'Failed to load encryption keys'),
      'encryption',
      [
        'Generate encryption keys using cryptographically secure methods',
        'Ensure keys are in hex format (64 characters)',
        'Keep private keys secure and never commit to version control',
        'Use proper entropy for key generation'
      ]
    );
  }
}

function validateZcashConfig(config: ZcashConfig): void {
  // Validate Sapling address format (network detection)
  const networkMode = detectNetworkFromAddress(config.saplingAddress);
  validateSaplingAddress(config.saplingAddress, networkMode);

  // Validate viewing key format
  if (!config.viewingKey.startsWith('zxviews1')) {
    throw new ValidationError(
      `Invalid viewing key format: ${config.viewingKey}`,
      'viewingKey',
      'INVALID_FORMAT',
      [
        'Viewing keys must start with "zxviews1"',
        'Export viewing key from zcash-cli using z_exportviewingkey',
        'Ensure you are using the correct network'
      ]
    );
  }

  // Validate RPC host
  if (config.rpcHost !== 'localhost' && config.rpcHost !== '127.0.0.1') {
    // For remote hosts, validate as URL
    try {
      new URL(`http://${config.rpcHost}`);
    } catch {
      throw new ValidationError(
        `Invalid RPC host: ${config.rpcHost}`,
        'rpcHost',
        'INVALID_HOST',
        [
          'Use localhost, 127.0.0.1, or a valid hostname/IP',
          'Ensure the host is reachable',
          'Check firewall and network settings'
        ]
      );
    }
  }
}

function detectNetworkFromAddress(address: string): string {
  if (address.startsWith('zregtestsapling1')) return 'regtest';
  if (address.startsWith('ztestsapling1')) return 'testnet';
  if (address.startsWith('zs1')) return 'mainnet';
  
  throw new ValidationError(
    `Cannot detect network from address: ${address}`,
    'saplingAddress',
    'UNKNOWN_NETWORK',
    [
      'Regtest addresses start with "zregtestsapling1"',
      'Testnet addresses start with "ztestsapling1"',
      'Mainnet addresses start with "zs1"'
    ]
  );
}

function validateMinaConfig(config: MinaConfig): void {
  // Keys are already validated by loadMinaConfig, but double-check
  validateMinaPrivateKey(config.privateKey);
  validateMinaPublicKey(config.publicKey);

  // Validate endpoint accessibility (basic check)
  try {
    const url = new URL(config.endpoint);
    if (url.protocol !== 'https:') {
      throw new ValidationError(
        `Mina endpoint must use HTTPS: ${config.endpoint}`,
        'endpoint',
        'INSECURE_ENDPOINT',
        [
          'Use HTTPS for security',
          'Default devnet: https://proxy.devnet.minaexplorer.com/graphql',
          'Default mainnet: https://proxy.minaexplorer.com/graphql'
        ]
      );
    }
  } catch (error) {
    if (error instanceof ValidationError) {
      throw error;
    }
    throw new ValidationError(
      `Invalid Mina endpoint URL: ${config.endpoint}`,
      'endpoint',
      'INVALID_URL',
      [
        'Provide a valid GraphQL endpoint URL',
        'Include protocol (https://)',
        'Check that the endpoint is accessible'
      ]
    );
  }

  // Validate zkApp address if provided
  if (config.zkappAddress) {
    validateMinaPublicKey(config.zkappAddress);
  }
}

function validateIPFSConfig(config: IPFSConfig): void {
  // Token is already validated by loadIPFSConfig
  validateApiToken(config.web3StorageToken, 'Web3.Storage token');

  // Gateway URL validation (if provided)
  if (config.gatewayUrl) {
    validateHttpsUrl(config.gatewayUrl, 'IPFS gateway URL');

    // Additional gateway URL validation
    if (!config.gatewayUrl.endsWith('/')) {
      throw new ValidationError(
        `IPFS gateway URL must end with '/': ${config.gatewayUrl}`,
        'gatewayUrl',
        'INVALID_FORMAT',
        [
          'Add trailing slash to gateway URL',
          'Example: https://w3s.link/ipfs/',
          'Ensure URL format is correct'
        ]
      );
    }
  }
}

function validateEncryptionKeys(keys: EncryptionKeys): void {
  // Validate hex format (64 characters for 32-byte keys)
  const hexPattern = /^[0-9a-fA-F]{64}$/;
  
  if (!hexPattern.test(keys.privateKey)) {
    throw new ValidationError(
      `Invalid private key format: expected 64-character hex string`,
      'privateKey',
      'INVALID_FORMAT',
      [
        'Private key must be exactly 64 hex characters (32 bytes)',
        'Generate keys using the key generation utility',
        'Example: 1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef'
      ]
    );
  }

  if (!hexPattern.test(keys.publicKey)) {
    throw new ValidationError(
      `Invalid public key format: expected 64-character hex string`,
      'publicKey',
      'INVALID_FORMAT',
      [
        'Public key must be exactly 64 hex characters (32 bytes)',
        'Generate keys using the key generation utility',
        'Ensure key pair matches (public key derived from private key)'
      ]
    );
  }

  // Additional validation: ensure keys are not obviously related (basic check)
  if (keys.privateKey === keys.publicKey) {
    throw new ValidationError(
      'Private and public keys cannot be identical',
      'keys',
      'IDENTICAL_KEYS',
      [
        'Generate a proper key pair',
        'Public key should be derived from private key',
        'Use cryptographically secure key generation'
      ]
    );
  }
}

/**
 * Validate that required environment variables are set
 */
export function validateConfig(requiredVars: string[]): { isValid: boolean; missing: string[] } {
  const missing = requiredVars.filter(varName => !process.env[varName]);
  
  return {
    isValid: missing.length === 0,
    missing
  };
}

/**
 * Comprehensive startup validation for all system components
 */
export function validateStartupConfiguration(): {
  isValid: boolean;
  errors: string[];
  warnings: string[];
} {
  const errors: string[] = [];
  const warnings: string[] = [];

  try {
    // Test Zcash configuration
    try {
      loadZcashConfig();
    } catch (error) {
      errors.push(`Zcash configuration: ${createErrorMessage(error)}`);
    }

    // Test Mina configuration
    try {
      loadMinaConfig();
    } catch (error) {
      errors.push(`Mina configuration: ${createErrorMessage(error)}`);
    }

    // Test IPFS configuration
    try {
      loadIPFSConfig();
    } catch (error) {
      errors.push(`IPFS configuration: ${createErrorMessage(error)}`);
    }

    // Test encryption keys
    try {
      loadEncryptionKeys();
    } catch (error) {
      errors.push(`Encryption keys: ${createErrorMessage(error)}`);
    }

    // Test system configuration
    try {
      loadSystemConfig();
    } catch (error) {
      errors.push(`System configuration: ${createErrorMessage(error)}`);
    }

    // Check for common issues
    checkCommonConfigurationIssues(warnings);

  } catch (error) {
    errors.push(`Startup validation failed: ${createErrorMessage(error)}`);
  }

  return {
    isValid: errors.length === 0,
    errors,
    warnings
  };
}

/**
 * Check for common configuration issues and add warnings
 */
function checkCommonConfigurationIssues(warnings: string[]): void {
  // Check if using default/example values
  const exampleValues = [
    { var: 'ZCASH_RPC_PASSWORD', value: 'changeme' },
    { var: 'EXTERNAL_NULLIFIER', value: 'report-system-v1' },
    { var: 'ZCASH_RPC_USER', value: 'user' }
  ];

  for (const { var: varName, value } of exampleValues) {
    if (process.env[varName] === value) {
      warnings.push(`Using default value for ${varName}. Consider changing for production.`);
    }
  }

  // Check network mode
  const networkMode = process.env.NETWORK_MODE || 'regtest';
  if (networkMode === 'mainnet') {
    warnings.push('Running in MAINNET mode. Ensure all configurations are production-ready.');
  }

  // Check debug mode
  if (process.env.DEBUG_MODE === 'true') {
    warnings.push('Debug mode is enabled. Disable for production use.');
  }

  // Check for missing optional but recommended variables
  const recommendedVars = ['ZKAPP_ADDRESS', 'IPFS_GATEWAY_URL'];
  for (const varName of recommendedVars) {
    if (!process.env[varName]) {
      warnings.push(`Optional variable ${varName} not set. Using defaults.`);
    }
  }
}

/**
 * Create secure configuration template
 */
export function createSecureConfigTemplate(): string {
  return `# Cross-Chain Anonymous Report System Configuration
# Generated on ${new Date().toISOString()}
# 
# SECURITY NOTICE:
# - Never commit this file with real values to version control
# - Use strong, unique passwords and tokens
# - Rotate keys regularly in production
# - Use environment-specific configurations

# Zcash Configuration
ZCASH_RPC_USER=zcashrpc_$(openssl rand -hex 8)
ZCASH_RPC_PASSWORD=$(openssl rand -hex 32)
ZCASH_RPC_HOST=localhost
ZCASH_RPC_PORT=18232
AGGREGATOR_SAPLING_ADDRESS=zregtestsapling1...
AGGREGATOR_VIEWING_KEY=zxviews1...

# Mina Configuration  
MINA_PRIVATE_KEY=EK...
MINA_PUBLIC_KEY=B62...
MINA_ENDPOINT=https://proxy.devnet.minaexplorer.com/graphql
ZKAPP_ADDRESS=B62...

# IPFS Configuration
WEB3_STORAGE_TOKEN=eyJ...
IPFS_GATEWAY_URL=https://w3s.link/ipfs/

# Encryption Keys (32-byte hex)
AGGREGATOR_PRIVATE_KEY=$(openssl rand -hex 32)
AGGREGATOR_PUBLIC_KEY=<derive_from_private_key>

# System Configuration
EXTERNAL_NULLIFIER=report-system-v1-$(date +%Y%m%d)
NETWORK_MODE=regtest
DEBUG_MODE=false

# Optional Performance Settings
POLL_INTERVAL=10000
MIN_CONFIRMATIONS=1
RETRY_ATTEMPTS=3
TIMEOUT_MS=30000
`;
}

/**
 * Validate all configurations and provide detailed feedback
 */
export function validateAllConfigurations(): void {
  console.log('🔧 Validating system configuration...\n');

  const result = validateStartupConfiguration();

  if (result.warnings.length > 0) {
    console.log('⚠️  Configuration Warnings:');
    result.warnings.forEach((warning, index) => {
      console.log(`   ${index + 1}. ${warning}`);
    });
    console.log('');
  }

  if (result.errors.length > 0) {
    console.log('❌ Configuration Errors:');
    result.errors.forEach((error, index) => {
      console.log(`   ${index + 1}. ${error}`);
    });
    console.log('\n💡 To fix these issues:');
    console.log('   1. Check your .env file exists and has all required variables');
    console.log('   2. Use .env.template as a reference for required variables');
    console.log('   3. Ensure all keys and tokens are in the correct format');
    console.log('   4. Verify network settings match your node configuration');
    
    throw new ConfigurationError(
      `Configuration validation failed with ${result.errors.length} error(s)`,
      'startup',
      [
        'Fix all configuration errors before starting',
        'Check the error messages above for specific issues',
        'Refer to documentation for proper configuration format'
      ]
    );
  }

  console.log('✅ Configuration validation passed!\n');
}