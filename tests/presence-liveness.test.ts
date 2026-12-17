import { describe, expect, it } from 'vitest';
import { Hub, PONG_GRACE_MS, type HubClient } from '../src/server/hub';
import { collectHubsToSweep, sweepOnce, type SweepSource, type SweepTarget } from '../src/server/liveness';

const INTERVAL_MS = 30_000;

function makeClock() {
  let t = 1_000_000;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

function makePingClient() {
  const client = {
    readyState: 1,
    messages: [] as string[],
    pings: 0,
    terminated: 0,
    send(data: string) {
      client.messages.push(data);
    },
    ping() {
      client.pings += 1; // no automatic pong
    },
    terminate() {
      client.terminated += 1;
      client.readyState = 3;
    },
  };
  return client satisfies HubClient;
}

describe('Hub.sweepLiveness', () => {
  it('keeps clients that pong and drops one that misses its heartbeat', () => {
    const clock = makeClock();
    const hub = new Hub({ now: clock.now });
    const client = makePingClient();
    const other = makePingClient();
    hub.add(client);
    hub.add(other);
    hub.setWisp(client, { id: 'w1', name: 'Fern', color: '#ffe08a', x: 0, z: 0, yaw: 0 });

    expect(hub.sweepLiveness()).toBe(false);
    expect(client.pings).toBe(1);
    expect(hub.count()).toBe(2);

    hub.markAlive(client);
    hub.markAlive(other);
    clock.advance(INTERVAL_MS);
    expect(hub.sweepLiveness()).toBe(false);
    expect(client.pings).toBe(2);
    expect(client.terminated).toBe(0);
    expect(hub.count()).toBe(2);

    // `other` pongs again; `client` misses the heartbeat.
    hub.markAlive(other);
    clock.advance(INTERVAL_MS);
    expect(hub.sweepLiveness()).toBe(true);
    expect(client.terminated).toBe(1);
    expect(hub.count()).toBe(1);
    expect(hub.getWisps()).toHaveLength(0);
    // Removal goes through hub.remove, which re-broadcasts the visitor list to remaining clients.
    expect(other.messages.some((m) => m.includes('"type":"visitors"'))).toBe(true);
    expect(other.terminated).toBe(0);
  });

  it('regression: sweeping the same hub twice in one tick does not kill live clients', () => {
    const clock = makeClock();
    const hub = new Hub({ now: clock.now });
    const a = makePingClient();
    const b = makePingClient();
    hub.add(a);
    hub.add(b);

    expect(hub.sweepLiveness()).toBe(false);
    expect(hub.sweepLiveness()).toBe(false); // same tick, pongs not back yet
    expect(a.terminated + b.terminated).toBe(0);
    expect(hub.count()).toBe(2);
    expect(a.pings).toBe(1); // not re-pinged while a pong is in flight

    clock.advance(PONG_GRACE_MS - 1);
    expect(hub.sweepLiveness()).toBe(false);
    expect(hub.count()).toBe(2);

    hub.markAlive(a);
    hub.markAlive(b);
    clock.advance(INTERVAL_MS);
    expect(hub.sweepLiveness()).toBe(false);
    expect(hub.sweepLiveness()).toBe(false);
    expect(hub.count()).toBe(2);
  });

  it('still removes closed sockets immediately', () => {
    const hub = new Hub();
    const a = makePingClient();
    hub.add(a);
    a.readyState = 3;
    expect(hub.sweepLiveness()).toBe(true);
    expect(hub.count()).toBe(0);
  });
});

describe('collectHubsToSweep / sweepOnce', () => {
  function makeTarget(hub = new Hub()) {
    const target = { hub, presenceBroadcasts: 0, broadcastPresence: () => (target.presenceBroadcasts += 1) };
    return target satisfies SweepTarget;
  }

  it('returns each local hub once even when the flagship is also publicly listed', () => {
    const flagship = makeTarget();
    const other = makeTarget();
    const clearings: Record<string, { runtime: SweepTarget }> = {
      home: { runtime: flagship },
      grove: { runtime: other },
    };
    const source: SweepSource = {
      listPublicClearings: () => [{ slug: 'home' }, { slug: 'grove' }, { slug: 'far-away', remote: true }],
      getClearing: (slug) => clearings[slug] ?? null,
      getFlagshipOrNull: () => clearings.home,
    };

    const targets = collectHubsToSweep(source);
    expect(targets).toHaveLength(2);
    expect(targets.filter((t) => t === flagship)).toHaveLength(1);
    expect(targets).toContain(other);
  });

  it('includes an unlisted flagship', () => {
    const flagship = makeTarget();
    const targets = collectHubsToSweep({
      listPublicClearings: () => [],
      getClearing: () => null,
      getFlagshipOrNull: () => ({ runtime: flagship }),
    });
    expect(targets).toEqual([flagship]);
  });

  it('one tick keeps live flagship clients and only broadcasts presence when someone drops', () => {
    const clock = makeClock();
    const flagship = makeTarget(new Hub({ now: clock.now }));
    const client = makePingClient();
    flagship.hub.add(client);
    const source: SweepSource = {
      listPublicClearings: () => [{ slug: 'home' }],
      getClearing: () => ({ runtime: flagship }),
      getFlagshipOrNull: () => ({ runtime: flagship }),
    };

    sweepOnce(collectHubsToSweep(source));
    expect(client.pings).toBe(1);
    expect(client.terminated).toBe(0);
    expect(flagship.presenceBroadcasts).toBe(0);

    clock.advance(INTERVAL_MS); // missed pong
    sweepOnce(collectHubsToSweep(source));
    expect(client.terminated).toBe(1);
    expect(flagship.presenceBroadcasts).toBe(1);
  });
});
