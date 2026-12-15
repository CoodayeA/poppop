import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ClearingManager } from '../src/server/clearing-manager';
import * as repo from '../src/server/repo';
import { buildApp } from '../src/server/server';
import type { ClearingExportBundle } from '../src/shared/types';
import { testConfig } from './helpers';

describe('Phase 5 clearing export & import portability', () => {
  it('exports a clearing without API keys and imports its SQLite memory & Ed25519 key on a second server', async () => {
    const dirA = mkdtempSync(path.join(tmpdir(), 'poppop-port-a-'));
    const dirB = mkdtempSync(path.join(tmpdir(), 'poppop-port-b-'));

    const managerA = new ClearingManager(
      testConfig({
        dataDir: dirA,
        deploymentMode: 'multi',
        masterEncryptionKey: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      }),
    );
    managerA.start();
    const appA = await buildApp(managerA);

    const managerB = new ClearingManager(
      testConfig({
        dataDir: dirB,
        deploymentMode: 'multi',
        masterEncryptionKey: 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210',
      }),
    );
    managerB.start();
    const appB = await buildApp(managerB);

    try {
      const regA = await appA.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: { username: 'traveler', email: 'traveler@example.com', password: 'password123' },
      });
      const cookieA = String(regA.headers['set-cookie']).split(';')[0];

      await appA.inject({
        method: 'POST',
        url: '/api/clearings',
        headers: { cookie: cookieA },
        payload: { slug: 'willow', brainMode: 'mock', visibility: 'public' },
      });

      for (let i = 0; i < 30; i += 1) {
        if (repo.getCreature(managerA.getClearing('willow')!.db)) break;
        await new Promise((r) => setTimeout(r, 20));
      }

      // Add a visitor note and a memory before exporting
      await appA.inject({
        method: 'POST',
        url: '/api/clearings/willow/notes',
        payload: { name: 'Friend', body: 'Safe travels across servers!' },
      });
      repo.addMemories(managerA.getClearing('willow')!.db, [{ text: 'Remember the willow lantern.', importance: 0.9 }]);
      const origPubKey = managerA.getClearing('willow')!.record.ed25519PublicKey;
      const origCreatureName = repo.getCreature(managerA.getClearing('willow')!.db)!.name;

      const exportRes = await appA.inject({
        method: 'GET',
        url: '/api/clearings/willow/export',
        headers: { cookie: cookieA },
      });
      expect(exportRes.statusCode).toBe(200);
      const bundle = exportRes.json() as ClearingExportBundle;
      expect(bundle.version).toBe(1);
      expect(bundle.slug).toBe('willow');
      expect(bundle.ed25519PublicKey).toBe(origPubKey);
      expect(JSON.stringify(bundle)).not.toContain('apiKeyEnc');

      // Import onto server B under a fresh user account
      const regB = await appB.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: { username: 'selfhoster', email: 'selfhoster@example.com', password: 'password123' },
      });
      const cookieB = String(regB.headers['set-cookie']).split(';')[0];

      const importRes = await appB.inject({
        method: 'POST',
        url: '/api/clearings/import',
        headers: { cookie: cookieB },
        payload: { bundle },
      });
      expect(importRes.statusCode).toBe(201);
      expect(importRes.json().slug).toBe('willow');

      const importedManaged = managerB.getClearing('willow')!;
      expect(importedManaged.record.ed25519PublicKey).toBe(origPubKey);
      expect(repo.getCreature(importedManaged.db)!.name).toBe(origCreatureName);
      expect(repo.listNotes(importedManaged.db, 10)).toHaveLength(1);
      expect(repo.listMemories(importedManaged.db).some((m) => m.text.includes('willow lantern'))).toBe(true);
    } finally {
      await appA.close();
      await appB.close();
      managerA.stop();
      managerB.stop();
      rmSync(dirA, { recursive: true, force: true });
      rmSync(dirB, { recursive: true, force: true });
    }
  });
});
