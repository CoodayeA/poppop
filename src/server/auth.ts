import { createHash } from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Config } from './config';
import { transactional } from './db';
import { HttpError } from './errors';
import { generateSessionToken, hashPassword, hashToken, verifyPassword } from './crypto';
import {
  countUsers,
  createSession,
  createUser,
  deleteSession,
  findUserByIdentifier,
  getSessionUser,
  getUserByEmail,
  getUserByUsername,
  pruneExpiredSessions,
  toPublicUser,
  type HubDb,
  type UserRecord,
} from './hub-db';
import type { ClearingSummary } from '../shared/types';

export const SESSION_COOKIE = 'poppop_session';
const SESSION_TTL_MS = 30 * 86_400_000;

const registerSchema = z.object({
  username: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_-]{3,24}$/, 'Username must be 3-24 letters, numbers, - or _.'),
  email: z.string().trim().email('Please enter a valid email address.').max(120),
  displayName: z.string().trim().min(1).max(32).optional(),
  password: z.string().min(8, 'Password must be at least 8 characters.').max(128),
});

const loginSchema = z.object({
  identifier: z.string().trim().min(1).max(120),
  password: z.string().min(1).max(128),
});

class AuthLimiter {
  private hits = new Map<string, number[]>();

  consume(ip: string, now = Date.now()): { allowed: boolean; retryAfterSeconds: number } {
    const key = createHash('sha256').update(ip).digest('hex').slice(0, 24);
    const windowMs = 600_000;
    const max = 12;
    const recent = (this.hits.get(key) ?? []).filter((t) => now - t < windowMs);
    if (recent.length >= max) {
      const retryAfterSeconds = Math.max(1, Math.ceil((recent[0] + windowMs - now) / 1000));
      this.hits.set(key, recent);
      return { allowed: false, retryAfterSeconds };
    }
    recent.push(now);
    this.hits.set(key, recent);
    if (this.hits.size > 1000) {
      const cutoff = now - windowMs;
      for (const [k, times] of this.hits) {
        if (!times.length || times[times.length - 1] < cutoff) this.hits.delete(k);
      }
    }
    return { allowed: true, retryAfterSeconds: 0 };
  }
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function resolveSessionUser(request: FastifyRequest, hubDb: HubDb): UserRecord | null {
  const cookies = parseCookies(request.headers.cookie);
  const token = cookies[SESSION_COOKIE];
  if (!token) return null;
  return getSessionUser(hubDb, hashToken(token));
}

function isSecureCookie(request: FastifyRequest, config: Config): boolean {
  if (request.protocol === 'https') return true;
  if (config.publicUrl.startsWith('https://')) return true;
  return false;
}

function setSessionCookie(reply: FastifyReply, request: FastifyRequest, config: Config, token: string): void {
  const secure = isSecureCookie(request, config) ? '; Secure' : '';
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  reply.header(
    'set-cookie',
    `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`,
  );
}

function clearSessionCookie(reply: FastifyReply, request: FastifyRequest, config: Config): void {
  const secure = isSecureCookie(request, config) ? '; Secure' : '';
  reply.header('set-cookie', `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`);
}

/** Rejects cross-origin state-changing requests authenticated via session cookies. */
export function assertSameOrigin(request: FastifyRequest, config: Config): void {
  const secFetchSite = request.headers['sec-fetch-site'];
  if (typeof secFetchSite === 'string' && secFetchSite === 'cross-site') {
    throw new HttpError(403, 'csrf_rejected', 'Cross-site requests are not permitted.');
  }
  const originHeader = request.headers.origin;
  const refererHeader = request.headers.referer;
  const source = typeof originHeader === 'string' ? originHeader : typeof refererHeader === 'string' ? refererHeader : '';
  if (!source) return;

  let sourceOrigin: string;
  try {
    sourceOrigin = new URL(source).origin;
  } catch {
    throw new HttpError(403, 'csrf_rejected', 'Invalid request origin.');
  }

  const allowed = new Set<string>();
  const host = request.headers.host;
  if (typeof host === 'string' && host) {
    allowed.add(`http://${host}`);
    allowed.add(`https://${host}`);
  }
  if (config.publicUrl) {
    try {
      allowed.add(new URL(config.publicUrl).origin);
    } catch {
      // ignore invalid config.publicUrl
    }
  }
  if (!allowed.has(sourceOrigin)) {
    throw new HttpError(403, 'csrf_rejected', 'Cross-origin request rejected.');
  }
}

export function registerAuthRoutes(
  app: FastifyInstance,
  opts: {
    hubDb: HubDb;
    config: Config;
    listOwnedClearings: (userId: number) => ClearingSummary[];
    onUserSeen?: (userId: number) => void;
  },
): void {
  const { hubDb, config, listOwnedClearings, onUserSeen } = opts;
  const limiter = new AuthLimiter();

  app.post('/api/auth/register', async (request, reply) => {
    assertSameOrigin(request, config);
    const rate = limiter.consume(request.ip || 'unknown');
    if (!rate.allowed) {
      throw new HttpError(429, 'rate_limited', `Too many attempts — try again in ${rate.retryAfterSeconds}s.`, rate.retryAfterSeconds);
    }
    const parsed = registerSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: { code: 'invalid_registration', message: parsed.error.issues.map((i) => i.message).join('; ') },
      });
    }
    const { username, email, password } = parsed.data;
    if (getUserByUsername(hubDb, username)) {
      return reply.code(409).send({ error: { code: 'username_taken', message: 'That username is already taken.' } });
    }
    if (getUserByEmail(hubDb, email)) {
      return reply.code(409).send({ error: { code: 'email_taken', message: 'An account with that email already exists.' } });
    }

