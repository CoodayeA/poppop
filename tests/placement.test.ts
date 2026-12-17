import { describe, expect, it, vi } from 'vitest';
import * as repo from '../src/server/repo';
import {
  creationFootprintRadius,
  creationWorldPosition,
  findFreePlacement,
  KEEPOUT_FOOTPRINT_FACTOR,
  LANDMARK_KEEPOUT,
  landmarkKeepouts,
  PLACEMENT_GAP,
  relayoutCrowdedPlacements,
  resolveFreeWorldPlacement,
  type Footprint,
} from '../src/server/placement';
import { PLACE_IDS, PLACES, type PlaceId } from '../src/shared/catalog';
import { buildCreationPrompts } from '../src/server/atelier';
import type { AtelierBuildInput } from '../src/server/brain/types';
import { VISUAL_MAX_SPAN, visualSpanScale } from '../src/client/scene/utils';
import type { CreationAnchor, ObjectCreationSpec } from '../src/shared/types';
import { makeRuntime, testConfig, validIdentity } from './helpers';
import { openMemoryDb } from '../src/server/db';
import { AtelierRunner } from '../src/server/runners/atelier-runner';
import type { BudgetGuard } from '../src/server/budget';
import type { Brain } from '../src/server/brain/types';
import type { AtelierRequest } from '../src/shared/types';

function spec(shapes: Array<{ position: [number, number, number]; scale: [number, number, number] }>): ObjectCreationSpec {
  return { shapes: shapes.map((s) => ({ type: 'box', color: '#ffffff', ...s })) };
}

/** A piece whose footprint radius is exactly `r` (single centred shape, 0.55 * scale = r). */
function specOfRadius(r: number): ObjectCreationSpec {
  return spec([{ position: [0, 0, 0], scale: [r / 0.55, 1, r / 0.55] }]);
}

function clearOf(occupied: Footprint[], p: { x: number; z: number }, r: number): boolean {
  return occupied.every((o) => Math.hypot(o.x - p.x, o.z - p.z) >= r + o.r + PLACEMENT_GAP - 1e-9);
}

/** World-space distance from a landmark prop, and whether a piece of radius r clears its keep-out. */
function landmarkDistance(place: PlaceId, p: { x: number; z: number }): number {
  const f = PLACES[place].feature;
  return Math.hypot(p.x - f.x, p.z - f.z);
}

function clearOfLandmarks(p: { x: number; z: number }, r: number): boolean {
  return PLACE_IDS.every((id) => landmarkDistance(id, p) >= (LANDMARK_KEEPOUT[id] ?? 1.5) + KEEPOUT_FOOTPRINT_FACTOR * r - 1e-9);
}

/** Inserts a piece; defaults to a resident (atelier) creation. */
function insert(
  db: Parameters<typeof repo.createCreationRecord>[0],
  anchor: CreationAnchor,
  data: ObjectCreationSpec,
  by: { createdBy?: string; source?: string } = {},
) {
  return repo.createCreationRecord(db, {
    kind: 'object',
    title: 'piece',
    description: '',
    accent: '#ffffff',
    anchor,
    data: JSON.stringify(data),
    ...by,
  });
}

const HUMAN = { createdBy: 'user:1', source: 'visitor' };

describe('creationFootprintRadius', () => {
  it('measures horizontal extent from shape positions and scales', () => {
    const s = spec([
      { position: [0, 0, 0], scale: [2, 5, 2] },
      { position: [3, 4, 4], scale: [1, 1, 2] }, // hypot(3,4)=5 + 0.55*2 = 6.1
    ]);
    expect(creationFootprintRadius({ kind: 'object', spec: s })).toBeCloseTo(6.1);
    // JSON-string data works the same way.
    expect(creationFootprintRadius({ kind: 'object', data: JSON.stringify(s) })).toBeCloseTo(6.1);
  });

  it('clamps to [1, 7]', () => {
    expect(creationFootprintRadius({ kind: 'object', spec: spec([{ position: [0, 0, 0], scale: [0.2, 0.2, 0.2] }]) })).toBe(1);
    expect(creationFootprintRadius({ kind: 'object', spec: spec([{ position: [20, 0, 0], scale: [4, 4, 4] }]) })).toBe(7);
  });

  it('uses fixed radii for web/mesh and defaults for bad or empty specs', () => {
    expect(creationFootprintRadius({ kind: 'web', data: '<html></html>' })).toBe(1.9);
    expect(creationFootprintRadius({ kind: 'mesh', data: 'AAAA' })).toBe(1.6);
    expect(creationFootprintRadius({ kind: 'object', data: 'not json' })).toBe(1.6);
    expect(creationFootprintRadius({ kind: 'object', spec: { shapes: [] } })).toBe(1.6);
    expect(creationFootprintRadius({ kind: 'object', spec: null })).toBe(1.6);
    expect(creationFootprintRadius({})).toBe(1.6);
    // Missing/garbage shape fields are guarded (scale defaults to 1 -> 0.55 -> clamped to 1).
    expect(creationFootprintRadius({ kind: 'object', spec: { shapes: [{ position: 'x', scale: [NaN] }] } })).toBe(1);
  });
});

