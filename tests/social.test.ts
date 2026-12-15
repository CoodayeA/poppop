import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { VISIT_MAX_TURNS } from '../src/shared/catalog';
import { assembleWakeContext } from '../src/server/brain/context';
import { ClearingManager } from '../src/server/clearing-manager';
import * as repo from '../src/server/repo';
import { buildApp } from '../src/server/server';
import { testConfig } from './helpers';

async function setupTwoClearings() {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'poppop-social-'));
  const config = testConfig({
    dataDir,
    deploymentMode: 'multi',
    masterEncryptionKey: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  });
  const manager = new ClearingManager(config);
  manager.start();
  const app = await buildApp(manager);

  const regA = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { username: 'alice', email: 'alice@example.com', password: 'password123' },
  });
  const cookieA = String(regA.headers['set-cookie']).split(';')[0];

  const regB = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { username: 'bob', email: 'bob@example.com', password: 'password123' },
  });
  const cookieB = String(regB.headers['set-cookie']).split(';')[0];

  await app.inject({
    method: 'POST',
    url: '/api/clearings',
    headers: { cookie: cookieA },
    payload: { slug: 'moss', brainMode: 'mock', visibility: 'public' },
  });
  await app.inject({
    method: 'POST',
    url: '/api/clearings',
    headers: { cookie: cookieB },
    payload: { slug: 'pebble', brainMode: 'mock', visibility: 'public' },
  });

  // Give mock genesis a moment to commit in both clearings.
  for (let i = 0; i < 30; i += 1) {
    const a = repo.getCreature(manager.getClearing('moss')!.db);
    const b = repo.getCreature(manager.getClearing('pebble')!.db);
    if (a && b) break;
    await new Promise((r) => setTimeout(r, 20));
  }

  return { dataDir, manager, app, cookieA, cookieB };
}

