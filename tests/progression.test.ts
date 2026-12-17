import { describe, expect, it } from 'vitest';
import { openMemoryDb, type Db } from '../src/server/db';
import * as repo from '../src/server/repo';
import { FALLBACK_IDENTITY } from '../src/server/brain/fallback';
import { buildGrowthInfo, normalizeSkills, stageForXp } from '../src/server/growth';
import { computeEvolutionInfo } from '../src/server/evolution';
import { growthLine } from '../src/server/brain/prompts';
import { GROWTH_STAGES, LEVEL_CAP, levelForXp, levelProgress, xpForLevel } from '../src/shared/catalog';

const HOUR = 3_600_000;

describe('level curve', () => {
  it('starts at zero, climbs strictly, and stops at the cap', () => {
    expect(LEVEL_CAP).toBe(50);
    expect(xpForLevel(1)).toBe(0);
    expect(xpForLevel(0)).toBe(0);
    expect(xpForLevel(2)).toBe(14);
    for (let level = 2; level <= LEVEL_CAP; level += 1) {
      expect(xpForLevel(level)).toBeGreaterThan(xpForLevel(level - 1));
    }
    expect(xpForLevel(LEVEL_CAP + 10)).toBe(xpForLevel(LEVEL_CAP));
  });

  it('maps xp back to the highest reached level', () => {
    expect(levelForXp(0)).toBe(1);
    expect(levelForXp(13)).toBe(1);
    expect(levelForXp(14)).toBe(2);
    for (let level = 1; level <= LEVEL_CAP; level += 1) {
      expect(levelForXp(xpForLevel(level))).toBe(level);
      if (level > 1) expect(levelForXp(xpForLevel(level) - 1)).toBe(level - 1);
    }
    expect(levelForXp(10_000_000)).toBe(LEVEL_CAP);
  });

  it('reports progress inside a level, and a closed span at the cap', () => {
    const mid = levelProgress(xpForLevel(10) + 5);
    expect(mid).toEqual({
      level: 10,
      intoLevel: 5,
      span: xpForLevel(11) - xpForLevel(10),
      nextLevelXp: xpForLevel(11),
    });
    const capped = levelProgress(xpForLevel(LEVEL_CAP) + 100);
    expect(capped.level).toBe(LEVEL_CAP);
    expect(capped.nextLevelXp).toBeNull();
    expect(capped.span).toBe(1);
  });

  it('derives ten stages from their first levels', () => {
    expect(GROWTH_STAGES.map((s) => [s.id, s.minLevel])).toEqual([
      ['hatchling', 1],
      ['fledgling', 4],
      ['sprout', 7],
      ['young', 10],
      ['grown', 14],
      ['wanderer', 19],
      ['elder', 24],
      ['sage', 29],
      ['luminary', 35],
      ['worldheart', 42],
    ]);
    for (const stage of GROWTH_STAGES) expect(stage.minXp).toBe(xpForLevel(stage.minLevel));
  });

  it('puts a two-day-old resident with 1398 xp mid-journey, not capped', () => {
    const level = levelForXp(1398);
    expect(level).toBeGreaterThanOrEqual(10);
    expect(level).toBeLessThan(19);
    const stage = stageForXp(1398);
    expect(['young', 'grown']).toContain(stage.stage);
    expect(GROWTH_STAGES.find((s) => s.id === stage.stage)!.minLevel).toBeLessThanOrEqual(level);
    expect(stage.nextLabel).not.toBeNull();
  });
});

describe('growth info', () => {
  const creature = { ...repo.saveCreature(openMemoryDb(), FALLBACK_IDENTITY), createdAt: new Date(0).toISOString() };
  const info = (xp: number) => buildGrowthInfo(creature, normalizeSkills({ noticing: xp }), new Date(48 * HOUR));

  it('carries level fields alongside the stage fields', () => {
    const g = info(1398);
    expect(g.level).toBe(levelForXp(1398));
    expect(g.levelCap).toBe(LEVEL_CAP);
    expect(g.nextLevelXp).toBe(xpForLevel(g.level + 1));
    expect(g.xpIntoLevel).toBe(1398 - xpForLevel(g.level));
    expect(g.xpForLevelSpan).toBe(xpForLevel(g.level + 1) - xpForLevel(g.level));
    expect(g.stage).toBe('young');
    expect(g.stageLabel).toBe('Young');
    expect(g.stageStartXp).toBe(xpForLevel(10));
    expect(g.nextStageXp).toBe(xpForLevel(14));
    expect(g.nextStageLabel).toBe('Grown');
    expect(g.nextStageLevel).toBe(14);
    expect(g.ageHours).toBe(48);
  });

  it('changes stage exactly at each boundary', () => {
    for (let i = 1; i < GROWTH_STAGES.length; i += 1) {
      const stage = GROWTH_STAGES[i];
      expect(info(stage.minXp - 1).stage).toBe(GROWTH_STAGES[i - 1].id);
      expect(info(stage.minXp).stage).toBe(stage.id);
      expect(info(stage.minXp).level).toBe(stage.minLevel);
    }
  });

  it('is fully grown at the cap', () => {
    const g = info(xpForLevel(LEVEL_CAP) + 50);
    expect(g.level).toBe(LEVEL_CAP);
    expect(g.nextLevelXp).toBeNull();
    expect(g.xpForLevelSpan).toBe(1);
    expect(g.stage).toBe('worldheart');
    expect(g.nextStageLabel).toBeNull();
    expect(g.nextStageLevel).toBeNull();
  });

  it('gives the resident a growth line with its level and next milestone', () => {
    const g = info(1398);
    expect(growthLine(g)).toBe(
      `You are Level 10 (Young); ${xpForLevel(11) - 1398} xp to Level 11; Grown at Level 14.`,
    );
    expect(growthLine(info(xpForLevel(LEVEL_CAP)))).toBe(
      'You are Level 50 (Worldheart); the highest level, 50; fully grown.',
    );
  });
});

