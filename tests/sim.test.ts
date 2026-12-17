import { describe, expect, it, vi } from 'vitest';
import { resolvePlan, Simulation, toPublicAct } from '../src/server/sim';
import { PLACES } from '../src/shared/catalog';
import type { Project, ResolvedAct } from '../src/shared/types';

const baseProject: Project = {
  id: 1,
  title: 'A place to sit',
  intention: 'something steady',
  kind: 'cairn',
  stages: ['gather', 'stack', 'finish'],
  currentStage: 0,
  status: 'active',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  completedAt: null,
};

describe('plan resolution', () => {
  it('inserts a walk before an act at another place and clamps timings', () => {
    const now = new Date('2026-12-14T12:00:00.000Z');
    const resolved = resolvePlan(
      [
        { type: 'go_to', place: 'pond' },
        { type: 'idle', at: 'pond', duration: 120 },
        { type: 'sleep', duration: 3600 },
      ],
      { now, currentPlace: 'hollow', maxPlanSeconds: 1200, maxSleepSeconds: 28800, projects: [] },
    );
    expect(resolved.acts[0].type).toBe('walk');
    expect(resolved.acts[0].place).toBe('pond');
    expect(resolved.acts[0].path?.[0]).toEqual(PLACES.hollow.nav);
    expect(resolved.acts[1].type).toBe('idle');
    expect(resolved.acts[1].startMs).toBe(resolved.acts[0].endMs);
    expect(resolved.acts[2].type).toBe('sleep');
    expect(resolved.endMs).toBe(resolved.acts[2].endMs);
    expect(resolved.acts[2].endMs - resolved.acts[2].startMs).toBe(3600 * 1000);
  });

  it('uses a build project location and drops unknown builds', () => {
    const now = new Date('2026-12-14T12:00:00.000Z');
    const resolved = resolvePlan(
      [
        { type: 'build', project_id: 1, duration: 60 },
        { type: 'build', project_id: 999, duration: 60 },
      ],
      { now, currentPlace: 'hollow', maxPlanSeconds: 1200, maxSleepSeconds: 28800, projects: [baseProject] },
    );
    const types = resolved.acts.map((act) => act.type);
    expect(types).toContain('build');
    expect(resolved.acts.filter((act) => act.type === 'build')).toHaveLength(1);
    expect(resolved.acts.some((act) => act.type === 'walk' && act.place === 'old_tree')).toBe(true);
  });

  it('survives an unknown current place, act place and project kind', () => {
    const now = new Date('2026-12-14T12:00:00.000Z');
    const strangeProject = { ...baseProject, kind: 'airship' } as unknown as Project;
    const resolve = () =>
      resolvePlan(
        [
          { type: 'go_to', place: 'moon' },
          { type: 'idle', at: 'attic', duration: 30 },
          { type: 'forage', at: 'cellar', duration: 30 },
          { type: 'wander_to', x: 3, z: 3 },
          { type: 'build', project_id: 1, duration: 30 },
          { type: 'think', duration: 30 },
        ] as unknown as Parameters<typeof resolvePlan>[0],
        {
          now,
          currentPlace: 'old_place' as unknown as 'hollow',
          maxPlanSeconds: 1200,
          maxSleepSeconds: 28800,
          projects: [strangeProject],
        },
      );
    expect(resolve).not.toThrow();
    const resolved = resolve();
    expect(resolved.acts.length).toBeGreaterThan(0);
    for (const act of resolved.acts) {
      expect(act.label).toBeTruthy();
      if (act.place) expect(PLACES[act.place]).toBeDefined();
    }
    expect(resolved.acts.some((act) => act.type === 'build')).toBe(false);
  });

  it('clamps durations and caps awake time', () => {
    const now = new Date('2026-12-14T12:00:00.000Z');
    const resolved = resolvePlan(
      [
        { type: 'idle', duration: 5000 },
        { type: 'idle', duration: 5000 },
      ],
      { now, currentPlace: 'hollow', maxPlanSeconds: 600, maxSleepSeconds: 28800, projects: [] },
    );
    const total = resolved.endMs - resolved.startMs;
    expect(total).toBeLessThanOrEqual(600_000);
    expect(resolved.acts[0].endMs - resolved.acts[0].startMs).toBe(600_000);
  });

  it('sleep is always the last act', () => {
    const now = new Date('2026-12-14T12:00:00.000Z');
    const resolved = resolvePlan(
      [
        { type: 'sleep', duration: 600 },
        { type: 'idle', duration: 60 },
      ],
      { now, currentPlace: 'hollow', maxPlanSeconds: 1200, maxSleepSeconds: 28800, projects: [] },
    );
    expect(resolved.acts).toHaveLength(1);
    expect(resolved.acts[0].type).toBe('sleep');
  });

  it('falls back to a brief idle when there are no executable acts', () => {
    const now = new Date('2026-12-14T12:00:00.000Z');
    const resolved = resolvePlan([{ type: 'go_to', place: 'hollow' }], {
      now,
      currentPlace: 'hollow',
      maxPlanSeconds: 1200,
      maxSleepSeconds: 28800,
      projects: [],
    });
    expect(resolved.acts).toHaveLength(1);
    expect(resolved.acts[0].type).toBe('idle');
  });
});

