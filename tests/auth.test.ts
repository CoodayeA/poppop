import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ClearingManager } from '../src/server/clearing-manager';
import { buildApp } from '../src/server/server';
import { testConfig } from './helpers';

describe('local accounts & session cookies', () => {
  it('registers, logs out, logs in, rejects bad passwords, and blocks cross-origin CSRF', async () => {
    const dataDir = mkdtempSync(path.join(tmpdir(), 'poppop-auth-'));
    const config = testConfig({
      dataDir,
      deploymentMode: 'multi',
      masterEncryptionKey: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    });
    const manager = new ClearingManager(config);
    manager.start();
    const app = await buildApp(manager);
    try {
      const reg = await app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: {
          username: 'alice',
          email: 'alice@example.com',
          displayName: 'Alice',
          password: 'password123',
        },
      });
      expect(reg.statusCode).toBe(201);
      expect(reg.json().user.username).toBe('alice');
      const cookie = reg.headers['set-cookie'];
      expect(cookie).toBeDefined();
      const cookieHeader = Array.isArray(cookie) ? cookie[0].split(';')[0] : String(cookie).split(';')[0];

      const me = await app.inject({
        method: 'GET',
        url: '/api/auth/me',
        headers: { cookie: cookieHeader },
      });
      expect(me.statusCode).toBe(200);
      expect(me.json().user.displayName).toBe('Alice');

      // Duplicate username rejected
      const dup = await app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: { username: 'Alice', email: 'other@example.com', password: 'password123' },
      });
      expect(dup.statusCode).toBe(409);

      // Cross-origin CSRF rejected
      const csrf = await app.inject({
        method: 'POST',
        url: '/api/auth/logout',
        headers: { cookie: cookieHeader, host: 'localhost:3000', origin: 'https://evil.example.com' },
      });
      expect(csrf.statusCode).toBe(403);

      // Logout clears session
      const out = await app.inject({
        method: 'POST',
        url: '/api/auth/logout',
        headers: { cookie: cookieHeader },
      });
      expect(out.statusCode).toBe(200);

      const afterOut = await app.inject({
        method: 'GET',
        url: '/api/auth/me',
        headers: { cookie: cookieHeader },
      });
      expect(afterOut.json().user).toBeNull();

      // Bad password fails
      const badLogin = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { identifier: 'alice', password: 'nope' },
      });
      expect(badLogin.statusCode).toBe(401);

      // Valid login by email succeeds
      const login = await app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { identifier: 'alice@example.com', password: 'password123' },
      });
      expect(login.statusCode).toBe(200);
      expect(login.json().user.username).toBe('alice');
    } finally {
      await app.close();
      manager.stop();
      rmSync(dataDir, { recursive: true, force: true });
    }
  });

  it('promotes only one of two concurrent first registrations to admin', async () => {
    const dataDir = mkdtempSync(path.join(tmpdir(), 'poppop-auth-race-'));
    const config = testConfig({
      dataDir,
      deploymentMode: 'multi',
      masterEncryptionKey: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    });
    const manager = new ClearingManager(config);
    manager.start();
    const app = await buildApp(manager);
    try {
      const payload = (name: string) => ({
        method: 'POST' as const,
        url: '/api/auth/register',
        payload: { username: name, email: `${name}@example.com`, password: 'password123' },
      });
      const [a, b] = await Promise.all([app.inject(payload('first_a')), app.inject(payload('first_b'))]);
      expect(a.statusCode).toBe(201);
      expect(b.statusCode).toBe(201);
      const roles = [a.json().user.role, b.json().user.role].sort();
      expect(roles).toEqual(['admin', 'user']);
    } finally {
      await app.close();
      manager.stop();
      rmSync(dataDir, { recursive: true, force: true });
    }
  });
});