describe('evolution pacing', () => {
  function world(opts: { xp: number; ageHours: number; creations?: number; features?: number; library?: number; expeditions?: number }) {
    const db = openMemoryDb();
    const now = new Date('2026-12-17T12:00:00Z');
    repo.saveCreature(db, FALLBACK_IDENTITY, new Date(now.getTime() - opts.ageHours * HOUR).toISOString());
    repo.saveCreatureSkills(db, { noticing: opts.xp });
    for (let i = 0; i < (opts.creations ?? 0); i += 1) {
      repo.createCreationRecord(db, {
        kind: 'object',
        title: `piece ${i}`,
        description: '',
        accent: '#ffffff',
        anchor: { place: 'hollow', offsetX: i, offsetZ: 0 },
        data: JSON.stringify({ shapes: [] }),
      });
    }
    for (let i = 0; i < (opts.features ?? 0); i += 1) {
      repo.createWorldFeature(db, { kind: 'island', name: `Isle ${i}`, description: '', x: i * 20, y: 0, z: 0, spec: {} });
    }
    for (let i = 0; i < (opts.library ?? 0); i += 1) {
      repo.addLibraryEntry(db, { kind: 'search', title: `Page ${i}`, summary: 'notes' });
    }
    for (let i = 0; i < (opts.expeditions ?? 0); i += 1) {
      repo.createExpedition(db, { realm: 'horizon', destination: `Ridge ${i}`, vessel: 'glider', discovery: 'stones' });
    }
    return { db, epoch: () => computeEvolutionInfo(db, now).epoch };
  }

  const check = (opts: Parameters<typeof world>[0]) => {
    const w = world(opts);
    try {
      return w.epoch();
    } finally {
      w.db.close();
    }
  };

  const full = { xp: 2600, ageHours: 72, creations: 12, features: 4, library: 4 };

  it('unlocks each epoch once its full requirements are met', () => {
    expect(check({ xp: 39, ageHours: 0 })).toBe(0);
    expect(check({ xp: 40, ageHours: 0 })).toBe(1);
    expect(check({ xp: 260, ageHours: 8, creations: 2 })).toBe(2);
    expect(check({ xp: 900, ageHours: 24, creations: 6 })).toBe(3);
    expect(check(full)).toBe(4);
    expect(check({ ...full, library: 0, expeditions: 3 })).toBe(4);
  });

  it('holds each epoch back until time and proof catch up with xp', () => {
    expect(check({ xp: 260, ageHours: 7.5, creations: 2 })).toBe(1);
    expect(check({ xp: 259, ageHours: 8, creations: 2 })).toBe(1);
    expect(check({ xp: 260, ageHours: 8, creations: 1 })).toBe(1);
    expect(check({ xp: 900, ageHours: 23, creations: 6 })).toBe(2);
    expect(check({ xp: 900, ageHours: 24, creations: 5 })).toBe(2);
    // Mottle-like: lots of xp in two days still is not enough to awaken.
    expect(check({ xp: 1398, ageHours: 48, creations: 12, features: 4, library: 4 })).toBe(3);
    expect(check({ ...full, ageHours: 71 })).toBe(3);
    expect(check({ ...full, features: 3 })).toBe(3);
    expect(check({ ...full, creations: 11 })).toBe(3);
    expect(check({ ...full, library: 3, expeditions: 2 })).toBe(3);
  });

  it('keeps an epoch that was already stored', () => {
    const w = world({ xp: 1398, ageHours: 48 });
    try {
      repo.setMeta(w.db as Db, 'evolution_epoch', '3');
      expect(w.epoch()).toBe(3);
    } finally {
      w.db.close();
    }
  });
});
