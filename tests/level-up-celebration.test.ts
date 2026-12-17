import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { openMemoryDb } from '../src/server/db';
import * as repo from '../src/server/repo';
import { FALLBACK_IDENTITY } from '../src/server/brain/fallback';
import { awardSkills, getLatestGrowthCelebration } from '../src/server/growth';
import { settleActivity } from '../src/server/activities';
import { LEVEL_CAP, levelProgress, xpForLevel } from '../src/shared/catalog';
import { celebrationCopy, nextCelebration, parseSeenCelebration, seenCelebrationKey } from '../src/client/lib/celebration';
import type { GrowthCelebration } from '../src/shared/types';

type PendingEvent = { kind: string; summary: string; data?: unknown };

function setup(xp = 0) {
  const db = openMemoryDb();
  const creature = repo.saveCreature(db, FALLBACK_IDENTITY);
  repo.saveCreatureSkills(db, { noticing: xp, expression: 0, making: 0, learning: 0, nature: 0 });
  return { db, creature };
}

const TS = '2026-12-17T12:00:00.000Z';

describe('awardSkills growth events', () => {
  it('records a level-only gain inside the same stage', () => {
    const { db, creature } = setup(xpForLevel(2));
    const events: PendingEvent[] = [];
    const result = awardSkills(db, creature, { noticing: xpForLevel(3) - xpForLevel(2) }, TS, events);
    expect(result.previousLevel).toBe(2);
    expect(result.level).toBe(3);
    expect(result.stage).toBe(result.previousStage);
    expect(repo.getCreatureSkills(db).noticing).toBe(xpForLevel(3));
    expect(events).toHaveLength(1);
    const data = events[0].data as Record<string, unknown>;
    expect(events[0].kind).toBe('growth');
    expect(data).toMatchObject({ fromLevel: 2, toLevel: 3, stageChanged: false, from: 'hatchling', to: 'hatchling' });
    expect(events[0].summary).toContain('Level 3');
  });

  it('records exactly one event when the stage changes', () => {
    const { db, creature } = setup(xpForLevel(3));
    const events: PendingEvent[] = [];
    const result = awardSkills(db, creature, { making: xpForLevel(4) - xpForLevel(3) }, TS, events);
    expect(result.stage).toBe('fledgling');
    expect(events).toHaveLength(1);
    expect(events[0].data).toMatchObject({ from: 'hatchling', to: 'fledgling', toLevel: 4, stageChanged: true });
    expect(events[0].summary).toMatch(/grew into a fledgling/);
  });

  it('records one event for a multi-level jump and clamps at the level cap', () => {
    const { db, creature } = setup(xpForLevel(2));
    const events: PendingEvent[] = [];
    const result = awardSkills(db, creature, { noticing: xpForLevel(LEVEL_CAP) * 3 }, TS, events);
    expect(result.previousLevel).toBe(2);
    expect(result.level).toBe(LEVEL_CAP);
    expect(events).toHaveLength(1);
    expect(events[0].data).toMatchObject({ fromLevel: 2, toLevel: LEVEL_CAP, stageChanged: true });
    // Further XP past the cap is not another level-up.
    awardSkills(db, creature, { noticing: 1000 }, TS, events);
    expect(events).toHaveLength(1);
    repo.addEvent(db, { ...events[0], ts: TS });
    expect(getLatestGrowthCelebration(db)?.level).toBe(LEVEL_CAP);
  });

  it('stays quiet when nothing is awarded or no level is crossed', () => {
    const { db, creature } = setup(xpForLevel(5));
    const events: PendingEvent[] = [];
    awardSkills(db, creature, {}, TS, events);
    awardSkills(db, creature, { noticing: 0 }, TS, events);
    awardSkills(db, creature, { noticing: 1 }, TS, events);
    expect(events).toHaveLength(0);
  });
});

describe('getLatestGrowthCelebration', () => {
  it('is null with no growth events', () => {
    const { db } = setup();
    repo.addEvent(db, { kind: 'wake', summary: 'woke' });
    expect(getLatestGrowthCelebration(db)).toBeNull();
  });

  it('normalizes the newest new-format event', () => {
    const { db, creature } = setup(xpForLevel(3));
    const events: PendingEvent[] = [];
    awardSkills(db, creature, { noticing: xpForLevel(4) - xpForLevel(3) }, TS, events);
    awardSkills(db, creature, { noticing: xpForLevel(5) - xpForLevel(4) }, TS, events);
    const ids = events.map((e) => repo.addEvent(db, { ...e, ts: TS }));
    const latest = getLatestGrowthCelebration(db);
    expect(latest).toMatchObject({
      id: ids[1],
      ts: TS,
      level: 5,
      fromLevel: 4,
      stage: 'fledgling',
      stageLabel: 'Fledgling',
      fromStageLabel: 'Fledgling',
      stageChanged: false,
      xp: xpForLevel(5),
    });
    expect(latest?.summary).toContain('Level 5');
  });

  it('falls back sensibly for a legacy stage event', () => {
    const { db } = setup();
    const xp = xpForLevel(11) + 3;
    const id = repo.addEvent(db, { kind: 'growth', summary: 'Pop grew into a young one.', data: { from: 'sprout', to: 'young', xp } });
    const latest = getLatestGrowthCelebration(db);
    expect(latest).toMatchObject({ id, level: levelProgress(xp).level, stage: 'young', stageChanged: true, fromStageLabel: 'Sprout' });
    expect(latest?.level).toBe(11);
    expect(latest?.fromLevel).toBeUndefined();
  });
});

