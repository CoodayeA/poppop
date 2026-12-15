import { describe, expect, it } from 'vitest';
import {
  decryptSecret,
  deriveMasterKey,
  encryptSecret,
  generateEd25519Keypair,
  hashPassword,
  signEd25519,
  verifyEd25519,
  verifyPassword,
} from '../src/server/crypto';

describe('crypto vault & identity primitives', () => {
  it('encrypts and decrypts secrets with AES-256-GCM and rejects tampering or wrong AAD', () => {
    const key = deriveMasterKey('a-very-long-master-encryption-secret-for-testing');
    const envelope = encryptSecret('sk-deepseek-secret-1234', key, 'clearing:moss:api_key');
    expect(envelope.startsWith('v1:')).toBe(true);
    expect(envelope).not.toContain('sk-deepseek-secret');
    expect(decryptSecret(envelope, key, 'clearing:moss:api_key')).toBe('sk-deepseek-secret-1234');

    expect(() => decryptSecret(envelope, key, 'clearing:other:api_key')).toThrow();
    // Flip one bit so the byte always changes; overwriting it with a fixed value is a no-op when it already matches.
    const flipLastByte = (hex: string) => {
      const bytes = Buffer.from(hex, 'hex');
      bytes[bytes.length - 1] ^= 0x01;
      return bytes.toString('hex');
    };
    const parts = envelope.split(':');
    const tamperedCiphertext = [parts[0], parts[1], parts[2], flipLastByte(parts[3])].join(':');
    const tamperedTag = [parts[0], parts[1], flipLastByte(parts[2]), parts[3]].join(':');
    expect(tamperedCiphertext).not.toBe(envelope);
    expect(() => decryptSecret(tamperedCiphertext, key, 'clearing:moss:api_key')).toThrow();
    expect(() => decryptSecret(tamperedTag, key, 'clearing:moss:api_key')).toThrow();
  });

  it('hashes and verifies passwords with scrypt', async () => {
    const hash = await hashPassword('correct-horse-battery');
    expect(hash.startsWith('scrypt$')).toBe(true);
    expect(await verifyPassword('correct-horse-battery', hash)).toBe(true);
    expect(await verifyPassword('wrong-password', hash)).toBe(false);
  });

  it('generates Ed25519 keypairs and signs/verifies payloads', () => {
    const kp = generateEd25519Keypair();
    expect(kp.publicKeyPem).toContain('PUBLIC KEY');
    expect(kp.privateKeyPem).toContain('PRIVATE KEY');
    const sig = signEd25519('hello-clearing', kp.privateKeyPem);
    expect(verifyEd25519('hello-clearing', sig, kp.publicKeyPem)).toBe(true);
    expect(verifyEd25519('tampered', sig, kp.publicKeyPem)).toBe(false);
  });
});