describe('findFreePlacement', () => {
  it('keeps a desired spot that already has room (rounded)', () => {
    const occupied: Footprint[] = [{ x: 0, z: 0, r: 1 }];
    expect(findFreePlacement(occupied, { x: 4.123, z: 0.004 }, 1.5)).toEqual({ x: 4.12, z: 0 });
    expect(findFreePlacement([], { x: 1, z: 2 }, 3)).toEqual({ x: 1, z: 2 });
  });

  it('nudges an overlapping spot to one satisfying clearance, deterministically', () => {
    const occupied: Footprint[] = [
      { x: 1.2, z: -1.4, r: 2.6 },
      { x: 3.5, z: -0.5, r: 1.7 },
    ];
    const a = findFreePlacement(occupied, { x: 2, z: -1 }, 1.6);
    expect(clearOf(occupied, a, 1.6)).toBe(true);
    expect(Math.abs(a.x)).toBeLessThanOrEqual(18);
    expect(Math.abs(a.z)).toBeLessThanOrEqual(18);
    expect(findFreePlacement(occupied, { x: 2, z: -1 }, 1.6)).toEqual(a);
  });

  it('prefers spots on land and within the owning frame when an origin is given', () => {
    const origin = { x: 0, z: 9.3 };
    const occupied: Footprint[] = [{ x: 0, z: 9.3, r: 3 }];
    const spot = findFreePlacement(occupied, { x: 0, z: 9.3 }, 2, 16, { origin, landRadius: 14 });
    expect(clearOf(occupied, spot, 2)).toBe(true);
    expect(Math.hypot(spot.x, spot.z)).toBeLessThanOrEqual(14);
    expect(Math.abs(spot.x - origin.x)).toBeLessThanOrEqual(18);
    expect(Math.abs(spot.z - origin.z)).toBeLessThanOrEqual(18);
    // Results sit on the origin's 2-decimal offset grid.
    expect(Math.round((spot.z - origin.z) * 100) / 100).toBeCloseTo(spot.z - origin.z, 9);
  });

  it('keeps candidates out of landmark keep-outs', () => {
    const keepouts = landmarkKeepouts();
    for (const place of ['pond', 'old_tree', 'hollow'] as const) {
      const origin = PLACES[place].feature;
      const spot = findFreePlacement([], origin, 2, 16, { origin, landRadius: 14, keepouts });
      expect(clearOfLandmarks(spot, 2)).toBe(true);
      // An average piece settles just outside the prop rather than inside it.
      expect(landmarkDistance(place, spot)).toBeGreaterThanOrEqual(2.5);
      expect(landmarkDistance(place, spot)).toBeLessThanOrEqual(5.2);
    }
  });

  it('returns the roomiest candidate when nothing is clear', () => {
    const occupied: Footprint[] = [{ x: 0, z: 0, r: 7 }];
    const spot = findFreePlacement(occupied, { x: 0, z: 0 }, 7, 2);
    // Rings up to 1.8 cannot escape a 14.4 requirement; best effort moves to the outermost ring.
    expect(Math.hypot(spot.x, spot.z)).toBeCloseTo(1.8, 1);
    expect(findFreePlacement(occupied, { x: 0, z: 0 }, 7, 2)).toEqual(spot);
  });
});