describe('getLatestGrowthCelebration with damaged rows', () => {
  it.each(['{}', 'not json', 'null', '[1,2]', '"text"'])('falls back to current growth for data_json %s', (raw) => {
    const xp = xpForLevel(7) + 2;
    const { db } = setup(xp);
    const insert = db.prepare("INSERT INTO events (ts, kind, summary, data_json, source) VALUES (?, 'growth', 'grew', ?, 'system')");
    const id = Number(insert.run(TS, raw).lastInsertRowid);
    let latest: ReturnType<typeof getLatestGrowthCelebration> = null;
    expect(() => {
      latest = getLatestGrowthCelebration(db);
    }).not.toThrow();
    expect(latest).toMatchObject({ id, level: 7, summary: 'grew' });
    expect(typeof latest!.stageLabel).toBe('string');
    expect(latest!.fromLevel).toBeUndefined();
  });
});

describe('settleActivity growth', () => {
  const ctx = { seed: 12345, biome: 'meadow' as const, timezone: 'UTC' };
  const END = Date.parse(TS);

  it('reports grew and writes the growth event when an activity crosses a level', () => {
    const { db } = setup(xpForLevel(3) - 2);
    const result = settleActivity(db, ctx, { type: 'forage', startMs: END - 1000, endMs: END, place: 'garden' }, 1, 0);
    expect(result).toEqual({ findChanged: false, grew: true });
    expect(getLatestGrowthCelebration(db)).toMatchObject({ level: 3, fromLevel: 2 });
  });

  it('reports no growth when no level is crossed or the outcome was already settled', () => {
    const { db } = setup(xpForLevel(3) - 4);
    const act = { type: 'forage' as const, startMs: END - 1000, endMs: END, place: 'garden' as const };
    expect(settleActivity(db, ctx, act, 1, 0).grew).toBe(false);
    expect(settleActivity(db, ctx, act, 1, 0)).toEqual({ findChanged: false, grew: false });
    expect(getLatestGrowthCelebration(db)).toBeNull();
  });
});

describe('client celebration helpers', () => {
  const event = (over: Partial<GrowthCelebration> = {}): GrowthCelebration => ({
    id: 7,
    ts: TS,
    level: 12,
    stage: 'young',
    stageLabel: 'Young',
    stageChanged: false,
    summary: 'x',
    ...over,
  });

  it('baselines the first sighting, ignores old or missing events, celebrates new ones', () => {
    expect(nextCelebration(null, null)).toEqual({ kind: 'ignore' });
    expect(nextCelebration(3, undefined)).toEqual({ kind: 'ignore' });
    expect(nextCelebration(3, event({ id: Number.NaN }))).toEqual({ kind: 'ignore' });
    expect(nextCelebration(null, event())).toEqual({ kind: 'baseline' });
    expect(nextCelebration(7, event())).toEqual({ kind: 'ignore' });
    expect(nextCelebration(9, event())).toEqual({ kind: 'ignore' });
    expect(nextCelebration(6, event())).toEqual({ kind: 'celebrate', id: 7 });
  });

  it('celebrates the first-ever event after a zero baseline', () => {
    expect(nextCelebration(parseSeenCelebration('0'), event({ id: 1 }))).toEqual({ kind: 'celebrate', id: 1 });
    expect(nextCelebration(parseSeenCelebration(null), event({ id: 1 }))).toEqual({ kind: 'baseline' });
    expect(nextCelebration(parseSeenCelebration(null), null)).toEqual({ kind: 'ignore' });
    expect(nextCelebration(0, undefined)).toEqual({ kind: 'ignore' });
  });

  it('writes warm copy for stage-ups and level-ups', () => {
    const stage = celebrationCopy(event({ stageChanged: true }), 'Pip');
    expect(stage.title).toBe('Pip grew into a young');
    expect(stage.subtitle).toContain('Level 12');
    expect(stage.badge).toBe('Young');
    const level = celebrationCopy(event(), 'Pip');
    expect(level.title).toBe('Pip reached Level 12');
    expect(level.subtitle).toContain('Still a young');
    expect(level.badge).toBe('Young');
  });

  it('keys seen ids per clearing and parses stored values defensively', () => {
    expect(seenCelebrationKey('')).toBe('poppop.celebration.seen.v1:home');
    expect(seenCelebrationKey('moss')).toBe('poppop.celebration.seen.v1:moss');
    expect(parseSeenCelebration(null)).toBeNull();
    expect(parseSeenCelebration('nope')).toBeNull();
    expect(parseSeenCelebration('42')).toBe(42);
    expect(parseSeenCelebration('0')).toBe(0);
    expect(parseSeenCelebration('')).toBeNull();
    expect(parseSeenCelebration('-3')).toBeNull();
  });

  it('is wired into the app', () => {
    const app = readFileSync(new URL('../src/client/App.tsx', import.meta.url), 'utf8');
    expect(app).toContain("import { LevelUpCelebration } from './components/LevelUpCelebration'");
    expect(app).toContain('nextCelebration(');
    expect(app).toContain('<LevelUpCelebration');
    expect(app).toContain('className="levelup-live" role="status" aria-live="polite"');
    const card = readFileSync(new URL('../src/client/components/LevelUpCelebration.tsx', import.meta.url), 'utf8');
    expect(card).not.toContain('aria-live');
  });
});
