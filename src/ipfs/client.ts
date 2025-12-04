import { Web3Storage } from 'web3.storage';
import { ValidationError, validateCID, validateApiToken, createErrorMessage } from '../utils/validation.js';

/**
 * IPFS client configuration interface
 */
export interface IPFSClientConfig {
  web3StorageToken: string;
  retryAttempts?: number;
  retryDelay?: number;
  timeout?: number;
}

/**
 * IPFS operation error class
 */
export class IPFSError extends Error {
  constructor(
    message: string,
    public operation: string,
    public code?: string,
    public retryable: boolean = true
  ) {
    super(message);
    this.name = 'IPFSError';
  }
}

/**
 * IPFS upload result interface
 */
export interface IPFSUploadResult {
  cid: string;
  size: number;
  uploadedAt: Date;
}

/**
 * IPFS retrieval result interface
 */
export interface IPFSRetrievalResult {
  data: Uint8Array;
  cid: string;
  retrievedAt: Date;
}

/**
 * IPFS client for web3.storage operations
 */
export class IPFSClient {
  private client: Web3Storage;
  private config: Required<IPFSClientConfig>;

  constructor(config: IPFSClientConfig) {
    try {
      validateApiToken(config.web3StorageToken, 'Web3.Storage token');
    } catch (error) {
      throw new IPFSError(
        createErrorMessage(error, 'Invalid Web3.Storage configuration'),
        'initialization',
        'INVALID_TOKEN',
        false
      );
    }

    this.config = {
      web3StorageToken: config.web3StorageToken,
      retryAttempts: config.retryAttempts ?? 3,
      retryDelay: config.retryDelay ?? 1000,
      timeout: config.timeout ?? 30000,
    };

    // Validate configuration values
    if (this.config.retryAttempts < 0 || this.config.retryAttempts > 10) {
      throw new IPFSError(
        `Invalid retry attempts: ${this.config.retryAttempts} (must be 0-10)`,
        'initialization',
        'INVALID_CONFIG',
        false
      );
    }

    if (this.config.retryDelay < 100 || this.config.retryDelay > 60000) {
      throw new IPFSError(
        `Invalid retry delay: ${this.config.retryDelay}ms (must be 100-60000)`,
        'initialization',
        'INVALID_CONFIG',
        false
      );
    }

    if (this.config.timeout < 1000 || this.config.timeout > 300000) {
      throw new IPFSError(
        `Invalid timeout: ${this.config.timeout}ms (must be 1000-300000)`,
        'initialization',
        'INVALID_CONFIG',
        false
      );
    }

    try {
      this.client = new Web3Storage({ token: this.config.web3StorageToken });
    } catch (error) {
      throw new IPFSError(
        `Failed to initialize Web3.Storage client: ${error instanceof Error ? error.message : 'Unknown error'}`,
        'initialization',
        'CLIENT_INIT_FAILED',
        false
      );
    }
  }

  /**
   * Upload encrypted report data to IPFS
   */
  async uploadReport(encryptedData: Uint8Array, filename?: string): Promise<IPFSUploadResult> {
    if (!encryptedData || encryptedData.length === 0) {
      throw new IPFSError(
        'Encrypted data cannot be empty',
        'upload',
        'EMPTY_DATA',
        false
      );
    }

    if (encryptedData.length > 100 * 1024 * 1024) { // 100MB limit
      throw new IPFSError(
        `File too large: ${encryptedData.length} bytes (max 100MB)`,
        'upload',
        'FILE_TOO_LARGE',
        false
      );
    }

    try {
      // Create a proper ArrayBuffer from Uint8Array to ensure compatibility
      const buffer = new ArrayBuffer(encryptedData.length);
      const view = new Uint8Array(buffer);
      view.set(encryptedData);
      
      const file = new File([buffer], filename || `report-${Date.now()}.enc`, {
        type: 'application/octet-stream',
      });

      return await this.uploadWithRetry(file);
    } catch (error) {
      if (error instanceof IPFSError) {
        throw error;
      }
      
      throw new IPFSError(
        `Upload preparation failed: ${error instanceof Error ? error.message : 'Unknown error'}`,
        'upload',
        'PREPARATION_FAILED',
        false
      );
    }
  }

  /**
   * Retrieve encrypted report data from IPFS
   */
  async retrieveReport(cid: string): Promise<IPFSRetrievalResult> {
    try {
      validateCID(cid);
    } catch (error) {
      throw new IPFSError(
        createErrorMessage(error, 'Invalid CID for retrieval'),
        'retrieve',
        'INVALID_CID',
        false
      );
    }

    return await this.retrieveWithRetry(cid);
  }

  /**
   * Upload file with retry logic
   */
  private async uploadWithRetry(file: File): Promise<IPFSUploadResult> {
    let lastError: Error | null = null;
    const startTime = Date.now();

    for (let attempt = 1; attempt <= this.config.retryAttempts; attempt++) {
      try {
        const cid = await Promise.race([
          this.client.put([file]),
          this.createTimeoutPromise<string>('Upload timeout'),
        ]);

        // Validate returned CID
        try {
          validateCID(cid);
        } catch (error) {
          throw new IPFSError(
            `Invalid CID returned from upload: ${cid}`,
            'upload',
            'INVALID_RESPONSE_CID',
            true
          );
        }

        const uploadTime = Date.now() - startTime;
        
        return {
          cid,
          size: file.size,
          uploadedAt: new Date(),
        };
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
        
        // Determine if error is retryable
        const isRetryable = this.isRetryableError(error);
        
        if (!isRetryable || attempt >= this.config.retryAttempts) {
          break;
        }
        
        // Exponential backoff with jitter
        const backoffDelay = this.config.retryDelay * Math.pow(2, attempt - 1);
        const jitter = Math.random() * 1000;
        await this.delay(backoffDelay + jitter);
      }
    }

    const errorCode = this.getErrorCode(lastError);
    const isRetryable = this.isRetryableError(lastError);

    throw new IPFSError(
      `Upload failed after ${this.config.retryAttempts} attempts: ${lastError?.message}`,
      'upload',
      errorCode,
      isRetryable
    );
  }