describe('resolvePlacementFields via createCreation', () => {
  it('places a new creation clear of crowded neighbours at its landmark', () => {
    const { runtime, db } = makeRuntime();
    try {
      insert(db, { place: 'garden', offsetX: 1.2, offsetZ: -1.4 }, specOfRadius(2.6));
      insert(db, { place: 'garden', offsetX: 3.5, offsetZ: -0.5 }, specOfRadius(1.7));
      const s = specOfRadius(1.5);
      const { creation } = runtime.createCreation(
        { prompt: 'a lantern', place: 'garden', offsetX: 2, offsetZ: -1, spec: s },
        { actorKey: 'user:1', actorName: 'Mira' },
      );
      const occupied: Footprint[] = [
        { x: 1.2, z: -1.4, r: 2.6 },
        { x: 3.5, z: -0.5, r: 1.7 },
      ];
      expect(clearOf(occupied, { x: creation.anchor.offsetX, z: creation.anchor.offsetZ }, 1.5)).toBe(true);
      expect(creation.anchor.freeCoords).toBeFalsy();
    } finally {
      runtime.stop();
    }
  });

  it('places clear of creations anchored at a neighbouring landmark', () => {
    const { runtime, db } = makeRuntime();
    try {
      const bench = insert(db, { place: 'bench', offsetX: 2.3, offsetZ: 6.1 }, specOfRadius(2));
      const { creation } = runtime.createCreation(
        { prompt: 'a lantern', place: 'garden', offsetX: -1.5, offsetZ: -4.8, spec: specOfRadius(1.5) },
        { actorKey: 'user:1', actorName: 'Mira' },
      );
      const there = creationWorldPosition(repo.getCreationRecord(db, bench.id)!.anchor);
      const here = creationWorldPosition(creation.anchor);
      expect(creation.anchor.place).toBe('garden');
      expect(Math.hypot(here.x - there.x, here.z - there.z)).toBeGreaterThanOrEqual(2 + 1.5 + PLACEMENT_GAP - 1e-9);
      expect(clearOfLandmarks(here, 1.5)).toBe(true);
    } finally {
      runtime.stop();
    }
  });

  it('treats free-coordinate creations as obstacles for anchored ones', () => {
    const { runtime, db } = makeRuntime();
    try {
      insert(db, { place: 'garden', offsetX: -1.5, offsetZ: 4.5, freeCoords: true }, specOfRadius(2));
      const { creation, x, z } = runtime.createCreation(
        { prompt: 'a lantern', place: 'garden', offsetX: -1.5, offsetZ: -4.8, spec: specOfRadius(1.5) },
        { actorKey: 'user:1', actorName: 'Mira' },
      );
      expect(creationWorldPosition(creation.anchor)).toEqual({ x, z });
      expect(Math.hypot(x + 1.5, z - 4.5)).toBeGreaterThanOrEqual(2 + 1.5 + PLACEMENT_GAP - 1e-9);
    } finally {
      runtime.stop();
    }
  });

  it('keeps new pieces off the pond and the Old Tree', () => {
    const { runtime } = makeRuntime();
    try {
      for (const place of ['pond', 'old_tree'] as const) {
        const { creation } = runtime.createCreation(
          { prompt: 'a lantern', place, offsetX: 0, offsetZ: 0, spec: specOfRadius(2) },
          { actorKey: 'user:1', actorName: 'Mira' },
        );
        const p = creationWorldPosition(creation.anchor);
        expect(clearOfLandmarks(p, 2)).toBe(true);
        expect(landmarkDistance(place, p)).toBeLessThanOrEqual(6);
      }
    } finally {
      runtime.stop();
    }
  });

  it('never moves world-coordinate requests', () => {
    const { runtime, db } = makeRuntime();
    try {
      insert(db, { place: 'garden', offsetX: 2, offsetZ: 3, freeCoords: true }, specOfRadius(3));
      const { creation } = runtime.createCreation(
        { prompt: 'a lantern', worldX: 2, worldZ: 3, spec: specOfRadius(3) },
        { actorKey: 'user:1', actorName: 'Mira' },
      );
      expect(creation.anchor).toMatchObject({ offsetX: 2, offsetZ: 3, freeCoords: true });
    } finally {
      runtime.stop();
    }
  });
});

