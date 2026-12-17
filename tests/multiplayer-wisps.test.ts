import { describe, expect, it } from 'vitest';
import { Hub, type HubClient } from '../src/server/hub';
import { buildApp } from '../src/server/server';
import { ANON_WISP_NAMES, WISP_COLORS, WISP_SPAWN, anonymousWispName, spawnWisp } from '../src/server/wisps';
import { makeRuntime } from './helpers';

function makeMockClient(): HubClient & { messages: string[] } {
  const messages: string[] = [];
  return {
    readyState: 1,
    messages,
    send(data: string) {
      messages.push(data);
    },
  };
}

describe('Phase 5 multiplayer visitor wisps hub', () => {
  it('tracks live visitor wisps, broadcasts updates, and cleans up on disconnect', () => {
    const hub = new Hub();
    const a = makeMockClient();
    const b = makeMockClient();
    hub.add(a);
    hub.add(b);

    hub.setWisp(a, { id: 'w1', name: 'Cody', color: '#ffe08a', x: 2, z: 3, yaw: 0.5 });
    hub.broadcast({ type: 'visitors', data: hub.getWisps() });

    expect(hub.getWisps()).toHaveLength(1);
    expect(b.messages.some((m) => m.includes('"type":"visitors"') && m.includes('Cody'))).toBe(true);

    // Disconnecting a removes its wisp and broadcasts the empty list to b
    hub.remove(a);
    expect(hub.getWisps()).toHaveLength(0);
    expect(b.messages[b.messages.length - 1]).toContain('"data":[]');
  });
});

describe('anonymous wisp names and spawn', () => {
  it('derives a stable, friendly name from the wisp id', () => {
    for (const id of ['abc12345', 'zz9', 'k3j4h5g6', '']) {
      const name = anonymousWispName(id);
      expect(anonymousWispName(id)).toBe(name);
      expect(ANON_WISP_NAMES).toContain(name);
      expect(name).toMatch(/^[A-Z][a-z]+ Wanderer$/);
    }
    const spread = new Set(Array.from({ length: 200 }, (_, i) => anonymousWispName(`id-${i}`)));
    expect(spread.size).toBeGreaterThan(6);
  });

  it('keeps signed-in display names and spawns near the clearing front', () => {
    const signedIn = spawnWisp({ id: 'w1', displayName: 'Cody' }, () => 0.5);
    expect(signedIn).toMatchObject({ id: 'w1', name: 'Cody', x: 0, z: 4, yaw: 0 });
    const anon = spawnWisp({ id: 'w2', displayName: '  ' }, () => 0.99);
    expect(anon.name).toBe(anonymousWispName('w2'));
    expect(Math.abs(anon.x - WISP_SPAWN.x)).toBeLessThanOrEqual(WISP_SPAWN.spread);
    expect(Math.abs(anon.z - WISP_SPAWN.z)).toBeLessThanOrEqual(WISP_SPAWN.spread);
    expect(WISP_COLORS).toContain(anon.color as (typeof WISP_COLORS)[number]);
  });
});

