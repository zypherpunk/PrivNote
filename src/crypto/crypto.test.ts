import { 
  generateNullifierHash, 
  generateSignalHash, 
  hexToField, 
  validateHashFormat 
} from './hashing';
import { 
  generateKeyPair, 
  encryptReport, 
  decryptReport, 
  sealedBoxEncrypt, 
  sealedBoxDecrypt, 
  validateKeyFormat, 
  generateReporterSecret 
} from './encryption';

describe('Cryptographic Hash Functions', () => {
  test('generateNullifierHash produces valid 32-byte hash', () => {
    const reporterSecret = '0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef';
    const externalNullifier = 'report-system-v1';
    
    const hash = generateNullifierHash(reporterSecret, externalNullifier);
    
    expect(hash).toMatch(/^0x[0-9a-fA-F]{64}$/);
    expect(validateHashFormat(hash)).toBe(true);
  });

  test('generateSignalHash produces valid hash for CID', () => {
    const cid = 'bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi';
    
    const hash = generateSignalHash(cid);
    
    expect(hash).toMatch(/^0x[0-9a-fA-F]{64}$/);
    expect(validateHashFormat(hash)).toBe(true);
  });

  test('hexToField converts hex strings safely', () => {
    const hexValue = '0x1234567890abcdef';
    
    const field = hexToField(hexValue);
    
    expect(field).toBeDefined();
    expect(typeof field.toString()).toBe('string');
  });

  test('generateNullifierHash throws on invalid inputs', () => {
    expect(() => generateNullifierHash('', 'test')).toThrow();
    expect(() => generateNullifierHash('invalid-hex', 'test')).toThrow();
    expect(() => generateNullifierHash('0x123', '')).toThrow();
  });

  test('generateSignalHash throws on invalid CID', () => {
    expect(() => generateSignalHash('')).toThrow();
    expect(() => generateSignalHash('invalid-cid')).toThrow();
  });
});

describe('Encryption Functions', () => {
  test('generateKeyPair produces valid key pair', async () => {
    const keyPair = await generateKeyPair();
    
    expect(keyPair.publicKey).toMatch(/^[0-9a-fA-F]+$/);
    expect(keyPair.privateKey).toMatch(/^[0-9a-fA-F]+$/);
    expect(await validateKeyFormat(keyPair.publicKey, 'public')).toBe(true);
    expect(await validateKeyFormat(keyPair.privateKey, 'private')).toBe(true);
  });

  test('encrypt and decrypt report content', async () => {
    const senderKeyPair = await generateKeyPair();
    const recipientKeyPair = await generateKeyPair();
    const reportData = { type: 'incident', content: 'test report' };
    
    const encrypted = await encryptReport(
      reportData, 
      recipientKeyPair.publicKey, 
      senderKeyPair.privateKey
    );
    
    const decrypted = await decryptReport(
      encrypted, 
      senderKeyPair.publicKey, 
      recipientKeyPair.privateKey
    );
    
    expect(JSON.parse(decrypted)).toEqual(reportData);
  });

  test('sealed box encrypt and decrypt', async () => {
    const keyPair = await generateKeyPair();
    const data = 'sensitive report content';
    
    const encrypted = await sealedBoxEncrypt(data, keyPair.publicKey);
    const decrypted = await sealedBoxDecrypt(
      encrypted, 
      keyPair.publicKey, 
      keyPair.privateKey
    );
    
    expect(decrypted).toBe(data);
  });

  test('generateReporterSecret produces valid secret', async () => {
    const secret = await generateReporterSecret();
    
    expect(secret).toMatch(/^[0-9a-fA-F]{64}$/);
    expect(secret.length).toBe(64); // 32 bytes = 64 hex chars
  });

  test('encryption throws on invalid keys', async () => {
    const keyPair = await generateKeyPair();
    
    await expect(encryptReport('data', 'invalid-key', keyPair.privateKey)).rejects.toThrow();
    await expect(encryptReport('data', keyPair.publicKey, 'invalid-key')).rejects.toThrow();
  });
});