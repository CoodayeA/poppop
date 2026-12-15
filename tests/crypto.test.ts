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
    const parts = envelope.split(':');
    parts[3] = `${parts[3].slice(0, -2)}ff`;
    expect(() => decryptSecret(parts.join(':'), key, 'clearing:moss:api_key')).toThrow();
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
