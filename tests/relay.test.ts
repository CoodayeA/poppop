import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ClearingManager } from '../src/server/clearing-manager';
import * as repo from '../src/server/repo';
import { buildApp } from '../src/server/server';
import { testConfig } from './helpers';

describe('Phase 5 Outbound WSS NAT Relay', () => {
  it('registers NAT client over Ed25519 tunnel, lists in /api/meadow, and exchanges postcards & Waystone visits', async () => {
    const hubDir = mkdtempSync(path.join(tmpdir(), 'poppop-relay-hub-'));
    const natDir = mkdtempSync(path.join(tmpdir(), 'poppop-relay-nat-'));

    const hubConfig = testConfig({
      dataDir: hubDir,
      deploymentMode: 'multi',
      masterEncryptionKey: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      federationEnabled: true,
      federationRelayServerEnabled: true,
      federationAllowLocalhost: true,
    });
    const hubManager = new ClearingManager(hubConfig);
    hubManager.start();
    const hubApp = await buildApp(hubManager);
    await hubApp.listen({ host: '127.0.0.1', port: 0 });
    const hubAddr = hubApp.server.address();
    const hubPort = typeof hubAddr === 'object' && hubAddr ? hubAddr.port : 0;
    const hubOrigin = `http://127.0.0.1:${hubPort}`;
    (hubManager.config as { publicUrl: string }).publicUrl = hubOrigin;

    // Hatch a local clearing on the Hub
    const regHub = await hubApp.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { username: 'hubowner', email: 'hub@example.com', password: 'password123' },
    });
    const hubCookie = String(regHub.headers['set-cookie']).split(';')[0];
    await hubApp.inject({
      method: 'POST',
      url: '/api/clearings',
      headers: { cookie: hubCookie },
      payload: { slug: 'meadowhub', brainMode: 'mock', visibility: 'public' },
    });
    for (let i = 0; i < 30; i += 1) {
      if (repo.getCreature(hubManager.getClearing('meadowhub')!.db)) break;
      await new Promise((r) => setTimeout(r, 20));
    }

    // Start a self-hosted NAT'd PopPop instance (never calls app.listen for inbound traffic!)
    const natConfig = testConfig({
      dataDir: natDir,
      deploymentMode: 'multi',
      masterEncryptionKey: 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210',
      publicUrl: '',
      federationEnabled: true,
      federationRelayServerEnabled: false,
      federationRelayUrl: `ws://127.0.0.1:${hubPort}/api/federation/relay`,
      federationAllowLocalhost: true,
    });
    const natManager = new ClearingManager(natConfig);
    natManager.start();
    const natApp = await buildApp(natManager);

    try {
      // Wait for relay client WS connection & handshake
      await natManager.relayClient!.waitUntilRegistered(5000);

      // Hatch 'fern' on the NAT'd server
      const regNat = await natApp.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: { username: 'fernowner', email: 'fern@example.com', password: 'password123' },
      });
      const natCookie = String(regNat.headers['set-cookie']).split(';')[0];
      await natApp.inject({
        method: 'POST',
        url: '/api/clearings',
        headers: { cookie: natCookie },
        payload: { slug: 'fern', brainMode: 'mock', visibility: 'public' },
      });
      for (let i = 0; i < 30; i += 1) {
        if (repo.getCreature(natManager.getClearing('fern')!.db)) break;
        await new Promise((r) => setTimeout(r, 20));
      }

      const fernHandle = natManager.getClearingHandle('fern');
      expect(fernHandle).toMatch(/^fern@[a-f0-9]{6}\.relay$/);

      // Give relay registration packet a brief tick to reach hub
      for (let i = 0; i < 30; i += 1) {
        if (hubManager.relayServer!.hasOnlineHandle(fernHandle)) break;
        await new Promise((r) => setTimeout(r, 20));
      }
      expect(hubManager.relayServer!.hasOnlineHandle(fernHandle)).toBe(true);

      // Hub /api/meadow includes the relayed self-hosted creature!
      const meadowRes = await hubApp.inject({ method: 'GET', url: '/api/meadow' });
      const clearings = meadowRes.json().clearings as { handle?: string; viaRelay?: boolean; remote?: boolean }[];
      const relayedEntry = clearings.find((c) => c.handle === fernHandle);
      expect(relayedEntry).toBeTruthy();
      expect(relayedEntry?.viaRelay).toBe(true);
      expect(relayedEntry?.remote).toBe(true);

      // Hub's meadowhub sends a postcard to fern over the NAT relay
      const pcRes = await hubApp.inject({
        method: 'POST',
        url: '/api/clearings/meadowhub/social/postcard',
        headers: { cookie: hubCookie },
        payload: { handle: fernHandle, message: 'Hello behind your home router!' },
      });
      expect(pcRes.statusCode).toBe(201);
      const fernCards = repo.listPostcards(natManager.getClearing('fern')!.db, 10);
      expect(fernCards).toHaveLength(1);
      expect(fernCards[0].message).toBe('Hello behind your home router!');

      // Hub's meadowhub initiates a live Waystone Visit with NAT'd fern
      const visitRes = await hubApp.inject({
        method: 'POST',
        url: '/api/clearings/meadowhub/social/visit',
        headers: { cookie: hubCookie },
        payload: { handle: fernHandle, greeting: 'Stepping through the relay stone!' },
      });
      expect(visitRes.statusCode).toBe(200);
      expect(visitRes.json().status).toBe('ended');
      expect(visitRes.json().turns.length).toBeGreaterThanOrEqual(4);
      expect(repo.listMemories(natManager.getClearing('fern')!.db).length).toBeGreaterThan(0);
    } finally {
      await natApp.close();
      natManager.stop();
      await hubApp.close();
      hubManager.stop();
      rmSync(hubDir, { recursive: true, force: true });
      rmSync(natDir, { recursive: true, force: true });
    }
  });
});
