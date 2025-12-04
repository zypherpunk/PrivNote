/**
 * Comprehensive error handling utilities for the cross-chain anonymous report system
 * Provides structured error handling, retry logic, and user-friendly error messages
 */

import { ValidationError, createErrorMessage } from './validation.js';
import { ConfigurationError } from './config.js';
import { IPFSError } from '../ipfs/client.js';
import { ZcashRPCError } from '../zcash/client.js';

/**
 * System error class for general application errors
 */
export class SystemError extends Error {
  constructor(
    message: string,
    public component: string,
    public code?: string,
    public retryable: boolean = false,
    public suggestions?: string[]
  ) {
    super(message);
    this.name = 'SystemError';
  }
}

/**
 * Mina transaction error class
 */
export class MinaTransactionError extends Error {
  constructor(
    message: string,
    public transactionHash?: string,
    public code?: string,
    public retryable: boolean = false
  ) {
    super(message);
    this.name = 'MinaTransactionError';
  }
}

/**
 * Error severity levels
 */
export enum ErrorSeverity {
  LOW = 'low',
  MEDIUM = 'medium',
  HIGH = 'high',
  CRITICAL = 'critical'
}

/**
 * Error context interface
 */
export interface ErrorContext {
  component: string;
  operation: string;
  timestamp: Date;
  severity: ErrorSeverity;
  metadata?: Record<string, any>;
}

/**
 * Retry configuration interface
 */
export interface RetryConfig {
  maxAttempts: number;
  baseDelay: number;
  maxDelay: number;
  backoffMultiplier: number;
  jitter: boolean;
}

/**
 * Default retry configuration
 */
export const DEFAULT_RETRY_CONFIG: RetryConfig = {
  maxAttempts: 3,
  baseDelay: 1000,
  maxDelay: 30000,
  backoffMultiplier: 2,
  jitter: true
};

/**
 * Determine if an error is retryable
 */
export function isRetryableError(error: unknown): boolean {
  if (error instanceof ValidationError || error instanceof ConfigurationError) {
    return false; // Configuration and validation errors are not retryable
  }

  if (error instanceof IPFSError) {
    return error.retryable;
  }

  if (error instanceof ZcashRPCError) {
    return error.retryable;
  }

  if (error instanceof MinaTransactionError) {
    return error.retryable;
  }

  if (error instanceof SystemError) {
    return error.retryable;
  }

  // Network and timeout errors are generally retryable
  if (error instanceof Error) {
    const message = error.message.toLowerCase();
    return message.includes('network') || 
           message.includes('timeout') || 
           message.includes('connection') ||
           message.includes('econnrefused') ||
           message.includes('fetch');
  }

  return false;
}

/**
 * Get error severity based on error type and context
 */
export function getErrorSeverity(error: unknown, context?: ErrorContext): ErrorSeverity {
  if (error instanceof ConfigurationError) {
    return ErrorSeverity.CRITICAL;
  }

  if (error instanceof ValidationError) {
    return ErrorSeverity.HIGH;
  }

  if (error instanceof MinaTransactionError) {
    return ErrorSeverity.HIGH;
  }

  if (error instanceof ZcashRPCError) {
    // Connection errors are critical, other RPC errors are medium
    return error.message.includes('connect') ? ErrorSeverity.CRITICAL : ErrorSeverity.MEDIUM;
  }

  if (error instanceof IPFSError) {
    return ErrorSeverity.MEDIUM;
  }

  if (context?.severity) {
    return context.severity;
  }

  return ErrorSeverity.LOW;
}

