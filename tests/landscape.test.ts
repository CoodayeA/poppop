import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { openDb, openMemoryDb } from '../src/server/db';
import { landscapeContext, listLandscapeFinds, listLandscapeTraces, settleLandscape } from '../src/server/landscape';
import { resumePausedPlan } from '../src/server/continuity';
import type { ResolvedAct, ServerMessage } from '../src/shared/types';
import { FRONT_MS, weatherForSlot } from '../src/shared/world-clock';
import { settleActivity } from '../src/server/activities';
import { rawActSchema } from '../src/server/brain/schema';
import { resolvePlan, Simulation } from '../src/server/sim';
import * as repo from '../src/server/repo';
import { makeRuntime, validIdentity } from './helpers';

const ctx = { seed: 12345, biome: 'meadow' as const, timezone: 'UTC' };

function stormStart(context: typeof ctx, slot = 248000) {
  while (weatherForSlot(context, slot).condition !== 'storm' || weatherForSlot(context, slot - 1).condition === 'storm') slot++;
  return slot * FRONT_MS;
}

describe('landscape persistence', () => {
  it('persists the clearing seed through rename and disk restart', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'poppop-landscape-'));
    let db = openDb(dir);
    try {
      const original = landscapeContext(db, 'willow', 'meadow', 'UTC');
      db.close();
      db = openDb(dir);
      expect(landscapeContext(db, 'imported-willow', 'meadow', 'UTC').seed).toBe(original.seed);
    } finally { db.close(); rmSync(dir, { recursive: true, force: true }); }
  });

  it('settles storm traces once across restarts and repeated viewers', () => {
    let slot = 248000;
    while (slot < 249000 && weatherForSlot(ctx, slot).condition !== 'storm') slot++;
    expect(slot).toBeLessThan(249000);
    const dir = mkdtempSync(path.join(tmpdir(), 'poppop-storm-'));
    let db = openDb(dir);
    try {
      const now = slot * FRONT_MS + 1000;
      expect(settleLandscape(db, ctx, now)).toBe(true);
      const traces = listLandscapeTraces(db);
      expect(traces).toHaveLength(1);
      expect(repo.listRecentEvents(db, 100).filter(e => e.kind === 'landscape_trace')).toHaveLength(1);
      db.close();
      db = openDb(dir);
      expect(settleLandscape(db, ctx, now)).toBe(false);
      settleLandscape(db, ctx, now + 60_000);
      expect(listLandscapeTraces(db)).toEqual(traces);
      expect(repo.listRecentEvents(db, 100).filter(e => e.kind === 'landscape_trace')).toHaveLength(1);
    } finally { db.close(); rmSync(dir, { recursive: true, force: true }); }
  });

  it('bounds absent-world settlement to a day rather than replaying years', () => {
    const db = openMemoryDb();
    try {
      repo.setMeta(db, 'landscape_settled_slot', '1');
      settleLandscape(db, ctx, 248000 * FRONT_MS);
      expect(repo.getMeta(db, 'landscape_settled_slot')).toBe('248000');
      expect(listLandscapeTraces(db).length).toBeLessThanOrEqual(13);
    } finally { db.close(); }
  });

  it('never creates a trace dated before the exact 24-hour cutoff', () => {
    const db = openMemoryDb();
    const now = Date.parse('2026-08-11T20:00:01Z');
    try {
      repo.setMeta(db, 'landscape_settled_slot', '1');
      settleLandscape(db, ctx, now);
      expect(listLandscapeTraces(db).every(trace => Date.parse(trace.createdAt) >= now - 86_400_000)).toBe(true);
    } finally { db.close(); }
  });

  it('keeps weather visible but freezes consequences during an administrative pause', async () => {
    vi.useFakeTimers();
    const { db, runtime } = makeRuntime({}, undefined, { paused: true });
    try {
      const context = landscapeContext(db, 'home', 'meadow', 'UTC');
      let slot = 248000;
      while (slot < 249000 && (weatherForSlot(context, slot).condition !== 'storm' || weatherForSlot(context, slot - 1).condition === 'storm')) slot++;
      expect(slot).toBeLessThan(249000);
      vi.setSystemTime(new Date(slot * FRONT_MS - 30_000));
      repo.saveCreature(db, validIdentity());
      runtime.start();
      expect(runtime.getSnapshot().watchers).toBe(0);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(listLandscapeTraces(db)).toHaveLength(0);
      expect(runtime.getSnapshot().status).toBe('resting');
      expect(db.prepare('SELECT * FROM usage').all()).toHaveLength(0);
    } finally { runtime.stop(); db.close(); vi.useRealTimers(); }
  });

  it('settles a storm due at the pause instant without waiting for the weather timer', () => {
    vi.useFakeTimers();
    const storm = stormStart(ctx);
    vi.setSystemTime(storm - 2_000);
    const { db, runtime } = makeRuntime();
    try {
      repo.setMeta(db, 'landscape_seed', String(ctx.seed));
      repo.saveCreature(db, validIdentity());
      runtime.start();
      vi.setSystemTime(storm);
      runtime.setPaused(true);
      expect(listLandscapeTraces(db).map(trace => trace.createdAt)).toEqual([new Date(storm).toISOString()]);
      runtime.setPaused(false);
      expect(listLandscapeFinds(db)).toHaveLength(1);
    } finally { runtime.stop(); db.close(); vi.useRealTimers(); }
  });

  it.each([0, -1, 1])('excludes only storm events due inside a saved pause (start offset %s)', (offset) => {
    const db = openMemoryDb();
    try {
      const storm = stormStart(ctx);
      repo.setMeta(db, 'landscape_settled_slot', String(storm / FRONT_MS - 1));
      repo.setMeta(db, 'administrative_paused_at', String(storm + offset));
      resumePausedPlan(db, storm + 1_000);
      settleLandscape(db, ctx, storm + 1_000);
      expect(listLandscapeFinds(db)).toHaveLength(offset < 0 ? 0 : 1);
      settleLandscape(db, ctx, storm + 1_001);
      expect(listLandscapeFinds(db)).toHaveLength(offset < 0 ? 0 : 1);
    } finally { db.close(); }
  });

  it('settles a storm starting at the resume instant', () => {
    const db = openMemoryDb();
    try {
      const storm = stormStart(ctx);
      repo.setMeta(db, 'administrative_paused_at', String(storm - 1));
      resumePausedPlan(db, storm);
      expect(settleLandscape(db, ctx, storm)).toBe(true);
    } finally { db.close(); }
  });
});