  /**
   * Retrieve data with retry logic
   */
  private async retrieveWithRetry(cid: string): Promise<IPFSRetrievalResult> {
    let lastError: Error | null = null;
    const startTime = Date.now();

    for (let attempt = 1; attempt <= this.config.retryAttempts; attempt++) {
      try {
        const response = await Promise.race([
          this.client.get(cid),
          this.createTimeoutPromise<any>('Retrieval timeout'),
        ]);

        if (!response) {
          throw new IPFSError(
            `No response received for CID ${cid}`,
            'retrieve',
            'NO_RESPONSE',
            true
          );
        }

        if (!response.ok) {
          const errorCode = this.getHttpErrorCode(response.status);
          const isRetryable = response.status >= 500 || response.status === 429;
          
          throw new IPFSError(
            `HTTP ${response.status} ${response.statusText} for CID ${cid}`,
            'retrieve',
            errorCode,
            isRetryable
          );
        }

        const files = await response.files();
        if (!files || files.length === 0) {
          throw new IPFSError(
            `No files found for CID ${cid}`,
            'retrieve',
            'NO_FILES',
            false
          );
        }

        const file = files[0];
        const arrayBuffer = await file.arrayBuffer();
        const data = new Uint8Array(arrayBuffer);

        if (data.length === 0) {
          throw new IPFSError(
            `Empty file retrieved for CID ${cid}`,
            'retrieve',
            'EMPTY_FILE',
            false
          );
        }

        const retrievalTime = Date.now() - startTime;

        return {
          data,
          cid,
          retrievedAt: new Date(),
        };
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));
        
        // Determine if error is retryable
        const isRetryable = this.isRetryableError(error);
        
        if (!isRetryable || attempt >= this.config.retryAttempts) {
          break;
        }
        
        // Exponential backoff with jitter
        const backoffDelay = this.config.retryDelay * Math.pow(2, attempt - 1);
        const jitter = Math.random() * 1000;
        await this.delay(backoffDelay + jitter);
      }
    }

    const errorCode = this.getErrorCode(lastError);
    const isRetryable = this.isRetryableError(lastError);

    throw new IPFSError(
      `Retrieval failed after ${this.config.retryAttempts} attempts: ${lastError?.message}`,
      'retrieve',
      errorCode,
      isRetryable
    );
  }

  /**
   * Determine if an error is retryable
   */
  private isRetryableError(error: unknown): boolean {
    if (error instanceof IPFSError) {
      return error.retryable;
    }

    if (error instanceof Error) {
      const message = error.message.toLowerCase();
      
      // Network errors are usually retryable
      if (message.includes('network') || 
          message.includes('timeout') || 
          message.includes('connection') ||
          message.includes('fetch')) {
        return true;
      }
      
      // Rate limiting is retryable
      if (message.includes('rate limit') || message.includes('429')) {
        return true;
      }
      
      // Server errors are retryable
      if (message.includes('500') || message.includes('502') || message.includes('503')) {
        return true;
      }
    }

    return false;
  }

  /**
   * Get error code from error
   */
  private getErrorCode(error: unknown): string {
    if (error instanceof IPFSError) {
      return error.code || 'UNKNOWN_IPFS_ERROR';
    }

    if (error instanceof Error) {
      const message = error.message.toLowerCase();
      
      if (message.includes('timeout')) return 'TIMEOUT';
      if (message.includes('network')) return 'NETWORK_ERROR';
      if (message.includes('rate limit')) return 'RATE_LIMITED';
      if (message.includes('unauthorized')) return 'UNAUTHORIZED';
      if (message.includes('forbidden')) return 'FORBIDDEN';
      if (message.includes('not found')) return 'NOT_FOUND';
    }

    return 'UNKNOWN_ERROR';
  }

  /**
   * Get HTTP error code
   */
  private getHttpErrorCode(status: number): string {
    switch (status) {
      case 400: return 'BAD_REQUEST';
      case 401: return 'UNAUTHORIZED';
      case 403: return 'FORBIDDEN';
      case 404: return 'NOT_FOUND';
      case 429: return 'RATE_LIMITED';
      case 500: return 'INTERNAL_SERVER_ERROR';
      case 502: return 'BAD_GATEWAY';
      case 503: return 'SERVICE_UNAVAILABLE';
      case 504: return 'GATEWAY_TIMEOUT';
      default: return `HTTP_${status}`;
    }
  }

  /**
   * Create timeout promise
   */
  private createTimeoutPromise<T>(message: string): Promise<T> {
    return new Promise((_, reject) => {
      setTimeout(() => reject(new IPFSError(
        message,
        'timeout',
        'TIMEOUT',
        true
      )), this.config.timeout);
    });
  }

  /**
   * Delay helper for retry logic
   */
  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * Test IPFS connection and authentication
   */
  async testConnection(): Promise<{ success: boolean; error?: string }> {
    try {
      // Create a small test file
      const testData = new Uint8Array([1, 2, 3, 4, 5]);
      const testFile = new File([testData], 'test.bin', { type: 'application/octet-stream' });
      
      // Try to upload
      const cid = await this.client.put([testFile]);
      
      // Validate CID
      validateCID(cid);
      
      return { success: true };
    } catch (error) {
      return { 
        success: false, 
        error: error instanceof Error ? error.message : 'Unknown error'
      };
    }
  }
}