/**
 * Execute function with retry logic
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  config: Partial<RetryConfig> = {},
  context?: ErrorContext
): Promise<T> {
  const retryConfig = { ...DEFAULT_RETRY_CONFIG, ...config };
  let lastError: unknown;

  for (let attempt = 1; attempt <= retryConfig.maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;

      // Don't retry if error is not retryable
      if (!isRetryableError(error)) {
        break;
      }

      // Don't retry on last attempt
      if (attempt >= retryConfig.maxAttempts) {
        break;
      }

      // Calculate delay with exponential backoff
      let delay = retryConfig.baseDelay * Math.pow(retryConfig.backoffMultiplier, attempt - 1);
      delay = Math.min(delay, retryConfig.maxDelay);

      // Add jitter if enabled
      if (retryConfig.jitter) {
        delay += Math.random() * 1000;
      }

      // Log retry attempt
      if (context) {
        console.warn(`Retry attempt ${attempt}/${retryConfig.maxAttempts} for ${context.component}.${context.operation} after ${delay}ms`);
      }

      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }

  // All retries failed, throw the last error
  throw lastError;
}

/**
 * Create user-friendly error message with context and suggestions
 */
export function formatErrorMessage(error: unknown, context?: ErrorContext): string {
  let message = '';

  // Add context information
  if (context) {
    message += `[${context.component}] `;
  }

  // Get base error message
  if (error instanceof ValidationError || 
      error instanceof ConfigurationError || 
      error instanceof IPFSError || 
      error instanceof ZcashRPCError || 
      error instanceof MinaTransactionError || 
      error instanceof SystemError) {
    message += error.message;
  } else if (error instanceof Error) {
    message += error.message;
  } else {
    message += String(error);
  }

  // Add suggestions if available
  const suggestions = getErrorSuggestions(error);
  if (suggestions.length > 0) {
    message += '\n\nSuggestions:';
    suggestions.forEach((suggestion, index) => {
      message += `\n  ${index + 1}. ${suggestion}`;
    });
  }

  return message;
}

/**
 * Get error suggestions based on error type
 */
export function getErrorSuggestions(error: unknown): string[] {
  if (error instanceof ValidationError && error.suggestions) {
    return error.suggestions;
  }

  if (error instanceof ConfigurationError && error.suggestions) {
    return error.suggestions;
  }

  if (error instanceof SystemError && error.suggestions) {
    return error.suggestions;
  }

  if (error instanceof ZcashRPCError) {
    const suggestions = ['Check that zcashd is running and accessible'];
    
    if (error.message.includes('connect')) {
      suggestions.push('Verify RPC host and port configuration');
      suggestions.push('Check firewall and network settings');
    }
    
    if (error.message.includes('auth')) {
      suggestions.push('Verify RPC username and password');
      suggestions.push('Check zcash.conf file configuration');
    }
    
    return suggestions;
  }

  if (error instanceof IPFSError) {
    const suggestions = ['Check internet connection'];
    
    if (error.message.includes('token')) {
      suggestions.push('Verify Web3.Storage token is valid');
      suggestions.push('Get a new token from https://web3.storage/');
    }
    
    if (error.message.includes('timeout')) {
      suggestions.push('Try again with a longer timeout');
      suggestions.push('Check IPFS gateway availability');
    }
    
    return suggestions;
  }

  if (error instanceof MinaTransactionError) {
    return [
      'Check Mina network connectivity',
      'Verify account has sufficient balance',
      'Ensure transaction parameters are valid',
      'Try submitting the transaction again'
    ];
  }

  // Generic suggestions for unknown errors
  return [
    'Check system logs for more details',
    'Verify all configuration is correct',
    'Try the operation again',
    'Contact support if the issue persists'
  ];
}

/**
 * Log error with appropriate level and context
 */
export function logError(error: unknown, context?: ErrorContext): void {
  const severity = getErrorSeverity(error, context);
  const message = formatErrorMessage(error, context);
  
  switch (severity) {
    case ErrorSeverity.CRITICAL:
      console.error(`🚨 CRITICAL: ${message}`);
      break;
    case ErrorSeverity.HIGH:
      console.error(`❌ ERROR: ${message}`);
      break;
    case ErrorSeverity.MEDIUM:
      console.warn(`⚠️  WARNING: ${message}`);
      break;
    case ErrorSeverity.LOW:
      console.info(`ℹ️  INFO: ${message}`);
      break;
  }

  // Log stack trace for debugging in development
  if (process.env.DEBUG_MODE === 'true' && error instanceof Error && error.stack) {
    console.debug('Stack trace:', error.stack);
  }
}