describe('gentle activities', () => {
  it.each([false, true])('publishes one committed forage find without reentering a lazy tick (trace already present: %s)', async (present) => {
    vi.useFakeTimers();
    const storm = stormStart(ctx);
    vi.setSystemTime(storm - 2_000);
    const { db, runtime, hub } = makeRuntime({}, undefined, { lazyTick: true });
    const messages: ServerMessage[] = [];
    hub.add({ readyState: 1, send: (data) => messages.push(JSON.parse(data)) });
    const wake = vi.spyOn(runtime.brain, 'wake');
    try {
      repo.setMeta(db, 'landscape_seed', String(ctx.seed));
      const creature = repo.saveCreature(db, validIdentity());
      const resolved: ResolvedAct[] = [
        { type: 'forage', place: 'old_tree', startMs: storm - 2_000, endMs: storm + 1_000 },
        { type: 'idle', place: 'old_tree', startMs: storm + 1_000, endMs: storm + 30_000, thought: 'Time to rest.' },
      ];
      repo.createPlan(db, { trigger: 'test', model: 'mock', thinkingEffort: null, inputTokens: 0, outputTokens: 0,
        output: null, startedAt: new Date(resolved[0].startMs).toISOString(), endsAt: new Date(resolved[1].endMs).toISOString(), resolved });
      runtime.start();
      if (present) settleLandscape(db, ctx, storm);
      messages.length = 0;
      vi.setSystemTime(storm + 1_000);
      const snapshot = runtime.getSnapshot();
      expect(snapshot.landscapeFinds).toEqual([expect.objectContaining({ ownerId: creature.id, place: 'hollow' })]);
      await Promise.resolve();
      expect(messages.filter(message => message.type === 'snapshot')).toEqual([
        expect.objectContaining({ data: expect.objectContaining({ act: { ...snapshot.act }, landscapeFinds: snapshot.landscapeFinds }) }),
      ]);
      expect(messages.filter(message => message.type === 'act')).toHaveLength(1);
      expect(messages.filter(message => message.type === 'thought')).toHaveLength(1);
      expect(db.prepare('SELECT * FROM activity_outcomes').all()).toHaveLength(1);
      expect(wake).not.toHaveBeenCalled();
    } finally { runtime.stop(); db.close(); vi.useRealTimers(); }
  });
  it('does not replay expired activities inside a still-active long sleep', () => {
    const completed = vi.fn();
    const now = Date.parse('2026-08-11T20:00:01Z');
    const fish = { type: 'fish' as const, startMs: now - 86_500_000, endMs: now - 86_460_000, place: 'pond' as const, label: '' };
    const sleep = { type: 'sleep' as const, startMs: fish.endMs, endMs: now + 1000, place: 'pond' as const, label: '' };
    const sim = new Simulation({ onActChange: () => {}, onThought: () => {}, onPosition: () => {}, onPlanFinished: () => {}, onActComplete: completed });
    sim.activatePlan(1, [fish, sleep], new Date(now));
    expect(completed).not.toHaveBeenCalled();
  });
  it('validates all acts and routes fishing to the pond', () => {
    const acts = ['fish', 'forage', 'dance'].map(type => rawActSchema.parse({ type, duration: 20 }));
    const plan = resolvePlan(acts, { now: new Date(0), currentPlace: 'hollow', maxPlanSeconds: 1200, maxSleepSeconds: 1000, projects: [] });
    expect(plan.acts.filter(a => a.type !== 'walk').map(a => a.type)).toEqual(['fish', 'forage', 'dance']);
    expect(plan.acts.find(a => a.type === 'fish')?.place).toBe('pond');
    expect(plan.acts.find(a => a.type === 'forage')?.place).toBe('garden');
    expect(plan.acts.find(a => a.type === 'dance')?.place).toBe('garden');
  });

  it('awards only completed acts and never repeats outcomes or XP on resume', () => {
    const db = openMemoryDb();
    try {
      repo.saveCreature(db, validIdentity(), new Date(0).toISOString());
      const act = { type: 'fish' as const, startMs: 1000, endMs: 21000, place: 'pond' as const, label: 'fishing' };
      const hooks = {
        onActChange: () => {}, onThought: () => {}, onPosition: () => {}, onPlanFinished: () => {},
        onActComplete: (a: Parameters<typeof settleActivity>[2], planId: number, index: number) => settleActivity(db, ctx, a, planId, index),
      };
      const sim = new Simulation(hooks);
      sim.activatePlan(8, [act], new Date(1000));
      sim.tick(new Date(20000));
      expect(db.prepare('SELECT * FROM activity_outcomes').all()).toHaveLength(0);
      sim.tick(new Date(21000));
      const xp = repo.getCreatureSkills(db);
      expect(xp.nature).toBe(1);
      new Simulation(hooks).activatePlan(8, [act], new Date(25000));
      expect(db.prepare('SELECT * FROM activity_outcomes').all()).toHaveLength(1);
      expect(repo.getCreatureSkills(db)).toEqual(xp);
    } finally { db.close(); }
  });

  it('records both unsuccessful and successful fishing without inventing inventory', () => {
    const db = openMemoryDb();
    try {
      for (let i = 0; i < 16; i++) settleActivity(db, ctx, { type: 'fish', startMs: 0, endMs: 248000 * FRONT_MS, place: 'pond', label: '' }, i + 1, 0);
      const rows = db.prepare('SELECT summary FROM activity_outcomes').all() as { summary: string }[];
      expect(rows.some(r => r.summary.includes('Nothing took'))).toBe(true);
      expect(rows.some(r => r.summary.includes('little fish'))).toBe(true);
    } finally { db.close(); }
  });
});

