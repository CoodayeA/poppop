import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/server/config';
import { ClearingManager } from '../src/server/clearing-manager';
import { createUser, openHubDb, updateClearingRecord } from '../src/server/hub-db';
import { hashPassword } from '../src/server/crypto';
import * as repo from '../src/server/repo';
import { addWonder, listWonderPages } from '../src/server/watershed';
import { listSkyContacts, testForeignClue } from '../src/server/other-skies';
import { listChronicle } from '../src/server/chronicle';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'poppop-m5-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('Milestone 5: Other skies (opt-in signals, first contact, clues abroad)', () => {
  it('GATE: two opted-in worlds exchange a discovery clue and establish Waystone contact without caretaker input while an isolated clearing stays private', async () => {
    const dataDir = makeTempDir();
    const config = loadConfig({
      DATA_DIR: dataDir,
      BRAIN_MODE: 'mock',
      DEPLOYMENT_MODE: 'multi',
      MASTER_ENCRYPTION_KEY: 'test-only-master-key-32-chars-minimum-0000',
      PUBLIC_URL: 'http://localhost:3455',
      EYES_ENABLED: 'false',
      FEDERATION_ENABLED: 'false',
    });
    const hubDb = openHubDb(dataDir);
    const manager = new ClearingManager(config, hubDb);

    try {
      const user = createUser(hubDb, {
        username: 'caretaker',
        email: 'c@example.com',
        displayName: 'Caretaker',
        passwordHash: await hashPassword('secretpass123'),
        role: 'admin',
      });

      await manager.hatchClearing(user, {
        slug: 'alpha',
        biome: 'meadow',
        worldTz: 'UTC',
        visibility: 'public',
        brainMode: 'mock',
      });
      await manager.hatchClearing(user, {
        slug: 'beta',
        biome: 'coastal_cove',
        worldTz: 'UTC',
        visibility: 'public',
        brainMode: 'mock',
      });
      await manager.hatchClearing(user, {
        slug: 'hermit',
        biome: 'alpine_glade',
        worldTz: 'UTC',
        visibility: 'public',
        brainMode: 'mock',
      });

      const alpha = manager.getClearing('alpha')!;
      const beta = manager.getClearing('beta')!;
      const hermit = manager.getClearing('hermit')!;

      // Default is OFF for every clearing: an ambient pass exchanges nothing!
      expect(alpha.record.ambientDiscoverable).toBe(false);
      expect(beta.record.ambientDiscoverable).toBe(false);
      expect(hermit.record.ambientDiscoverable).toBe(false);
      expect(manager.runAmbientSkyPass(Date.now()).eligible).toBe(0);
      expect(listSkyContacts(hermit.db).length).toBe(0);

      // Opt in ONLY alpha and beta; leave hermit isolated (ambientDiscoverable = false)
      await manager.updateClearingSettings('alpha', user, { ambientDiscoverable: true });
      await manager.updateClearingSettings('beta', user, { ambientDiscoverable: true });

      const t0 = Date.parse('2026-12-15T22:00:00Z');
      const pass1 = manager.runAmbientSkyPass(t0);
      expect(pass1.eligible).toBe(2);

      // Hermit stays completely private: no contacts, no signals accepted
      expect(listSkyContacts(hermit.db).length).toBe(0);
      expect(manager.sendAmbientSkySignal('alpha', 'hermit', 'three blue flashes', null, t0).ok).toBe(false);

      // Alpha and beta both notice an opaque star with NO leaked handle/slug yet
      const alphaContacts1 = listSkyContacts(alpha.db);
      expect(alphaContacts1.length).toBe(1);
      expect(alphaContacts1[0].stage).toBe('odd');
      expect(alphaContacts1[0].peerHandle).toBeNull();

      // Alpha writes a real Wonder Book hypothesis and attaches it as a clue in a sky signal to beta
      const wonderRes = addWonder(
        alpha.db,
        {
          question: 'Does the reed bank rise after evening rain?',
          guess: 'Runoff from the meadow collects in the reed bank',
          watch: 'patch:reed_bank',
          expect: 'rise',
          hours: 2,
        },
        t0,
      );
      expect(wonderRes.ok).toBe(true);
      const wonderId = listWonderPages(alpha.db, 1)[0].id;

      const sig1 = manager.sendAmbientSkySignal('alpha', 'beta', 'three blue flashes', wonderId, t0 + 60_000);
      expect(sig1.ok).toBe(true);

      // Deliver alpha's signal -> beta enters 'answered' and receives the clue (still no private memories!)
      const pass2 = manager.runAmbientSkyPass(t0 + 120_000);
      expect(pass2.delivered).toBe(1);
      const betaContact = listSkyContacts(beta.db)[0];
      expect(betaContact.stage).toBe('answered');
      expect(betaContact.receivedClues.length).toBe(1);
      expect(betaContact.receivedClues[0].question).toContain('reed bank');

      // Beta answers back -> mutual introduction occurs automatically WITHOUT any caretaker prompt!
      const sig2 = manager.sendAmbientSkySignal('beta', 'alpha', 'four silver flashes', null, t0 + 180_000);
      expect(sig2.ok).toBe(true);
      const pass3 = manager.runAmbientSkyPass(t0 + 240_000);
      expect(pass3.delivered).toBe(1);

      const alphaAfter = listSkyContacts(alpha.db)[0];
      expect(alphaAfter.stage).toBe('introduced');
      expect(alphaAfter.peerHandle).toBeTruthy();

      // Both worlds now appear in each other's Waystone neighbors automatically!
      expect(repo.listNeighbors(alpha.db, { includeBlocked: false }).some((n) => n.slug === 'beta')).toBe(true);
      expect(repo.listNeighbors(beta.db, { includeBlocked: false }).some((n) => n.slug === 'alpha')).toBe(true);

      // Beta tests alpha's foreign discovery clue locally in beta's OWN Wonder Book!
      const testRes = testForeignClue(beta.db, {
        pairRef: betaContact.pairRef,
        clueKey: betaContact.receivedClues[0].clueKey,
        nowMs: t0 + 300_000,
      });
      expect(testRes.ok).toBe(true);
      expect(listWonderPages(beta.db, 5).some((p) => p.question.includes('reed bank'))).toBe(true);
      expect(listSkyContacts(beta.db)[0].stage).toBe('shared_history');
      expect(listChronicle(beta.db, 10).some((c) => c.entryKey.startsWith('sky_clue_test:'))).toBe(true);

      // Privacy revocation: if beta opts out, pending signals are purged and new signals are silently refused
      await manager.updateClearingSettings('beta', user, { ambientDiscoverable: false });
      expect(manager.sendAmbientSkySignal('alpha', 'beta', 'hello again', null, t0 + 360_000).ok).toBe(false);
      // Hermit still completely untouched
      expect(listSkyContacts(hermit.db).length).toBe(0);
      expect(repo.listNeighbors(hermit.db, { includeBlocked: true }).length).toBe(0);

      // Double-check paused clearings don't enter the ambient sky pool
      await manager.updateClearingSettings('alpha', user, { paused: true });
      expect(manager.runAmbientSkyPass(t0 + 420_000).eligible).toBe(0);
    } finally {
      manager.stop();
    }
  });
});