describe('simulation', () => {
  it.each(['fish', 'forage', 'dance'] as const)('publishes a %s activity key only with a plan and index', (type) => {
    const act: ResolvedAct = { type, place: 'pond', startMs: 0, endMs: 1000 };
    expect(toPublicAct(act)).not.toHaveProperty('activityKey');
    expect(toPublicAct(act, 9)).not.toHaveProperty('activityKey');
    expect(toPublicAct(act, 9, 0)).toHaveProperty('activityKey', 'activity:9:0');
  });

  it('advances acts, emits thoughts, interpolates positions and finishes', () => {
    const now = new Date('2026-12-14T12:00:00.000Z');
    const resolved = resolvePlan(
      [
        { type: 'go_to', place: 'pond' },
        { type: 'idle', at: 'pond', duration: 60, thought: 'A small thought while sitting.' },
      ],
      { now, currentPlace: 'hollow', maxPlanSeconds: 1200, maxSleepSeconds: 28800, projects: [] },
    );
    const acts: (string | null)[] = [];
    const thoughts: string[] = [];
    const positions: { x: number; z: number }[] = [];
    const finished = vi.fn();
    const sim = new Simulation({
      onActChange: (act) => acts.push(act ? act.type : null),
      onThought: (thought) => thoughts.push(thought.body),
      onPosition: (position) => positions.push(position),
      onPlanFinished: finished,
    });
    sim.activatePlan(1, resolved.acts, now);
    expect(sim.isActive()).toBe(true);
    expect(sim.getCurrentAct()?.type).toBe('walk');
    const walk = resolved.acts[0];
    sim.tick(new Date(now.getTime() + (walk.endMs - walk.startMs) / 2));
    const mid = sim.getPosition();
    expect(mid.x).toBeGreaterThanOrEqual(Math.min(PLACES.hollow.nav.x, PLACES.pond.nav.x));
    expect(mid.x).toBeLessThanOrEqual(Math.max(PLACES.hollow.nav.x, PLACES.pond.nav.x) + 0.01);
    sim.tick(new Date(walk.endMs + 1));
    expect(sim.getCurrentAct()?.type).toBe('idle');
    expect(thoughts).toContain('A small thought while sitting.');
    sim.tick(new Date(resolved.endMs + 1));
    expect(sim.isActive()).toBe(false);
    expect(finished).toHaveBeenCalledTimes(1);
    expect(acts).toContain('walk');
    expect(acts[acts.length - 1]).toBeNull();
    expect(toPublicAct(walk).label).toContain('Still Pond');
    expect(positions.length).toBeGreaterThan(0);
  });

  it('resolves wander_to as a direct walk clamped to the land radius', () => {
    const now = new Date('2026-12-14T12:00:00.000Z');
    const resolved = resolvePlan(
      [
        { type: 'wander_to', x: 4, z: 3 },
        { type: 'idle', duration: 30 },
      ],
      { now, currentPlace: 'hollow', maxPlanSeconds: 1200, maxSleepSeconds: 28800, projects: [], landRadius: 14 },
    );
    const walk = resolved.acts[0];
    expect(walk.type).toBe('walk');
    expect(walk.path?.[walk.path.length - 1]).toEqual({ x: 4, z: 3 });
    expect(resolved.acts[1].type).toBe('idle');

    const far = resolvePlan([{ type: 'wander_to', x: 500, z: 500 }], {
      now,
      currentPlace: 'hollow',
      maxPlanSeconds: 1200,
      maxSleepSeconds: 28800,
      projects: [],
      landRadius: 14,
    });
    const end = far.acts[0].path![far.acts[0].path!.length - 1];
    expect(Math.hypot(end.x, end.z)).toBeLessThanOrEqual(14 * 0.92 + 0.01);
  });
});
