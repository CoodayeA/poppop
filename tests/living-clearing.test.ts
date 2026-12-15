import { describe, expect, it } from 'vitest';
import { openMemoryDb } from '../src/server/db';
import {
  launchPondLantern,
  listActivePondLanterns,
  listUnseenPondLanterns,
  markPondLanternsSeen,
} from '../src/server/pond-lanterns';
import { describeActiveFeelingsForWake, listActiveFeelings, recordFeeling } from '../src/server/emotions';
import { federationEnvelopeSchema, FEDERATION_PROTOCOL } from '../src/server/federation/protocol';
import { synthesizePrompt3D } from '../src/shared/prompt-3d';

describe('Living Sleeping Clearing (pond lanterns, coexisting emotions, federated sky signals)', () => {
  it('launches floating pond lanterns capped at 6 and marks them seen on morning wake', () => {
    const db = openMemoryDb();
    const t0 = Date.parse('2026-12-15T23:00:00Z');
    for (let i = 0; i < 8; i += 1) {
      launchPondLantern(db, { visitorName: `Guest${i}`, message: `Wish ${i}`, nowMs: t0 + i * 1000 });
    }
    const active = listActivePondLanterns(db, t0 + 60_000);
    expect(active.length).toBe(6);

    const unseen = listUnseenPondLanterns(db);
    expect(unseen.length).toBe(6);
    markPondLanternsSeen(db, unseen.map((l) => l.id), new Date(t0 + 3600_000).toISOString());
    expect(listUnseenPondLanterns(db).length).toBe(2);
    db.close();
  });

  it('allows contradictory feelings to coexist and decay naturally over time', () => {
    const db = openMemoryDb();
    const t0 = Date.parse('2026-12-15T12:00:00Z');
    recordFeeling(db, { feeling: 'proud', subject: 'Pip', cause: 'Pip set out on their first expedition', strength: 0.85, nowMs: t0 });
    recordFeeling(db, { feeling: 'lonely', subject: 'Pip', cause: 'the bench felt empty at dusk', strength: 0.75, nowMs: t0 });

    const both = listActiveFeelings(db, t0 + 1000);
    expect(both.length).toBe(2);
    expect(both.map((f) => f.feeling).sort()).toEqual(['lonely', 'proud']);
    expect(describeActiveFeelingsForWake(db, t0 + 1000)).toContain('proud toward Pip');

    // After 72 hours (4 half-lives), both have faded below 0.12 and prune cleanly
    expect(listActiveFeelings(db, t0 + 72 * 3600_000).length).toBe(0);
    db.close();
  });

  it('accepts signed cross-host sky_signal federation envelopes', () => {
    const parsed = federationEnvelopeSchema.safeParse({
      protocol: FEDERATION_PROTOCOL,
      id: 'sig-env-1234567890',
      type: 'sky_signal',
      fromHandle: 'alpha@host-a.example',
      toHandle: 'beta@host-b.example',
      sentAt: '2026-12-15T22:00:00Z',
      publicKeyPem: '-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAexamplekeydata1234567890\n-----END PUBLIC KEY-----',
      payload: { pairRef: 'star-abc', rhythm: 'three blue flashes' },
      signature: 'base64signatureplaceholdervalue123456',
    });
    expect(parsed.success).toBe(true);
  });

  it('synthesizes recognizable glowing multi-part 3D specs from visitor prompts', () => {
    const telescope = synthesizePrompt3D('a glowing brass telescope');
    expect(telescope.spec.shapes.length).toBeGreaterThanOrEqual(4);
    expect(telescope.spec.light).toBeDefined();
    expect(telescope.accent).toBe('#e8be56');

    const shroom = synthesizePrompt3D('a red mushroom house');
    expect(shroom.spec.shapes.length).toBeGreaterThanOrEqual(5);
    expect(shroom.accent).toBe('#d9534f');

    const custom = synthesizePrompt3D('a spinning purple prism sculpture');
    expect(custom.spec.shapes.length).toBeGreaterThanOrEqual(3);
    expect(custom.accent).toBe('#9b72cf');
  });
});
