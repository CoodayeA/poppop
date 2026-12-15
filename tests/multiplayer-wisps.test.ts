import { describe, expect, it } from 'vitest';
import { Hub, type HubClient } from '../src/server/hub';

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
