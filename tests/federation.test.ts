import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ClearingManager } from '../src/server/clearing-manager';
import { generateEd25519Keypair } from '../src/server/crypto';
import { FEDERATION_PROTOCOL, signEnvelope } from '../src/server/federation/protocol';
import * as repo from '../src/server/repo';
import { buildApp } from '../src/server/server';
import { testConfig } from './helpers';

async function startNode(slug: string, extraPort: number) {
  const dataDir = mkdtempSync(path.join(tmpdir(), `poppop-fed-${slug}-`));
  const publicUrl = `http://127.0.0.1:${extraPort}`;
  const config = testConfig({
    dataDir,
    deploymentMode: 'multi',
    masterEncryptionKey: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    publicUrl,
    federationEnabled: true,
    federationRelayServerEnabled: false,
    federationAllowLocalhost: true,
  });
  const manager = new ClearingManager(config);
  manager.start();
  const app = await buildApp(manager);
  await app.listen({ host: '127.0.0.1', port: extraPort });

  const addr = app.server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : extraPort;
  const origin = `http://127.0.0.1:${actualPort}`;
  (manager.config as { publicUrl: string }).publicUrl = origin;

  const reg = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { username: `user_${slug}`, email: `${slug}@example.com`, password: 'password123' },
  });
  const cookie = String(reg.headers['set-cookie']).split(';')[0];

  await app.inject({
    method: 'POST',
    url: '/api/clearings',
    headers: { cookie },
    payload: { slug, brainMode: 'mock', visibility: 'public' },
  });

  for (let i = 0; i < 30; i += 1) {
    if (repo.getCreature(manager.getClearing(slug)!.db)) break;
    await new Promise((r) => setTimeout(r, 20));
  }

  return { dataDir, manager, app, origin, cookie, host: `127.0.0.1:${actualPort}` };
}