describe('restart catch-up', () => {
  it.each(['finished', 'active'] as const)('never creates traces older than a day before restart (%s plan)', (kind) => {
    vi.useFakeTimers();
    const storm = stormStart(ctx);
    const restart = storm + 30 * 3_600_000;
    vi.setSystemTime(restart);
    const { db, runtime } = makeRuntime();
    try {
      repo.setMeta(db, 'landscape_seed', String(ctx.seed));
      repo.setMeta(db, 'landscape_settled_slot', '1');
      repo.saveCreature(db, validIdentity(), new Date(storm - 3 * 86_400_000).toISOString());
      const oldEnd = restart - 23 * 3_600_000;
      const resolved: ResolvedAct[] = [
        { type: 'idle', place: 'pond', startMs: oldEnd - 60_000, endMs: oldEnd },
        ...(kind === 'active' ? [{ type: 'sleep' as const, place: 'hollow' as const, startMs: oldEnd, endMs: restart + 3_600_000 }] : []),
      ];
      repo.createPlan(db, { trigger: 'test', model: 'mock', thinkingEffort: null, inputTokens: 0, outputTokens: 0, output: null,
        startedAt: new Date(resolved[0].startMs).toISOString(), endsAt: new Date(resolved[resolved.length - 1].endMs).toISOString(), resolved });
      runtime.start();
      expect(listLandscapeTraces(db).map(t => t.createdAt)).not.toContain(new Date(storm).toISOString());
      expect(listLandscapeTraces(db).every(t => Date.parse(t.createdAt) >= restart - 86_400_000)).toBe(true);
    } finally { runtime.stop(); db.close(); vi.useRealTimers(); }
  });
});
