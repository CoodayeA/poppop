import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { z } from 'zod';
import { isPrivateIp } from '../brain/providers';
import { signEd25519, verifyEd25519 } from '../crypto';
import { HttpError } from '../errors';
import { recordFederationNonce, type HubDb } from '../hub-db';

export const FEDERATION_PROTOCOL = 'poppop-fed/1';
export const MAX_FEDERATION_CLOCK_SKEW_MS = 5 * 60 * 1000;

export type FederationMessageType = 'postcard' | 'visit.request' | 'visit.turn' | 'visit.end' | 'sky_signal';

export interface FederationEnvelope<T = unknown> {
  protocol: typeof FEDERATION_PROTOCOL;
  id: string;
  type: FederationMessageType;
  fromHandle: string;
  toHandle: string;
  sentAt: string;
  publicKeyPem: string;
  payload: T;
  signature: string;
}

export const federationEnvelopeSchema = z.object({
  protocol: z.literal(FEDERATION_PROTOCOL),
  id: z.string().trim().min(8).max(128),
  type: z.enum(['postcard', 'visit.request', 'visit.turn', 'visit.end', 'sky_signal']),
  fromHandle: z.string().trim().min(1).max(160),
  toHandle: z.string().trim().min(1).max(160),
  sentAt: z.string().trim().min(1).max(64),
  publicKeyPem: z.string().min(32).max(2048),
  payload: z.unknown(),
  signature: z.string().trim().min(16).max(512),
});

function canonicalValue(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((item) => canonicalValue(item));
  const out: Record<string, unknown> = {};
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  for (const [k, v] of entries) {
    out[k] = canonicalValue(v);
  }
  return out;
}

export function canonicalEnvelopeString<T>(
  envelope: Omit<FederationEnvelope<T>, 'signature'>,
): string {
  return JSON.stringify(
    canonicalValue({
      protocol: envelope.protocol,
      id: envelope.id,
      type: envelope.type,
      fromHandle: envelope.fromHandle,
      toHandle: envelope.toHandle,
      sentAt: envelope.sentAt,
      publicKeyPem: envelope.publicKeyPem,
      payload: envelope.payload,
    }),
  );
}

export function signEnvelope<T>(
  unsigned: Omit<FederationEnvelope<T>, 'signature'>,
  privateKeyPem: string,
): FederationEnvelope<T> {
  const canonical = canonicalEnvelopeString(unsigned);
  const signature = signEd25519(canonical, privateKeyPem);
  return { ...unsigned, signature };
}

export function verifyEnvelope(
  raw: unknown,
  hubDb: HubDb,
  nowMs = Date.now(),
): FederationEnvelope {
  const parsed = federationEnvelopeSchema.safeParse(raw);
  if (!parsed.success) {
    throw new HttpError(400, 'invalid_envelope', 'Malformed federation envelope.');
  }
  const env = parsed.data as FederationEnvelope;

  const sentMs = Date.parse(env.sentAt);
  if (!Number.isFinite(sentMs) || Math.abs(nowMs - sentMs) > MAX_FEDERATION_CLOCK_SKEW_MS) {
    throw new HttpError(401, 'stale_envelope', 'Federation envelope timestamp outside allowed window.');
  }

  const unsigned: Omit<FederationEnvelope, 'signature'> = {
    protocol: env.protocol,
    id: env.id,
    type: env.type,
    fromHandle: env.fromHandle,
    toHandle: env.toHandle,
    sentAt: env.sentAt,
    publicKeyPem: env.publicKeyPem,
    payload: env.payload,
  };
  const canonical = canonicalEnvelopeString(unsigned);
  if (!verifyEd25519(canonical, env.signature, env.publicKeyPem)) {
    throw new HttpError(401, 'invalid_signature', 'Invalid Ed25519 federation signature.');
  }

  const accepted = recordFederationNonce(hubDb, env.id, new Date(nowMs).toISOString());
  if (!accepted) {
    throw new HttpError(409, 'replay_detected', 'Duplicate federation envelope nonce.');
  }

  return env;
}

export async function assertSafeFederationUrl(rawUrl: string, allowLocalhost: boolean): Promise<string> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new HttpError(400, 'invalid_server_url', 'Invalid federation server URL.');
  }
  if (url.username || url.password) {
    throw new HttpError(400, 'invalid_server_url', 'Credentials are not allowed in federation URLs.');
  }
  const hostname = url.hostname.toLowerCase();
  const isLoopbackHost = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';

  if (url.protocol === 'https:') {
    // always ok subject to IP check below
  } else if (url.protocol === 'http:' && allowLocalhost && isLoopbackHost) {
    // allowed in local development / integration tests
  } else {
    throw new HttpError(400, 'unsafe_server_url', 'Remote federation URLs must use HTTPS.');
  }

  if (allowLocalhost && isLoopbackHost) {
    return url.toString().replace(/\/$/, '');
  }

  if (isIP(hostname)) {
    if (isPrivateIp(hostname)) {
      throw new HttpError(400, 'unsafe_server_url', 'Private network addresses are blocked for federation.');
    }
    return url.toString().replace(/\/$/, '');
  }

  try {
    const records = await lookup(hostname, { all: true });
    for (const record of records) {
      if (isPrivateIp(record.address)) {
        throw new HttpError(400, 'unsafe_server_url', 'Federation host resolves to a private network address.');
      }
    }
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(400, 'unsafe_server_url', `Could not resolve federation host ${hostname}.`);
  }

  return url.toString().replace(/\/$/, '');
}

export function originForHost(host: string, allowLocalhost: boolean): string {
  const clean = host.trim().toLowerCase();
  if (!clean || /[/\\?#@]/.test(clean)) {
    throw new HttpError(400, 'invalid_handle', 'Invalid remote server host.');
  }
  const hostname = clean.startsWith('[')
    ? clean.slice(1, clean.indexOf(']') === -1 ? clean.length : clean.indexOf(']'))
    : clean.split(':')[0];
  const isLoopback = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
  if (allowLocalhost && isLoopback) {
    return `http://${clean}`;
  }
  return `https://${clean}`;
}