describe('relayoutCrowdedPlacements', () => {
  it('moves only overlapping anchored creations, skips free ones, and is idempotent', () => {
    const { runtime, db } = makeRuntime();
    try {
      const keeper = insert(db, { place: 'garden', offsetX: -4, offsetZ: -3 }, specOfRadius(2.6));
      const crowded = insert(db, { place: 'garden', offsetX: -2, offsetZ: -2.5 }, specOfRadius(1.7));
      const roomy = insert(db, { place: 'garden', offsetX: -12, offsetZ: 6 }, specOfRadius(1));
      const free = insert(db, { place: 'garden', offsetX: -12, offsetZ: -12, freeCoords: true }, specOfRadius(3), HUMAN);
      const elsewhere = insert(db, { place: 'pond', offsetX: 0, offsetZ: 5 }, specOfRadius(2));

      const first = relayoutCrowdedPlacements(db);
      expect(first).toEqual({ moved: 1, ids: [crowded.id] });

      const after = (id: number) => repo.getCreationRecord(db, id)!.anchor;
      expect(after(keeper.id)).toMatchObject({ offsetX: -4, offsetZ: -3 });
      expect(after(roomy.id)).toMatchObject({ offsetX: -12, offsetZ: 6 });
      expect(after(free.id)).toMatchObject({ offsetX: -12, offsetZ: -12, freeCoords: true });
      expect(after(elsewhere.id)).toMatchObject({ offsetX: 0, offsetZ: 5 });
      const moved = after(crowded.id);
      expect(clearOf([{ x: -4, z: -3, r: 2.6 }], { x: moved.offsetX, z: moved.offsetZ }, 1.7)).toBe(true);
      // A silent tidy, not a content revision.
      expect(repo.getCreationRecord(db, crowded.id)!.version).toBe(crowded.version);

      expect(relayoutCrowdedPlacements(db)).toEqual({ moved: 0, ids: [] });
    } finally {
      runtime.stop();
    }
  });

  it('spreads overlaps across landmarks and clears landmark intrusions, never moving free pieces', () => {
    const { runtime, db } = makeRuntime();
    try {
      // bench (-3.8,-1.6) + (2.3, 6.1) and garden (0, 9.3) + (-1.5, -4.8) are the same world spot.
      const benchPiece = insert(db, { place: 'bench', offsetX: 2.3, offsetZ: 6.1 }, specOfRadius(2));
      const gardenPiece = insert(db, { place: 'garden', offsetX: -1.5, offsetZ: -4.8 }, specOfRadius(1.5));
      const inPond = insert(db, { place: 'pond', offsetX: 0.5, offsetZ: 0.5 }, specOfRadius(2));
      const underTree = insert(db, { place: 'old_tree', offsetX: 0, offsetZ: 0 }, specOfRadius(1.2));
      const freeInPond = insert(db, { place: 'pond', offsetX: 6.4, offsetZ: -6, freeCoords: true }, specOfRadius(1), HUMAN);

      const first = relayoutCrowdedPlacements(db);
      expect(first.ids).toEqual([gardenPiece.id, inPond.id, underTree.id]);

      const records = repo.listCreationRecords(db, { limit: 200 });
      const footprints = records.map((r) => ({
        id: r.id,
        free: !!r.anchor.freeCoords,
        r: creationFootprintRadius({ kind: r.kind, data: r.data }),
        ...creationWorldPosition(r.anchor),
      }));
      expect(repo.getCreationRecord(db, benchPiece.id)!.anchor).toMatchObject({ offsetX: 2.3, offsetZ: 6.1 });
      expect(repo.getCreationRecord(db, freeInPond.id)!.anchor).toMatchObject({ offsetX: 6.4, offsetZ: -6, freeCoords: true });
      for (const a of footprints) {
        for (const b of footprints) {
          if (a.id >= b.id) continue;
          expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(a.r + b.r + PLACEMENT_GAP - 1e-9);
        }
        if (!a.free) expect(clearOfLandmarks(a, a.r)).toBe(true);
      }
      // Anchors stay with their landmark.
      expect(repo.getCreationRecord(db, gardenPiece.id)!.anchor.place).toBe('garden');
      expect(relayoutCrowdedPlacements(db)).toEqual({ moved: 0, ids: [] });
    } finally {
      runtime.stop();
    }
  });

  it('runs once at startup and logs what it moved', () => {
    const { runtime, db } = makeRuntime();
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      insert(db, { place: 'bench', offsetX: 0, offsetZ: 3 }, specOfRadius(2));
      const second = insert(db, { place: 'bench', offsetX: 0.5, offsetZ: 3.5 }, specOfRadius(2));
      runtime.start();
      const anchor = repo.getCreationRecord(db, second.id)!.anchor;
      expect(clearOf([{ x: 0, z: 3, r: 2 }], { x: anchor.offsetX, z: anchor.offsetZ }, 2)).toBe(true);
      expect(log.mock.calls.some((args) => args.some((a) => String(a).includes('relayout: moved 1 crowded creations')))).toBe(true);
    } finally {
      runtime.stop();
      log.mockRestore();
    }
  });
});

