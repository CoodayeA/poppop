import { describe, expect, it } from 'vitest';
import {
  computeMemoryCapacity,
  computeMemoryWorth,
  evaluateMemoryAdmission,
  isEphemeralWorldFact,
  selectSleepPromotions,
  type CompetitiveMemoryRecord,
} from '../src/shared/competitive-memory';
import { openMemoryDb } from '../src/server/db';
import { admitCompetitiveMemories, consolidateSleepMemories, getMemoryStats, listMemories, markMemoriesRecalled } from '../src/server/repos/mind';

function makeMem(overrides: Partial<CompetitiveMemoryRecord> & { id: number; text: string }): CompetitiveMemoryRecord {
  return {
    ts: '2026-12-10T12:00:00.000Z',
    importance: 0.6,
    tier: 'short',
    category: 'moment',
    lastRecalledAt: '2026-12-10T12:00:00.000Z',
    recallDays: ['2026-12-10'],
    reinforcements: 0,
    ...overrides,
  };
}

describe('PopPop competitive living memory', () => {
  const nowMs = Date.parse('2026-12-15T12:00:00.000Z');

  it('scales capacity with lived breadth and contracts short-term when tired', () => {
    const fresh = computeMemoryCapacity({ knownPeople: 0, knownPlaces: 4, creationsCount: 0, energyPct: 80 });
    const seasoned = computeMemoryCapacity({ knownPeople: 18, knownPlaces: 12, creationsCount: 16, energyPct: 85 });
    const tired = computeMemoryCapacity({ knownPeople: 18, knownPlaces: 12, creationsCount: 16, energyPct: 10 });

    expect(seasoned.longCap).toBeGreaterThan(fresh.longCap);
    expect(seasoned.shortCap).toBeGreaterThan(fresh.shortCap);
    expect(tired.shortCap).toBeLessThan(seasoned.shortCap);
    expect(tired.shortCap).toBeGreaterThanOrEqual(12);
  });

  it('rejects ephemeral live-world state facts', () => {
    expect(isEphemeralWorldFact('It is currently raining outside')).toBe(true);
    const res = evaluateMemoryAdmission({
      text: 'It is currently raining outside',
      rawImportance: 0.8,
      existingInTier: [],
      capacity: 24,
      nowMs,
    });
    expect(res.action).toBe('reject_ephemeral');
  });

  it('reinforces an existing memory instead of duplicating similar experiences', () => {
    const existing = [makeMem({ id: 7, text: 'Painted a lantern beside the mossy garden bed at dusk' })];
    const res = evaluateMemoryAdmission({
      text: 'Painted a lantern beside the mossy garden bed again',
      rawImportance: 0.65,
      existingInTier: existing,
      capacity: 24,
      nowMs,
    });
    expect(res.action).toBe('reinforce');
    expect(res.reinforceId).toBe(7);
  });

  it('enforces word diversity cap (max 5 per tier) so one obsession cannot take over', () => {
    const lanternMems = Array.from({ length: 5 }, (_, i) =>
      makeMem({
        id: i + 1,
        text: `Lantern experiment number ${i + 1} with different craft material ${['clay', 'brass', 'reed', 'glass', 'cedar'][i]}`,
        importance: 0.4 + i * 0.08,
        lastRecalledAt: '2026-12-15T10:00:00.000Z',
      }),
    );

    // Stronger lantern memory evicts the weakest lantern memory (id 1), not a non-lantern memory
    const strong = evaluateMemoryAdmission({
      text: 'Promised Pip to forge a starlight lantern shrine together on the hill',
      rawImportance: 0.9,
      existingInTier: lanternMems,
      capacity: 24,
      nowMs,
    });
    expect(strong.action).toBe('evict_and_admit');
    expect(strong.evictId).toBe(1);

    // Weak lantern memory loses to the existing 5
    const weak = evaluateMemoryAdmission({
      text: 'Read a tiny pamphlet mentioning a distant lantern somewhere',
      rawImportance: 0.2,
      source: 'wonder',
      existingInTier: lanternMems,
      capacity: 24,
      nowMs,
    });
    expect(weak.action).toBe('reject_weak');
  });

  it('routes rare milestone moments straight to long-term Roots and consolidates max 2 per sleep', () => {
    const db = openMemoryDb();
    admitCompetitiveMemories(
      db,
      [
        { text: 'Raised my very first floating island above the clearing', importance: 0.96, source: 'milestone' },
        { text: 'Decided to move the tea bench closer to the pond and it turned out wonderfully', importance: 0.82, source: 'choice_outcome' },
        { text: 'Promised Pip we would build a brass chime before autumn', importance: 0.84, source: 'experience' },
        { text: 'Chose to paint with warm ochre today and learned that soft light feels calmer', importance: 0.8, source: 'choice_outcome' },
      ],
      '2026-12-15T12:00:00.000Z',
    );

    const before = listMemories(db);
    expect(before.some((m) => m.tier === 'long' && m.text.includes('floating island'))).toBe(true);
    const shortIds = before.filter((m) => m.tier === 'short').map((m) => m.id);
    expect(shortIds.length).toBe(3);

    // Recall on a second calendar day boosts worth
    markMemoriesRecalled(db, [shortIds[0]], '2026-12-16T10:00:00.000Z');
    const promoted = consolidateSleepMemories(db, '2026-12-16T12:00:00.000Z', 2);
    expect(promoted).toBeLessThanOrEqual(2);
    expect(promoted).toBeGreaterThanOrEqual(1);

    const stats = getMemoryStats(db);
    expect(stats.longCount).toBeGreaterThanOrEqual(2);
    expect(stats.shortCap).toBeGreaterThanOrEqual(12);
    expect(selectSleepPromotions([], nowMs, 2)).toHaveLength(0);
    expect(computeMemoryWorth(makeMem({ id: 1, text: 'test', lastRecalledAt: '2026-12-01T00:00:00.000Z' }), nowMs)).toBeLessThan(
      computeMemoryWorth(makeMem({ id: 2, text: 'test', lastRecalledAt: '2026-12-15T00:00:00.000Z' }), nowMs),
    );
  });
});
