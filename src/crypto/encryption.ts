import sodium from 'libsodium-wrappers';

// Ensure libsodium is ready before use
let sodiumReady = false;

async function ensureSodiumReady(): Promise<void> {
  if (!sodiumReady) {
    await sodium.ready;
    sodiumReady = true;
  }
}

/**
 * Generate a new key pair for asymmetric encryption
 * Uses NaCl box (Curve25519 + XSalsa20 + Poly1305)
 * 
 * @returns Object containing public and private keys as hex strings
 */
export async function generateKeyPair(): Promise<{ publicKey: string; privateKey: string }> {
  try {
    await ensureSodiumReady();
    const keyPair = sodium.crypto_box_keypair();
    
    return {
      publicKey: sodium.to_hex(keyPair.publicKey),
      privateKey: sodium.to_hex(keyPair.privateKey)
    };
  } catch (error) {
    throw new Error(`Key pair generation failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
}

/**
 * Encrypt report content using NaCl box encryption
 * Uses the recipient's public key and a random nonce
 * 
 * @param reportData - Report content to encrypt (string or object)
 * @param recipientPublicKey - Recipient's public key (hex string)
 * @param senderPrivateKey - Sender's private key (hex string) 
 * @returns Encrypted data with nonce as hex string
 */
export async function encryptReport(
  reportData: string | object,
  recipientPublicKey: string,
  senderPrivateKey: string
): Promise<string> {
  try {
    await ensureSodiumReady();
    
    // Validate inputs
    if (!reportData) {
      throw new Error('Report data cannot be empty');
    }
    
    if (!recipientPublicKey || !senderPrivateKey) {
      throw new Error('Both public and private keys are required');
    }

    // Convert report data to string if it's an object
    const dataString = typeof reportData === 'string' 
      ? reportData 
      : JSON.stringify(reportData);

    // Convert hex keys to Uint8Array
    const publicKeyBytes = sodium.from_hex(recipientPublicKey);
    const privateKeyBytes = sodium.from_hex(senderPrivateKey);

    // Validate key lengths
    if (publicKeyBytes.length !== sodium.crypto_box_PUBLICKEYBYTES) {
      throw new Error('Invalid public key length');
    }
    
    if (privateKeyBytes.length !== sodium.crypto_box_SECRETKEYBYTES) {
      throw new Error('Invalid private key length');
    }

    // Generate random nonce
    const nonce = sodium.randombytes_buf(sodium.crypto_box_NONCEBYTES);

    // Encrypt the data
    const ciphertext = sodium.crypto_box_easy(
      dataString,
      nonce,
      publicKeyBytes,
      privateKeyBytes
    );

    // Combine nonce and ciphertext
    const combined = new Uint8Array(nonce.length + ciphertext.length);
    combined.set(nonce);
    combined.set(ciphertext, nonce.length);

    return sodium.to_hex(combined);
  } catch (error) {
    throw new Error(`Encryption failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
}

/**
 * Decrypt report content using NaCl box decryption
 * 
 * @param encryptedData - Encrypted data with nonce (hex string)
 * @param senderPublicKey - Sender's public key (hex string)
 * @param recipientPrivateKey - Recipient's private key (hex string)
 * @returns Decrypted report data as string
 */
export async function decryptReport(
  encryptedData: string,
  senderPublicKey: string,
  recipientPrivateKey: string
): Promise<string> {
  try {
    await ensureSodiumReady();
    
    // Validate inputs
    if (!encryptedData || !senderPublicKey || !recipientPrivateKey) {
      throw new Error('All parameters are required for decryption');
    }

    // Convert hex to bytes
    const combinedBytes = sodium.from_hex(encryptedData);
    const publicKeyBytes = sodium.from_hex(senderPublicKey);
    const privateKeyBytes = sodium.from_hex(recipientPrivateKey);

    // Validate key lengths
    if (publicKeyBytes.length !== sodium.crypto_box_PUBLICKEYBYTES) {
      throw new Error('Invalid sender public key length');
    }
    
    if (privateKeyBytes.length !== sodium.crypto_box_SECRETKEYBYTES) {
      throw new Error('Invalid recipient private key length');
    }

    // Extract nonce and ciphertext
    const nonceLength = sodium.crypto_box_NONCEBYTES;
    if (combinedBytes.length <= nonceLength) {
      throw new Error('Invalid encrypted data: too short');
    }

    const nonce = combinedBytes.slice(0, nonceLength);
    const ciphertext = combinedBytes.slice(nonceLength);

    // Decrypt the data
    const decrypted = sodium.crypto_box_open_easy(
      ciphertext,
      nonce,
      publicKeyBytes,
      privateKeyBytes
    );

    return sodium.to_string(decrypted);
  } catch (error) {
    throw new Error(`Decryption failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
}

/**
 * Encrypt data using only the recipient's public key (sealed box)
 * This is useful when the sender doesn't need to be authenticated
 * 
 * @param data - Data to encrypt (string or object)
 * @param recipientPublicKey - Recipient's public key (hex string)
 * @returns Encrypted data as hex string
 */
export async function sealedBoxEncrypt(data: string | object, recipientPublicKey: string): Promise<string> {
  try {
    await ensureSodiumReady();
    
    // Validate inputs
    if (!data) {
      throw new Error('Data cannot be empty');
    }
    
    if (!recipientPublicKey) {
      throw new Error('Recipient public key is required');
    }

    // Convert data to string if it's an object
    const dataString = typeof data === 'string' ? data : JSON.stringify(data);

    // Convert hex key to Uint8Array
    const publicKeyBytes = sodium.from_hex(recipientPublicKey);

    // Validate key length
    if (publicKeyBytes.length !== sodium.crypto_box_PUBLICKEYBYTES) {
      throw new Error('Invalid public key length');
    }

    // Encrypt using sealed box
    const ciphertext = sodium.crypto_box_seal(dataString, publicKeyBytes);

    return sodium.to_hex(ciphertext);
  } catch (error) {
    throw new Error(`Sealed box encryption failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
}

/**
 * Decrypt data from a sealed box
 * 
 * @param encryptedData - Encrypted data (hex string)
 * @param recipientPublicKey - Recipient's public key (hex string)
 * @param recipientPrivateKey - Recipient's private key (hex string)
 * @returns Decrypted data as string
 */
export async function sealedBoxDecrypt(
  encryptedData: string,
  recipientPublicKey: string,
  recipientPrivateKey: string
): Promise<string> {
  try {
    await ensureSodiumReady();
    
    // Validate inputs
    if (!encryptedData || !recipientPublicKey || !recipientPrivateKey) {
      throw new Error('All parameters are required for sealed box decryption');
    }

    // Convert hex to bytes
    const ciphertextBytes = sodium.from_hex(encryptedData);
    const publicKeyBytes = sodium.from_hex(recipientPublicKey);
    const privateKeyBytes = sodium.from_hex(recipientPrivateKey);

    // Validate key lengths
    if (publicKeyBytes.length !== sodium.crypto_box_PUBLICKEYBYTES) {
      throw new Error('Invalid public key length');
    }
    
    if (privateKeyBytes.length !== sodium.crypto_box_SECRETKEYBYTES) {
      throw new Error('Invalid private key length');
    }

    // Decrypt using sealed box
    const decrypted = sodium.crypto_box_seal_open(
      ciphertextBytes,
      publicKeyBytes,
      privateKeyBytes
    );

    return sodium.to_string(decrypted);
  } catch (error) {
    throw new Error(`Sealed box decryption failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
}

/**
 * Validate key format and length
 * 
 * @param key - Key to validate (hex string)
 * @param keyType - Type of key ('public' or 'private')
 * @returns true if valid, false otherwise
 */
export async function validateKeyFormat(key: string, keyType: 'public' | 'private'): Promise<boolean> {
  try {
    await ensureSodiumReady();
    
    if (!key || typeof key !== 'string') {
      return false;
    }

    // Convert hex to bytes
    const keyBytes = sodium.from_hex(key);

    // Check length based on key type
    const expectedLength = keyType === 'public' 
      ? sodium.crypto_box_PUBLICKEYBYTES 
      : sodium.crypto_box_SECRETKEYBYTES;

    return keyBytes.length === expectedLength;
  } catch {
    return false;
  }
}

/**
 * Generate a random reporter secret for nullifier generation
 * 
 * @returns 32-byte random value as hex string
 */
export async function generateReporterSecret(): Promise<string> {
  try {
    await ensureSodiumReady();
    const randomBytes = sodium.randombytes_buf(32);
    return sodium.to_hex(randomBytes);
  } catch (error) {
    throw new Error(`Reporter secret generation failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
}