describe('resolveFreeWorldPlacement', () => {
  const at = (x: number, z: number, r: number) => ({
    kind: 'object',
    spec: specOfRadius(r),
    anchor: { place: 'hollow' as const, offsetX: x, offsetZ: z, freeCoords: true },
  });

  it('keeps a clear world spot exactly (no rounding, no landmark snap)', () => {
    expect(resolveFreeWorldPlacement({ desired: { x: 30.123, z: -20.456 }, radius: 2, others: [at(20, -20, 2)] })).toEqual({
      x: 30.123,
      z: -20.456,
    });
  });

  it('nudges an overlapping world spot to the nearest clear one, within world bounds', () => {
    const others = [at(17, 11, 5.66), at(24, 16, 2)];
    const spot = resolveFreeWorldPlacement({ desired: { x: 20, z: 9 }, radius: 3.3, others });
    expect(clearOf(occupiedOf(others), spot, 3.3)).toBe(true);
    expect(clearOfLandmarks(spot, 3.3)).toBe(true);
    expect(Math.abs(spot.x)).toBeLessThanOrEqual(55);
    expect(Math.abs(spot.z)).toBeLessThanOrEqual(55);
    // Minimal move: no further than the overlap it had to escape plus a ring.
    expect(Math.hypot(spot.x - 20, spot.z - 9)).toBeLessThanOrEqual(5.66 + 3.3 + PLACEMENT_GAP + 0.6);
    expect(resolveFreeWorldPlacement({ desired: { x: 20, z: 9 }, radius: 3.3, others })).toEqual(spot);
  });

  it('stays inside ±MAX_WORLD_COORD at the edge of the world', () => {
    const spot = resolveFreeWorldPlacement({ desired: { x: 55, z: 55 }, radius: 2, others: [at(55, 55, 3)] });
    expect(spot.x).toBeLessThanOrEqual(55);
    expect(spot.z).toBeLessThanOrEqual(55);
    expect(clearOf([{ x: 55, z: 55, r: 3 }], spot, 2)).toBe(true);
  });
});

function occupiedOf(subjects: Array<{ spec: ObjectCreationSpec; anchor: CreationAnchor }>): Footprint[] {
  return subjects.map((s) => ({ ...creationWorldPosition(s.anchor), r: creationFootprintRadius({ kind: 'object', spec: s.spec }) }));
}

/** Minimal mock brain whose atelier build returns a fixed object spec. */
function specBrain(built: ObjectCreationSpec): Brain {
  return {
    mode: 'mock',
    model: 'placement-test',
    streamBuild: async (_input: unknown, onDelta: (delta: string) => void) => {
      const data = JSON.stringify(built);
      onDelta(data);
      return { data, usage: { inputTokens: 0, outputTokens: 0 } };
    },
  } as unknown as Brain;
}