describe('visitor wisps over the live socket', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  type Msg = { type: string; data: any };

  async function open(url: string) {
    const ws = new WebSocket(url);
    const messages: Msg[] = [];
    ws.addEventListener('message', (event) => messages.push(JSON.parse(String(event.data))));
    await new Promise<void>((resolve, reject) => {
      ws.addEventListener('open', () => resolve());
      ws.addEventListener('error', () => reject(new Error('ws failed')));
    });
    return { ws, messages };
  }

  async function until(check: () => boolean, ms = 1500) {
    const start = Date.now();
    while (!check()) {
      if (Date.now() - start > ms) throw new Error('timed out');
      await new Promise((r) => setTimeout(r, 10));
    }
  }

  it('registers wisps on connect, keeps gaze sockets out, clamps moves, and broadcasts waves', async () => {
    const { runtime, db } = makeRuntime();
    const app = await buildApp(runtime);
    const sockets: WebSocket[] = [];
    try {
      const base = (await app.listen({ port: 0, host: '127.0.0.1' })).replace('http://', 'ws://');

      // Silent gaze sockets register nothing.
      const gaze = await open(`${base}/ws?gaze=1`);
      sockets.push(gaze.ws);
      await new Promise((r) => setTimeout(r, 30));
      expect(runtime.hub.getWisps()).toHaveLength(0);

      // A visitor is present from the first moment, with a friendly anonymous name.
      const a = await open(`${base}/ws`);
      sockets.push(a.ws);
      await until(() => a.messages.some((m) => m.type === 'visitors'));
      const self = a.messages.find((m) => m.type === 'wisp_self')!;
      expect(self).toBeDefined();
      expect(ANON_WISP_NAMES).toContain(self.data.name);
      expect(self.data.name).toBe(anonymousWispName(self.data.id));
      expect(a.messages.findIndex((m) => m.type === 'wisp_self')).toBeLessThan(a.messages.findIndex((m) => m.type === 'visitors'));
      const firstVisitors = a.messages.find((m) => m.type === 'visitors')!;
      expect(firstVisitors.data).toEqual([self.data]);
      expect(runtime.hub.getWisps()).toHaveLength(1);
      // The gaze socket hears about visitors but never appears among them.
      await until(() => gaze.messages.some((m) => m.type === 'visitors'));
      expect(gaze.messages.some((m) => m.type === 'wisp_self')).toBe(false);

      // A second visitor sees the first immediately and the first hears about the second.
      const b = await open(`${base}/ws`);
      sockets.push(b.ws);
      await until(() => b.messages.some((m) => m.type === 'visitors'));
      const bSelf = b.messages.find((m) => m.type === 'wisp_self')!;
      const bFirst = b.messages.find((m) => m.type === 'visitors')!;
      expect(bFirst.data.map((w: { id: string }) => w.id).sort()).toEqual([self.data.id, bSelf.data.id].sort());
      await until(() => a.messages.filter((m) => m.type === 'visitors').some((m) => m.data.length === 2));

      // Moves are clamped to the clearing; the name stays fixed for the socket's lifetime.
      await new Promise((r) => setTimeout(r, 130));
      a.ws.send(JSON.stringify({ type: 'wisp_move', x: 999, z: -999, yaw: 1 }));
      await until(() => runtime.hub.getWisps().some((w) => w.id === self.data.id && w.x === 24));
      const moved = runtime.hub.getWisps().find((w) => w.id === self.data.id)!;
      expect(moved).toMatchObject({ x: 24, z: -24, yaw: 1, name: self.data.name, color: self.data.color });

      // Waves reach everyone, tagged with the sender's wisp id.
      a.ws.send(JSON.stringify({ type: 'wisp_wave' }));
      await until(() => b.messages.some((m) => m.type === 'visitor_wave'));
      const wave = b.messages.find((m) => m.type === 'visitor_wave')!;
      expect(wave.data).toMatchObject({ id: self.data.id, name: self.data.name, x: 24, z: -24 });
      await until(() => a.messages.some((m) => m.type === 'visitor_wave'));

      // Gaze sockets can't move or wave.
      gaze.ws.send(JSON.stringify({ type: 'wisp_move', x: 1, z: 1 }));
      gaze.ws.send(JSON.stringify({ type: 'wisp_wave' }));
      await new Promise((r) => setTimeout(r, 40));
      expect(runtime.hub.getWisps()).toHaveLength(2);
      expect(b.messages.filter((m) => m.type === 'visitor_wave')).toHaveLength(1);

      // Leaving removes the wisp for everyone else.
      a.ws.close();
      await until(() => b.messages.filter((m) => m.type === 'visitors').at(-1)!.data.length === 1);
      expect(runtime.hub.getWisps().map((w) => w.id)).toEqual([bSelf.data.id]);
    } finally {
      for (const ws of sockets) ws.close();
      await new Promise((r) => setTimeout(r, 30));
      await app.close();
      runtime.stop();
      db.close();
    }
  });
});