describe('Phase 4 social PopPops (neighbors, postcards & Waystone visits)', () => {
  it('enforces owner auth on neighbor & social routes and introduces neighbors cleanly', async () => {
    const { dataDir, manager, app, cookieA, cookieB } = await setupTwoClearings();
    try {
      // Non-owner cannot introduce a neighbor into moss.
      const forbiddenIntro = await app.inject({
        method: 'POST',
        url: '/api/clearings/moss/neighbors/introduce',
        headers: { cookie: cookieB },
        payload: { handle: 'pebble' },
      });
      expect(forbiddenIntro.statusCode).toBe(403);

      // Owner Alice introduces pebble to moss.
      const introRes = await app.inject({
        method: 'POST',
        url: '/api/clearings/moss/neighbors/introduce',
        headers: { cookie: cookieA },
        payload: { handle: '@pebble' },
      });
      expect(introRes.statusCode).toBe(200);
      expect(introRes.json().handle).toBe('pebble');
      expect(introRes.json().relationship).toBe('acquaintance');

      // Send a postcard from moss -> pebble.
      const postRes = await app.inject({
        method: 'POST',
        url: '/api/clearings/moss/social/postcard',
        headers: { cookie: cookieA },
        payload: { handle: 'pebble', message: 'The pond mist tastes like moss today.' },
      });
      expect(postRes.statusCode).toBe(201);
      expect(postRes.json().direction).toBe('outbound');

      // Pebble receives it inbound with seenAt = null and frames it in wake context.
      const pebbleManaged = manager.getClearing('pebble')!;
      const pebbleCards = repo.listPostcards(pebbleManaged.db, 10);
      expect(pebbleCards).toHaveLength(1);
      expect(pebbleCards[0].direction).toBe('inbound');
      expect(pebbleCards[0].seenAt).toBeNull();

      const wakeCtx = assembleWakeContext({
        db: pebbleManaged.db,
        config: pebbleManaged.runtime.config,
        creature: repo.getCreature(pebbleManaged.db)!,
        state: { place: 'hollow', mood: 'curious', weather: 'clear', watchers: 0 },
      });
      expect(wakeCtx.unseenPostcardIds).toEqual([pebbleCards[0].id]);
      expect(wakeCtx.prompts.user).toContain('<untrusted_neighbor_content>');
      expect(wakeCtx.prompts.user).toContain('The pond mist tastes like moss today.');
    } finally {
      await app.close();
      manager.stop();
      rmSync(dataDir, { recursive: true, force: true });
    }
  });

  it('completes multi-turn Waystone visits, updates memories & promotes friendship after repeat visits', async () => {
    const { dataDir, manager, app, cookieA } = await setupTwoClearings();
    try {
      await app.inject({
        method: 'POST',
        url: '/api/clearings/moss/neighbors/introduce',
        headers: { cookie: cookieA },
        payload: { handle: 'pebble' },
      });

      const visit1 = await app.inject({
        method: 'POST',
        url: '/api/clearings/moss/social/visit',
        headers: { cookie: cookieA },
        payload: { handle: 'pebble', greeting: 'Hello across the moss arch!' },
      });
      expect(visit1.statusCode).toBe(200);
      const v1 = visit1.json();
      expect(v1.status).toBe('ended');
      expect(v1.turns.length).toBeGreaterThanOrEqual(4);
      expect(v1.turns.length).toBeLessThanOrEqual(VISIT_MAX_TURNS * 2);

      const mossNeighbor1 = repo.getNeighbor(manager.getClearing('moss')!.db, 'pebble')!;
      const pebbleNeighbor1 = repo.getNeighbor(manager.getClearing('pebble')!.db, 'moss')!;
      expect(mossNeighbor1.visitsCount).toBe(1);
      expect(pebbleNeighbor1.visitsCount).toBe(1);
      expect(mossNeighbor1.relationship).toBe('acquaintance');

      // Second visit promotes both sides to 'friend'.
      const visit2 = await app.inject({
        method: 'POST',
        url: '/api/clearings/moss/social/visit',
        headers: { cookie: cookieA },
        payload: { handle: 'pebble' },
      });
      expect(visit2.statusCode).toBe(200);

      const mossNeighbor2 = repo.getNeighbor(manager.getClearing('moss')!.db, 'pebble')!;
      expect(mossNeighbor2.visitsCount).toBe(2);
      expect(mossNeighbor2.relationship).toBe('friend');
      expect(repo.listMemories(manager.getClearing('moss')!.db).length).toBeGreaterThan(0);
      expect(repo.listMemories(manager.getClearing('pebble')!.db).length).toBeGreaterThan(0);
    } finally {
      await app.close();
      manager.stop();
      rmSync(dataDir, { recursive: true, force: true });
    }
  });

  it('rejects blocked neighbors and busy clearings', async () => {
    const { dataDir, manager, app, cookieA, cookieB } = await setupTwoClearings();
    try {
      await app.inject({
        method: 'POST',
        url: '/api/clearings/moss/neighbors/introduce',
        headers: { cookie: cookieA },
        payload: { handle: 'pebble' },
      });

      // Sit someone on pebble's bench -> pebble becomes unavailable for visits.
      const benchRes = await app.inject({
        method: 'POST',
        url: '/api/clearings/pebble/bench/start',
        payload: { name: 'Guest' },
      });
      expect(benchRes.statusCode).toBe(201);

      const busyVisit = await app.inject({
        method: 'POST',
        url: '/api/clearings/moss/social/visit',
        headers: { cookie: cookieA },
        payload: { handle: 'pebble' },
      });
      expect(busyVisit.statusCode).toBe(409);

      // End bench session and test blocking from pebble's caretaker.
      await app.inject({
        method: 'POST',
        url: `/api/clearings/pebble/bench/${benchRes.json().id}/end`,
        headers: { cookie: cookieB },
        payload: {},
      });
      await app.inject({
        method: 'POST',
        url: '/api/clearings/pebble/neighbors/introduce',
        headers: { cookie: cookieB },
        payload: { handle: 'moss' },
      });
      const blockRes = await app.inject({
        method: 'POST',
        url: '/api/clearings/pebble/neighbors/block',
        headers: { cookie: cookieB },
        payload: { handle: 'moss', blocked: true },
      });
      expect(blockRes.statusCode).toBe(200);
      expect(blockRes.json().blocked).toBe(true);

      const blockedPostcard = await app.inject({
        method: 'POST',
        url: '/api/clearings/moss/social/postcard',
        headers: { cookie: cookieA },
        payload: { handle: 'pebble', message: 'Still there?' },
      });
      expect(blockedPostcard.statusCode).toBe(403);
    } finally {
      await app.close();
      manager.stop();
      rmSync(dataDir, { recursive: true, force: true });
    }
  });
});

describe('Waystone visits under administrative pause', () => {
  it('rejects an incoming visit turn without persisting it while the host is paused', async () => {
    const { dataDir, manager, app } = await setupTwoClearings();
    try {
      const pebble = manager.getClearing('pebble')!;
      repo.createVisitRecord(pebble.db, {
        sessionId: 'paused-visit', direction: 'inbound', peerHandle: 'moss', peerName: 'Moss',
        peerAppearance: {} as never, peerStage: 'sprout' as never, turns: [],
      });
      pebble.runtime.setPaused(true);
      await expect(manager.social.handleIncomingVisitTurn('pebble', {
        sessionId: 'paused-visit',
        guestTurn: { speaker: 'guest', name: 'Moss', text: 'Hello?', mood: 'curious', ts: new Date().toISOString() },
        turnNumber: 2,
        maxTurns: VISIT_MAX_TURNS,
      })).rejects.toMatchObject({ status: 409 });
      expect(repo.getVisitBySessionId(pebble.db, 'paused-visit')?.turns).toEqual([]);
    } finally {
      await app.close();
      manager.stop();
      rmSync(dataDir, { recursive: true, force: true });
    }
  });
});
