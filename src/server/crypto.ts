import {
  createCipheriv,
  createDecipheriv,
  createHash,
  generateKeyPairSync,
  randomBytes,
  scrypt,
  sign,
  timingSafeEqual,
  verify,
} from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Config } from './config';

/** Converts an arbitrary-length master secret string (or 64-char hex key) into a 32-byte AES key. */
export function deriveMasterKey(secret: string): Buffer {
  const trimmed = secret.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }
  return createHash('sha256').update(trimmed, 'utf8').digest();
}

/**
 * Resolves the 32-byte master encryption key. In `multi` mode, MASTER_ENCRYPTION_KEY is required.
 * In `single`/test mode, falls back to a persisted 0600 key under dataDir (or ephemeral in tests).
 */
export function resolveOrCreateLocalMasterKey(config: Config): Buffer {
  if (config.masterEncryptionKey) {
    return deriveMasterKey(config.masterEncryptionKey);
  }
  if (config.deploymentMode === 'multi') {
    throw new Error('MASTER_ENCRYPTION_KEY is required when DEPLOYMENT_MODE=multi.');
  }
  if (config.nodeEnv === 'test') {
    return randomBytes(32);
  }
  const keyFile = path.join(config.dataDir, '.hub-key');
  if (existsSync(keyFile)) {
    const raw = readFileSync(keyFile, 'utf8').trim();
    if (/^[0-9a-fA-F]{64}$/.test(raw)) return Buffer.from(raw, 'hex');
  }
  mkdirSync(config.dataDir, { recursive: true });
  const generated = randomBytes(32);
  writeFileSync(keyFile, generated.toString('hex'), { mode: 0o600 });
  return generated;
}

export function encryptSecret(plaintext: string, masterKey: Buffer, aad: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', masterKey, iv);
  cipher.setAAD(Buffer.from(aad, 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('hex')}:${tag.toString('hex')}:${ciphertext.toString('hex')}`;
}

export function decryptSecret(envelope: string, masterKey: Buffer, aad: string): string {
  const parts = envelope.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Unsupported encrypted secret format');
  }
  const iv = Buffer.from(parts[1], 'hex');
  const tag = Buffer.from(parts[2], 'hex');
  const ciphertext = Buffer.from(parts[3], 'hex');
  if (iv.length !== 12 || tag.length !== 16) {
    throw new Error('Malformed encrypted secret envelope');
  }
  const decipher = createDecipheriv('aes-256-gcm', masterKey, iv);
  decipher.setAAD(Buffer.from(aad, 'utf8'));
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return plaintext.toString('utf8');
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = await new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
  return `scrypt$${salt.toString('hex')}$${derived.toString('hex')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const salt = Buffer.from(parts[1], 'hex');
  const expected = Buffer.from(parts[2], 'hex');
  if (salt.length === 0 || expected.length !== 64) return false;
  const derived = await new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
  return timingSafeEqual(derived, expected);
}

export function generateSessionToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString('base64url');
  const tokenHash = hashToken(token);
  return { token, tokenHash };
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export function generateEd25519Keypair(): {
  publicKeyPem: string;
  privateKeyPem: string;
  fingerprint: string;
} {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const fingerprint = createHash('sha256').update(publicKey, 'utf8').digest('hex').slice(0, 16);
  return { publicKeyPem: publicKey, privateKeyPem: privateKey, fingerprint };
}

export function signEd25519(data: string | Buffer, privateKeyPem: string): string {
  const payload = typeof data === 'string' ? Buffer.from(data, 'utf8') : data;
  return sign(null, payload, privateKeyPem).toString('base64');
}

export function verifyEd25519(data: string | Buffer, signatureB64: string, publicKeyPem: string): boolean {
  try {
    const payload = typeof data === 'string' ? Buffer.from(data, 'utf8') : data;
    const signature = Buffer.from(signatureB64, 'base64');
    return verify(null, payload, publicKeyPem, signature);
  } catch {
    return false;
  }
}