describe('Phase 5 Open Ed25519 federation', () => {
  it('verifies .well-known/actors, signed postcards, replay/signature rejection & cross-server Waystone visits', async () => {
    const nodeA = await startNode('alpha', 0);
    const nodeB = await startNode('beta', 0);
    try {
      // Discovery endpoints
      const wkRes = await fetch(`${nodeB.origin}/.well-known/poppop.json`);
      expect(wkRes.status).toBe(200);
      const wkJson = (await wkRes.json()) as { protocol: string; actors: { handle: string }[] };
      expect(wkJson.protocol).toBe(FEDERATION_PROTOCOL);
      expect(wkJson.actors.some((a) => a.handle === `beta@${nodeB.host}`)).toBe(true);

      const actorRes = await fetch(`${nodeB.origin}/api/federation/actors/beta`);
      expect(actorRes.status).toBe(200);

      // Node A introduces beta@host
      const intro = await nodeA.app.inject({
        method: 'POST',
        url: '/api/clearings/alpha/neighbors/introduce',
        headers: { cookie: nodeA.cookie },
        payload: { handle: `beta@${nodeB.host}` },
      });
      expect(intro.statusCode).toBe(200);
      expect(intro.json().publicKey).toBeTruthy();

      // Send a signed postcard from alpha -> beta over HTTP federation
      const pcRes = await nodeA.app.inject({
        method: 'POST',
        url: '/api/clearings/alpha/social/postcard',
        headers: { cookie: nodeA.cookie },
        payload: { handle: `beta@${nodeB.host}`, message: 'Waves from across the internet!' },
      });
      expect(pcRes.statusCode).toBe(201);
      const betaCards = repo.listPostcards(nodeB.manager.getClearing('beta')!.db, 10);
      expect(betaCards).toHaveLength(1);
      expect(betaCards[0].message).toBe('Waves from across the internet!');

      // Replay, invalid signature, and stale timestamp rejections on /api/federation/inbox
      const actorA = nodeA.manager.getLocalActorCard('alpha')!;
      const privA = nodeA.manager.getClearingPrivateKeyPem('alpha');
      const signed = signEnvelope(
        {
          protocol: FEDERATION_PROTOCOL,
          id: randomUUID(),
          type: 'postcard',
          fromHandle: actorA.handle,
          toHandle: `beta@${nodeB.host}`,
          sentAt: new Date().toISOString(),
          publicKeyPem: actorA.publicKeyPem!,
          payload: { fromActor: actorA, message: 'Signed envelope #1', sketch: null },
        },
        privA,
      );

      const firstInbox = await fetch(`${nodeB.origin}/api/federation/inbox`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(signed),
      });
      expect(firstInbox.status).toBe(200);

      // Replay same envelope ID -> 409
      const replayInbox = await fetch(`${nodeB.origin}/api/federation/inbox`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(signed),
      });
      expect(replayInbox.status).toBe(409);

      // Bad signature -> 401
      const tampered = { ...signed, id: randomUUID(), signature: Buffer.alloc(64, 7).toString('base64') };
      const badSigRes = await fetch(`${nodeB.origin}/api/federation/inbox`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(tampered),
      });
      expect(badSigRes.status).toBe(401);

      // Stale timestamp -> 401
      const stale = signEnvelope(
        {
          protocol: FEDERATION_PROTOCOL,
          id: randomUUID(),
          type: 'postcard',
          fromHandle: actorA.handle,
          toHandle: `beta@${nodeB.host}`,
          sentAt: new Date(Date.now() - 20 * 60_000).toISOString(),
          publicKeyPem: actorA.publicKeyPem!,
          payload: { fromActor: actorA, message: 'Old packet', sketch: null },
        },
        privA,
      );
      const staleRes = await fetch(`${nodeB.origin}/api/federation/inbox`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(stale),
      });
      expect(staleRes.status).toBe(401);

      // Live cross-server Waystone Visit from alpha -> beta
      const visitRes = await nodeA.app.inject({
        method: 'POST',
        url: '/api/clearings/alpha/social/visit',
        headers: { cookie: nodeA.cookie },
        payload: { handle: `beta@${nodeB.host}`, greeting: 'Crossing over HTTP!' },
      });
      expect(visitRes.statusCode).toBe(200);
      expect(visitRes.json().status).toBe('ended');
      expect(visitRes.json().turns.length).toBeGreaterThanOrEqual(4);
      expect(repo.getNeighbor(nodeB.manager.getClearing('beta')!.db, actorA.handle)?.visitsCount).toBe(1);
    } finally {
      await nodeA.app.close();
      await nodeB.app.close();
      nodeA.manager.stop();
      nodeB.manager.stop();
      rmSync(nodeA.dataDir, { recursive: true, force: true });
      rmSync(nodeB.dataDir, { recursive: true, force: true });
    }
  });

  it('rejects a first-contact envelope whose key does not match the claimed host actor', async () => {
    const nodeA = await startNode('alpha', 0);
    const nodeB = await startNode('beta', 0);
    try {
      const actorA = nodeA.manager.getLocalActorCard('alpha')!;
      const attacker = generateEd25519Keypair();
      const spoofed = signEnvelope(
        {
          protocol: FEDERATION_PROTOCOL,
          id: randomUUID(),
          type: 'postcard',
          fromHandle: actorA.handle,
          toHandle: `beta@${nodeB.host}`,
          sentAt: new Date().toISOString(),
          publicKeyPem: attacker.publicKeyPem,
          payload: {
            fromActor: { ...actorA, publicKeyPem: attacker.publicKeyPem },
            message: 'trust me, I am alpha',
            sketch: null,
          },
        },
        attacker.privateKeyPem,
      );

      const res = await fetch(`${nodeB.origin}/api/federation/inbox`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(spoofed),
      });
      expect([401, 403]).toContain(res.status);
      expect(repo.listPostcards(nodeB.manager.getClearing('beta')!.db, 10)).toHaveLength(0);
    } finally {
      await nodeA.app.close();
      await nodeB.app.close();
      nodeA.manager.stop();
      nodeB.manager.stop();
      rmSync(nodeA.dataDir, { recursive: true, force: true });
      rmSync(nodeB.dataDir, { recursive: true, force: true });
    }
  });

  it('rate-limits repeated federation postcards from one sender', async () => {
    const nodeA = await startNode('alpha', 0);
    const nodeB = await startNode('beta', 0);
    try {
      const actorA = nodeA.manager.getLocalActorCard('alpha')!;
      const privA = nodeA.manager.getClearingPrivateKeyPem('alpha');
      let lastStatus = 0;
      for (let i = 0; i < 34; i += 1) {
        const env = signEnvelope(
          {
            protocol: FEDERATION_PROTOCOL,
            id: randomUUID(),
            type: 'postcard',
            fromHandle: actorA.handle,
            toHandle: `beta@${nodeB.host}`,
            sentAt: new Date().toISOString(),
            publicKeyPem: actorA.publicKeyPem!,
            payload: { fromActor: actorA, message: `wave ${i}`, sketch: null },
          },
          privA,
        );
        const res = await fetch(`${nodeB.origin}/api/federation/inbox`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(env),
        });
        lastStatus = res.status;
        if (res.status === 429) break;
        expect(res.status).toBe(200);
      }
      expect(lastStatus).toBe(429);
    } finally {
      await nodeA.app.close();
      await nodeB.app.close();
      nodeA.manager.stop();
      nodeB.manager.stop();
      rmSync(nodeA.dataDir, { recursive: true, force: true });
      rmSync(nodeB.dataDir, { recursive: true, force: true });
    }
  });
});