async function runAtelier(db: ReturnType<typeof openMemoryDb>, built: ObjectCreationSpec, request: AtelierRequest) {
  const runner = new AtelierRunner({
    config: testConfig(),
    db,
    brain: specBrain(built),
    budget: { check: () => ({ allowed: true }), beginCall: () => true, endCall: () => undefined } as unknown as BudgetGuard,
    recordUsage: () => undefined,
    recordErrorUsage: () => undefined,
    broadcastSnapshot: () => undefined,
    broadcastAtelier: () => undefined,
    captureGaze: async () => undefined,
    log: () => undefined,
    warn: () => undefined,
  });
  try {
    runner.enqueue(request);
    for (let i = 0; i < 200; i += 1) {
      const status = runner.getLiveState()?.status;
      if (status === 'done' || status === 'error') break;
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
    expect(runner.getLiveState()?.message).not.toContain('could not');
    expect(runner.getLiveState()?.status).toBe('done');
    const id = runner.getLiveState()?.creationId;
    const all = repo.listCreationRecords(db, { limit: 200 });
    return all.find((r) => r.id === id) ?? all[all.length - 1];
  } finally {
    runner.stop();
  }
}

describe('atelier free-coordinate creations', () => {
  const create = (x: number, z: number): AtelierRequest => ({
    action: 'create',
    kind: 'object',
    title: 'Second-Shift Beacon',
    idea: 'A beacon for the night shift.',
    world_x: x,
    world_y: 0,
    world_z: z,
  });

  it("keeps PopPop's requested world spot exactly when it is clear", async () => {
    const db = openMemoryDb();
    try {
      repo.saveCreature(db, validIdentity());
      insert(db, { place: 'hollow', offsetX: 30, offsetZ: -30, freeCoords: true }, specOfRadius(3));
      const record = await runAtelier(db, specOfRadius(2), create(20.25, 9.5));
      expect(record.anchor).toMatchObject({ offsetX: 20.25, offsetZ: 9.5, freeCoords: true });
      expect(record.createdBy).toBe('pop');
    } finally {
      db.close();
    }
  });

  it('nudges an overlapping world spot to clear ground, keeping it free (no landmark snap)', async () => {
    const db = openMemoryDb();
    try {
      repo.saveCreature(db, validIdentity());
      insert(db, { place: 'hollow', offsetX: 17, offsetZ: 11, freeCoords: true }, specOfRadius(5.66));
      const record = await runAtelier(db, specOfRadius(3.3), create(20, 9));
      const p = creationWorldPosition(record.anchor);
      expect(record.anchor.freeCoords).toBe(true);
      expect(record.anchor.place).toBe('hollow');
      expect(clearOf([{ x: 17, z: 11, r: 5.66 }], p, 3.3)).toBe(true);
      expect(clearOfLandmarks(p, 3.3)).toBe(true);
      expect(Math.hypot(p.x - 20, p.z - 9)).toBeLessThanOrEqual(10);
    } finally {
      db.close();
    }
  });
});

describe('human free-coordinate creations', () => {
  it('never moves explicit visitor/owner coordinates, even overlapping or on a landmark', () => {
    const { runtime, db } = makeRuntime();
    try {
      insert(db, { place: 'hollow', offsetX: 17, offsetZ: 11, freeCoords: true }, specOfRadius(5.66));
      const { creation } = runtime.createCreation(
        { prompt: 'a lantern', worldX: 20, worldZ: 9, spec: specOfRadius(3.3) },
        { actorKey: 'user:1', actorName: 'Mira', isOwner: true },
      );
      expect(creation.anchor).toMatchObject({ offsetX: 20, offsetZ: 9, freeCoords: true });
      const pond = PLACES.pond.feature;
      const onPond = runtime.createCreation(
        { prompt: 'a lily', worldX: pond.x, worldZ: pond.z, spec: specOfRadius(1) },
        { actorKey: 'user:2', actorName: 'Ash' },
      );
      expect(onPond.creation.anchor).toMatchObject({ offsetX: pond.x, offsetZ: pond.z, freeCoords: true });
    } finally {
      runtime.stop();
    }
  });
});

describe('relayoutCrowdedPlacements for resident free-coordinate creations', () => {
  it('spreads the resident cluster, leaves human free pieces alone, and is idempotent', () => {
    const { runtime, db } = makeRuntime();
    try {
      // A Lanternrow-like cluster of the resident's own free-coord pieces.
      const gate = insert(db, { place: 'hollow', offsetX: 17, offsetZ: 11, freeCoords: true }, specOfRadius(5.66));
      const beacon = insert(db, { place: 'hollow', offsetX: 20, offsetZ: 9, freeCoords: true }, specOfRadius(3.3));
      const cot = insert(db, { place: 'hollow', offsetX: 22, offsetZ: 15, freeCoords: true }, specOfRadius(4.26));
      const store = insert(db, { place: 'hollow', offsetX: 25, offsetZ: 18, freeCoords: true }, specOfRadius(5.34));
      const roomy = insert(db, { place: 'hollow', offsetX: -40, offsetZ: -40, freeCoords: true }, specOfRadius(2));
      const pond = PLACES.pond.feature;
      const inPond = insert(db, { place: 'pond', offsetX: pond.x, offsetZ: pond.z, freeCoords: true }, specOfRadius(1));
      // Human pieces: one overlapping the gate, one in the pond. Neither may move.
      const humanNearGate = insert(db, { place: 'hollow', offsetX: 15, offsetZ: 9, freeCoords: true }, specOfRadius(2), HUMAN);
      const humanInPond = insert(db, { place: 'pond', offsetX: pond.x + 0.5, offsetZ: pond.z, freeCoords: true }, specOfRadius(1), HUMAN);
      const anchored = insert(db, { place: 'garden', offsetX: 0, offsetZ: 5 }, specOfRadius(1.5));

      const first = relayoutCrowdedPlacements(db);
      expect(first.ids).not.toContain(humanNearGate.id);
      expect(first.ids).not.toContain(humanInPond.id);
      expect(first.ids).not.toContain(roomy.id);
      expect(first.ids).toEqual(expect.arrayContaining([gate.id, beacon.id, cot.id, store.id, inPond.id]));

      const get = (id: number) => repo.getCreationRecord(db, id)!;
      expect(get(humanNearGate.id).anchor).toMatchObject({ offsetX: 15, offsetZ: 9, freeCoords: true });
      expect(get(humanInPond.id).anchor).toMatchObject({ offsetX: pond.x + 0.5, offsetZ: pond.z, freeCoords: true });
      expect(get(roomy.id).anchor).toMatchObject({ offsetX: -40, offsetZ: -40 });
      expect(get(anchored.id).anchor).toMatchObject({ place: 'garden', offsetX: 0, offsetZ: 5 });

      const residents = [gate, beacon, cot, store, inPond].map((c) => get(c.id));
      const all = repo.listCreationRecords(db, { limit: 200 }).map((r) => ({
        id: r.id,
        r: creationFootprintRadius({ kind: r.kind, data: r.data }),
        ...creationWorldPosition(r.anchor),
      }));
      for (const record of residents) {
        // Still free coordinates at their own place; a silent tidy, not a revision.
        expect(record.anchor.freeCoords).toBe(true);
        expect(record.version).toBe(1);
        const me = all.find((a) => a.id === record.id)!;
        expect(clearOfLandmarks(me, me.r)).toBe(true);
        for (const other of all) {
          if (other.id === me.id) continue;
          expect(Math.hypot(me.x - other.x, me.z - other.z)).toBeGreaterThanOrEqual(me.r + other.r + PLACEMENT_GAP - 1e-9);
        }
      }
      expect(get(gate.id).anchor.place).toBe('hollow');
      expect(get(inPond.id).anchor.place).toBe('pond');

      expect(relayoutCrowdedPlacements(db)).toEqual({ moved: 0, ids: [] });
    } finally {
      runtime.stop();
    }
  });
});

describe('visual span clamp', () => {
  it('scales only works larger than the max span', () => {
    expect(VISUAL_MAX_SPAN).toBe(12);
    expect(visualSpanScale(40)).toBeCloseTo(0.3);
    expect(visualSpanScale(24)).toBeCloseTo(0.5);
    expect(visualSpanScale(12)).toBe(1);
    expect(visualSpanScale(10)).toBe(1);
  });
});

describe('atelier object prompt scale guidance', () => {
  it('matches the renderer clamp', () => {
    const { system } = buildCreationPrompts({
      creatureName: 'Juniper',
      species: 'moss sprite',
      palette: ['#8fae6b', '#f1c46b', '#3c4b3a'],
      action: 'create',
      kind: 'object',
      title: 'Sky harbor',
      idea: 'a harbor for airships',
      accent: '#c98a3c',
      placeName: 'the old tree',
      existing: null,
    } as AtelierBuildInput);
    expect(system).toContain('8-14 units tall');
    expect(system).toContain('Pieces taller than ~12 units are scaled down gently when hung');
  });
});