    const passwordHash = await hashPassword(password);
    const displayName = parsed.data.displayName?.trim() || username;
    // Count-and-create must be atomic: two concurrent first registrations could otherwise both see
    // zero users (the password hash above is async) and both become admin.
    const user = transactional(hubDb, () => {
      const role = countUsers(hubDb) === 0 ? 'admin' : 'user';
      return createUser(hubDb, { username, email, displayName, passwordHash, role });
    });
    const { token, tokenHash } = generateSessionToken();
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
    createSession(hubDb, { userId: user.id, tokenHash, expiresAt });
    pruneExpiredSessions(hubDb);
    setSessionCookie(reply, request, config, token);
    onUserSeen?.(user.id);
    return reply.code(201).send({ user: toPublicUser(user), clearings: listOwnedClearings(user.id) });
  });

  app.post('/api/auth/login', async (request, reply) => {
    assertSameOrigin(request, config);
    const rate = limiter.consume(request.ip || 'unknown');
    if (!rate.allowed) {
      throw new HttpError(429, 'rate_limited', `Too many login attempts — try again in ${rate.retryAfterSeconds}s.`, rate.retryAfterSeconds);
    }
    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: { code: 'invalid_login', message: 'Please provide both username/email and password.' },
      });
    }
    const user = findUserByIdentifier(hubDb, parsed.data.identifier);
    if (!user || !(await verifyPassword(parsed.data.password, user.passwordHash))) {
      return reply.code(401).send({
        error: { code: 'bad_credentials', message: 'Username/email or password did not match.' },
      });
    }
    const { token, tokenHash } = generateSessionToken();
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
    createSession(hubDb, { userId: user.id, tokenHash, expiresAt });
    pruneExpiredSessions(hubDb);
    setSessionCookie(reply, request, config, token);
    onUserSeen?.(user.id);
    return reply.send({ user: toPublicUser(user), clearings: listOwnedClearings(user.id) });
  });

  app.post('/api/auth/logout', async (request, reply) => {
    assertSameOrigin(request, config);
    const cookies = parseCookies(request.headers.cookie);
    const token = cookies[SESSION_COOKIE];
    if (token) deleteSession(hubDb, hashToken(token));
    clearSessionCookie(reply, request, config);
    return { ok: true };
  });

  app.get('/api/auth/me', async (request, reply) => {
    reply.header('cache-control', 'no-store');
    const user = resolveSessionUser(request, hubDb);
    if (!user) return { user: null, clearings: [] };
    onUserSeen?.(user.id);
    return { user: toPublicUser(user), clearings: listOwnedClearings(user.id) };
  });
}
