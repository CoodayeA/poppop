import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ClearingManager } from '../src/server/clearing-manager';
import * as repo from '../src/server/repo';
import { buildApp } from '../src/server/server';
import { testConfig } from './helpers';

async function waitForCreature(manager: ClearingManager, slug: string) {
  for (let i = 0; i < 40; i += 1) {
    const c = manager.getClearing(slug);
    if (c && repo.getCreature(c.db)) return repo.getCreature(c.db)!;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`Timed out waiting for creature in ${slug}`);
}

describe('Invite a friend, friends list with live status, and Waystone neighbor visits', () => {
  it('invites a friend, auto-links clearings upon hatch, exposes live presence, and sends PopPop to visit', async () => {
    const dataDir = mkdtempSync(path.join(tmpdir(), 'poppop-friends-'));
    const config = testConfig({
      dataDir,
      deploymentMode: 'multi',
      masterEncryptionKey: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    });
    const manager = new ClearingManager(config);
    manager.start();
    const app = await buildApp(manager);

    try {
      // 1. Alice registers and hatches moss-a
      const regA = await app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: { username: 'alice', email: 'alice@example.com', displayName: 'Alice', password: 'password123' },
      });
      expect(regA.statusCode).toBe(201);
      const cookieA = String(regA.headers['set-cookie']).split(';')[0];

      const hatchA = await app.inject({
        method: 'POST',
        url: '/api/clearings',
        headers: { cookie: cookieA },
        payload: { slug: 'moss-a', biome: 'autumn_grove', brainMode: 'mock', visibility: 'public' },
      });
      expect(hatchA.statusCode).toBe(201);
      const creatureA = await waitForCreature(manager, 'moss-a');

      // 2. Alice creates a single-use invite link
      const inviteRes = await app.inject({
        method: 'POST',
        url: '/api/invites',
        headers: { cookie: cookieA },
        payload: {
          clearingSlug: 'moss-a',
          message: 'Come hatch a PopPop next door!',
          maxUses: 1,
        },
      });
      expect(inviteRes.statusCode).toBe(201);
      const invite = inviteRes.json();
      expect(invite.code).toBeTruthy();
      expect(invite.inviteUrl).toContain(`/invite/${invite.code}`);
      expect(invite.maxUses).toBe(1);

      // Self-invite cannot be redeemed by Alice
      const selfRedeem = await app.inject({
        method: 'POST',
        url: `/api/invites/${invite.code}/accept`,
        headers: { cookie: cookieA },
      });
      expect(selfRedeem.statusCode).toBe(400);
      expect(selfRedeem.json().error.code).toBe('self_invite');

      // 3. Public preview shows Alice and moss-a
      const previewRes = await app.inject({
        method: 'GET',
        url: `/api/invites/${invite.code}`,
      });
      expect(previewRes.statusCode).toBe(200);
      const preview = previewRes.json();
      expect(preview.valid).toBe(true);
      expect(preview.inviterUsername).toBe('alice');
      expect(preview.message).toBe('Come hatch a PopPop next door!');
      expect(preview.clearing?.slug).toBe('moss-a');
      expect(preview.clearing?.biome).toBe('autumn_grove');
      expect(preview.clearing?.creatureName).toBe(creatureA.name);

      // 4. Bob registers, accepts the invite, and hatches moss-b with inviteCode
      const regB = await app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: { username: 'bob', email: 'bob@example.com', displayName: 'Bob', password: 'password123' },
      });
      expect(regB.statusCode).toBe(201);
      const cookieB = String(regB.headers['set-cookie']).split(';')[0];

      const acceptRes = await app.inject({
        method: 'POST',
        url: `/api/invites/${invite.code}/accept`,
        headers: { cookie: cookieB },
      });
      expect(acceptRes.statusCode).toBe(200);
      expect(acceptRes.json().friend.username).toBe('alice');

      const hatchB = await app.inject({
        method: 'POST',
        url: '/api/clearings',
        headers: { cookie: cookieB },
        payload: {
          slug: 'moss-b',
          biome: 'cherry_blossom',
          brainMode: 'mock',
          visibility: 'public',
          inviteCode: invite.code,
        },
      });
      expect(hatchB.statusCode).toBe(201);
      await waitForCreature(manager, 'moss-b');

      // Give async onGenesisComplete friend-linking a tick to settle
      await new Promise((r) => setTimeout(r, 80));

      // 5. Alice's Friends list shows Bob online with moss-b status
      const aliceFriendsRes = await app.inject({
        method: 'GET',
        url: '/api/friends',
        headers: { cookie: cookieA },
      });
      expect(aliceFriendsRes.statusCode).toBe(200);
      const aliceOverview = aliceFriendsRes.json();
      expect(aliceOverview.friends).toHaveLength(1);
      const bobFriend = aliceOverview.friends[0];
      expect(bobFriend.username).toBe('bob');
      expect(bobFriend.online).toBe(true);
      expect(bobFriend.clearings).toHaveLength(1);
      expect(bobFriend.clearings[0].slug).toBe('moss-b');
      expect(bobFriend.clearings[0].biome).toBe('cherry_blossom');
      expect(bobFriend.clearings[0].creatureName).toBeTruthy();

      // 6. Auto-neighbor introduction linked moss-a and moss-b in both directions
      const neighborsA = repo.listNeighbors(manager.getClearing('moss-a')!.db);
      const neighborsB = repo.listNeighbors(manager.getClearing('moss-b')!.db);
      expect(neighborsA.some((n) => n.slug === 'moss-b')).toBe(true);
      expect(neighborsB.some((n) => n.slug === 'moss-a')).toBe(true);

      // 7. Alice sends moss-a to visit Bob's neighborhood (moss-b)
      const visitRes = await app.inject({
        method: 'POST',
        url: '/api/clearings/moss-a/social/visit',
        headers: { cookie: cookieA },
        payload: {
          handle: bobFriend.clearings[0].handle,
          greeting: 'Stepping over from Autumn Grove to say hello!',
        },
      });
      expect(visitRes.statusCode).toBe(200);
      const visit = visitRes.json();
      expect(visit.status).toBe('ended');
      expect(visit.peerHandle).toBe('moss-b');
      expect(visit.turns.length).toBeGreaterThanOrEqual(2);
      expect(visit.turns[0].text).toContain('Stepping over from Autumn Grove');

      // 8. Charlie registers and tries the exhausted single-use invite
      const regC = await app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: { username: 'charlie', email: 'charlie@example.com', displayName: 'Charlie', password: 'password123' },
      });
      const charlieUser = regC.json().user;
      const cookieC = String(regC.headers['set-cookie']).split(';')[0];

      const exhaustedRes = await app.inject({
        method: 'POST',
        url: `/api/invites/${invite.code}/accept`,
        headers: { cookie: cookieC },
      });
      expect(exhaustedRes.statusCode).toBe(410);
      expect(exhaustedRes.json().error.code).toBe('invite_exhausted');

      // 9. Username friend request -> accept -> remove between Charlie and Alice
      const reqRes = await app.inject({
        method: 'POST',
        url: '/api/friends/request',
        headers: { cookie: cookieC },
        payload: { identifier: '@alice' },
      });
      expect(reqRes.statusCode).toBe(201);
      expect(reqRes.json().friendshipStatus).toBe('pending_outgoing');

      const aliceCheck = await app.inject({
        method: 'GET',
        url: '/api/friends',
        headers: { cookie: cookieA },
      });
      expect(aliceCheck.json().incomingRequests).toHaveLength(1);
      expect(aliceCheck.json().incomingRequests[0].username).toBe('charlie');

      const acceptFriend = await app.inject({
        method: 'POST',
        url: `/api/friends/${charlieUser.id}/respond`,
        headers: { cookie: cookieA },
        payload: { accept: true },
      });
      expect(acceptFriend.statusCode).toBe(200);
      expect(acceptFriend.json().status).toBe('accepted');

      const unfriend = await app.inject({
        method: 'DELETE',
        url: `/api/friends/${charlieUser.id}`,
        headers: { cookie: cookieA },
      });
      expect(unfriend.statusCode).toBe(200);

      const aliceAfter = await app.inject({
        method: 'GET',
        url: '/api/friends',
        headers: { cookie: cookieA },
      });
      expect(aliceAfter.json().friends.some((f: { username: string }) => f.username === 'charlie')).toBe(false);
    } finally {
      await app.close();
      manager.stop();
      rmSync(dataDir, { recursive: true, force: true });
    }
  });
});