/**
 * Handle startup errors with appropriate messaging
 */
export function handleStartupError(error: unknown): never {
  console.error('\n🚨 Startup Failed\n');
  
  const context: ErrorContext = {
    component: 'startup',
    operation: 'initialization',
    timestamp: new Date(),
    severity: ErrorSeverity.CRITICAL
  };

  logError(error, context);

  console.error('\n💡 To resolve startup issues:');
  console.error('   1. Check your .env file has all required variables');
  console.error('   2. Verify all external services are running (zcashd, etc.)');
  console.error('   3. Ensure network connectivity');
  console.error('   4. Review the error messages above for specific issues\n');

  process.exit(1);
}

/**
 * Graceful shutdown handler
 */
export function setupGracefulShutdown(): void {
  const shutdown = (signal: string) => {
    console.log(`\n🛑 Received ${signal}, shutting down gracefully...`);
    
    // Perform cleanup operations here
    // - Close database connections
    // - Stop background processes
    // - Save state if necessary
    
    console.log('✅ Shutdown complete');
    process.exit(0);
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  
  // Handle unhandled promise rejections
  process.on('unhandledRejection', (reason, promise) => {
    console.error('🚨 Unhandled Promise Rejection:', reason);
    console.error('   Promise:', promise);
    
    const context: ErrorContext = {
      component: 'system',
      operation: 'promise_rejection',
      timestamp: new Date(),
      severity: ErrorSeverity.CRITICAL
    };
    
    logError(reason, context);
    process.exit(1);
  });

  // Handle uncaught exceptions
  process.on('uncaughtException', (error) => {
    console.error('🚨 Uncaught Exception:', error);
    
    const context: ErrorContext = {
      component: 'system',
      operation: 'uncaught_exception',
      timestamp: new Date(),
      severity: ErrorSeverity.CRITICAL
    };
    
    logError(error, context);
    process.exit(1);
  });
}

/**
 * Validate external command return codes
 */
export function validateCommandResult(
  command: string,
  exitCode: number,
  stdout?: string,
  stderr?: string
): void {
  if (exitCode !== 0) {
    const errorMessage = stderr || stdout || 'Command failed with no output';
    
    throw new SystemError(
      `Command "${command}" failed with exit code ${exitCode}: ${errorMessage}`,
      'external_command',
      `EXIT_CODE_${exitCode}`,
      false, // Command failures are generally not retryable
      [
        'Check command syntax and parameters',
        'Verify required dependencies are installed',
        'Check system permissions',
        'Review command output for specific error details'
      ]
    );
  }
}

/**
 * Parse and enhance Mina transaction errors
 */
export function parseMinaTransactionError(error: unknown, transactionHash?: string): MinaTransactionError {
  let message = 'Mina transaction failed';
  let code = 'UNKNOWN_ERROR';
  let retryable = false;

  if (error instanceof Error) {
    message = error.message;
    
    // Parse common Mina error patterns
    if (message.includes('insufficient funds')) {
      code = 'INSUFFICIENT_FUNDS';
      retryable = false;
    } else if (message.includes('nonce')) {
      code = 'INVALID_NONCE';
      retryable = true;
    } else if (message.includes('network')) {
      code = 'NETWORK_ERROR';
      retryable = true;
    } else if (message.includes('timeout')) {
      code = 'TIMEOUT';
      retryable = true;
    } else if (message.includes('invalid signature')) {
      code = 'INVALID_SIGNATURE';
      retryable = false;
    }
  }

  return new MinaTransactionError(message, transactionHash, code, retryable);
}