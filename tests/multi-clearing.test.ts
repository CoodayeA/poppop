import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PLACES } from '../src/shared/catalog';
import { FALLBACK_IDENTITY } from '../src/server/brain/fallback';
import { ClearingManager } from '../src/server/clearing-manager';
import { openDb } from '../src/server/db';
import * as repo from '../src/server/repo';
import { buildApp } from '../src/server/server';
import { testConfig } from './helpers';

describe('multi-clearing engine, legacy migration & BYOK isolation', () => {
  it('migrates an existing poppop.db as flagship and isolates hatched clearings & BYOK settings', async () => {
    const dataDir = mkdtempSync(path.join(tmpdir(), 'poppop-multi-'));

    // Seed a pre-existing legacy poppop.db before starting ClearingManager.
    const legacyDb = openDb(dataDir, 'poppop.db');
    repo.saveCreature(legacyDb, { ...FALLBACK_IDENTITY, name: 'Wick', species: 'emberback beetle' });
    repo.addNote(legacyDb, { visitorName: 'Cody', body: 'Hello Wick!', ipHash: 'abc' });
    legacyDb.close();

    const config = testConfig({
      dataDir,
      deploymentMode: 'multi',
      masterEncryptionKey: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      proposalsEnabled: true,
    });
    const manager = new ClearingManager(config);
    manager.start();
    const app = await buildApp(manager);
    try {
      // Flagship world at /api/world preserves legacy creature + note.
      const flagshipWorld = await app.inject({ method: 'GET', url: '/api/world' });
      expect(flagshipWorld.statusCode).toBe(200);
      expect(flagshipWorld.json().creature.name).toBe('Wick');
      expect(flagshipWorld.json().notes).toHaveLength(1);
      expect(flagshipWorld.json().proposalsEnabled).toBe(true);

      // Register user A and hatch a clearing with an encrypted BYOK key.
      const regA = await app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: { username: 'maya', email: 'maya@example.com', password: 'password123' },
      });
      const cookieA = String(regA.headers['set-cookie']).split(';')[0];

      const hatchA = await app.inject({
        method: 'POST',
        url: '/api/clearings',
        headers: { cookie: cookieA },
        payload: {
          slug: 'moss-pond',
          brainMode: 'mock',
          provider: 'openai',
          visibility: 'public',
          whisper: 'quiet rain on ferns',
        },
      });
      expect(hatchA.statusCode).toBe(201);
      expect(hatchA.json().slug).toBe('moss-pond');

      // Wait briefly for mock genesis to commit in moss-pond.
      await new Promise((r) => setTimeout(r, 40));

      const worldA = await app.inject({
        method: 'GET',
        url: '/api/clearings/moss-pond/world',
        headers: { cookie: cookieA },
      });
      expect(worldA.statusCode).toBe(200);
      const snapA = worldA.json();
      expect(snapA.slug).toBe('moss-pond');
      expect(snapA.isOwner).toBe(true);
      expect(snapA.proposalsEnabled).toBe(false);
      expect(snapA.notes).toHaveLength(0); // completely isolated from Wick!

      // Post a note to moss-pond and verify Wick doesn't receive it.
      const noteA = await app.inject({
        method: 'POST',
        url: '/api/clearings/moss-pond/notes',
        payload: { name: 'Maya', body: 'Welcome to moss-pond.' },
      });
      expect(noteA.statusCode).toBe(201);
      expect((await app.inject({ method: 'GET', url: '/api/world' })).json().notes).toHaveLength(1);
      expect((await app.inject({ method: 'GET', url: '/api/clearings/moss-pond/world' })).json().notes).toHaveLength(1);

      // Update settings with a BYOK key (encrypted, only last4 returned) and private visibility.
      const patch = await app.inject({
        method: 'PATCH',
        url: '/api/clearings/moss-pond/settings',
        headers: { cookie: cookieA },
        payload: {
          visibility: 'private',
          provider: 'deepseek',
          apiKey: 'sk-secret-user-key-9876',
        },
      });
      expect(patch.statusCode).toBe(200);
      expect(patch.json().hasApiKey).toBe(true);
      expect(patch.json().apiKeyLast4).toBe('9876');
      expect(JSON.stringify(patch.json())).not.toContain('sk-secret-user-key-9876');

      // Unauthenticated visitor cannot view a private clearing or its settings.
      const anonWorld = await app.inject({ method: 'GET', url: '/api/clearings/moss-pond/world' });
      expect(anonWorld.statusCode).toBe(403);
      const anonSettings = await app.inject({ method: 'GET', url: '/api/clearings/moss-pond/settings' });
      expect(anonSettings.statusCode).toBe(401);

      // Register user B; user B cannot read/modify user A's clearing settings.
      const regB = await app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: { username: 'leo', email: 'leo@example.com', password: 'password123' },
      });
      const cookieB = String(regB.headers['set-cookie']).split(';')[0];
      const forbiddenSettings = await app.inject({
        method: 'GET',
        url: '/api/clearings/moss-pond/settings',
        headers: { cookie: cookieB },
      });
      expect(forbiddenSettings.statusCode).toBe(403);

      // Meadow lists flagship Wick (public) and excludes private moss-pond.
      const meadow = await app.inject({ method: 'GET', url: '/api/meadow' });
      expect(meadow.statusCode).toBe(200);
      const slugs = meadow.json().clearings.map((c: { slug: string }) => c.slug);
      expect(slugs).toContain('wick');
      expect(slugs).not.toContain('moss-pond');
    } finally {
      await app.close();
      manager.stop();
      rmSync(dataDir, { recursive: true, force: true });
    }
  });

  it('supports fresh-start flagship onboarding, keyless multi boot, and first-user admin bootstrap', async () => {
    const dataDir = mkdtempSync(path.join(tmpdir(), 'poppop-onboard-'));
    const config = testConfig({
      dataDir,
      deploymentMode: 'multi',
      flagshipOnboarding: true,
      brainMode: 'live',
      deepseekApiKey: '',
      masterEncryptionKey: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    });
    const manager = new ClearingManager(config);
    manager.start();
    const app = await buildApp(manager);

    try {
      expect(manager.needsFlagshipOnboarding()).toBe(true);
      const healthBefore = await app.inject({ method: 'GET', url: '/api/health' });
      expect(healthBefore.statusCode).toBe(200);
      expect(healthBefore.json().status).toBe('onboarding');
      expect(healthBefore.json().needsOnboarding).toBe(true);

      const meadowBefore = await app.inject({ method: 'GET', url: '/api/meadow' });
      expect(meadowBefore.json().needsOnboarding).toBe(true);

      const regAdmin = await app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: { username: 'cody', email: 'cody@example.com', displayName: 'Cody', password: 'password123' },
      });
      expect(regAdmin.statusCode).toBe(201);
      expect(regAdmin.json().user.role).toBe('admin');
      const adminCookie = String(regAdmin.headers['set-cookie']).split(';')[0];

      const regSecond = await app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: { username: 'visitor', email: 'visitor@example.com', password: 'password123' },
      });
      expect(regSecond.json().user.role).toBe('user');

      // Hatch flagship in mock mode without needing any .env DeepSeek key.
      const hatchFlagship = await app.inject({
        method: 'POST',
        url: '/api/clearings',
        headers: { cookie: adminCookie },
        payload: {
          slug: 'hearth',
          biome: 'moonlit_fen',
          brainMode: 'mock',
          visibility: 'public',
          whisper: 'warm rain and cedar',
        },
      });
      expect(hatchFlagship.statusCode).toBe(201);
      expect(hatchFlagship.json().isFlagship).toBe(true);
      expect(hatchFlagship.json().biome).toBe('moonlit_fen');
      expect(manager.needsFlagshipOnboarding()).toBe(false);

      await new Promise((r) => setTimeout(r, 40));

      const worldRes = await app.inject({
        method: 'GET',
        url: '/api/world',
        headers: { cookie: adminCookie },
      });
      expect(worldRes.statusCode).toBe(200);
      expect(worldRes.json().isOwner).toBe(true);
      expect(worldRes.json().slug).toBe('hearth');
      expect(worldRes.json().biome).toBe('moonlit_fen');

      // Hollow nav doorstep stays outside the mound radius so creatures never clip inside.
      const hollowDist = Math.hypot(
        PLACES.hollow.nav.x - PLACES.hollow.feature.x,
        PLACES.hollow.nav.z - PLACES.hollow.feature.z,
      );
      expect(hollowDist).toBeGreaterThan(3.0);
    } finally {
      await app.close();
      manager.stop();
      rmSync(dataDir, { recursive: true, force: true });
    }
  });
});
