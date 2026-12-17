import { describe, expect, it, vi } from 'vitest';
import * as repo from '../src/server/repo';
import {
  creationFootprintRadius,
  findFreePlacement,
  PLACEMENT_GAP,
  relayoutCrowdedPlacements,
  type Footprint,
} from '../src/server/placement';
import { buildCreationPrompts } from '../src/server/atelier';
import type { AtelierBuildInput } from '../src/server/brain/types';
import { VISUAL_MAX_SPAN, visualSpanScale } from '../src/client/scene/utils';
import type { CreationAnchor, ObjectCreationSpec } from '../src/shared/types';
import { makeRuntime } from './helpers';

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

function insert(db: Parameters<typeof repo.createCreationRecord>[0], anchor: CreationAnchor, data: ObjectCreationSpec) {
  return repo.createCreationRecord(db, {
    kind: 'object',
    title: 'piece',
    description: '',
    accent: '#ffffff',
    anchor,
    data: JSON.stringify(data),
  });
}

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

  it('prefers spots on land when a landmark base is given', () => {
    const occupied: Footprint[] = [{ x: 0, z: 0, r: 3 }];
    const base = { x: 0, z: 9.3 };
    const spot = findFreePlacement(occupied, { x: 0, z: 0 }, 2, 16, { base, landRadius: 14 });
    expect(clearOf(occupied, spot, 2)).toBe(true);
    expect(Math.hypot(base.x + spot.x, base.z + spot.z)).toBeLessThanOrEqual(14);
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
      const keeper = insert(db, { place: 'garden', offsetX: 1.2, offsetZ: -1.4 }, specOfRadius(2.6));
      const crowded = insert(db, { place: 'garden', offsetX: 3.5, offsetZ: -0.5 }, specOfRadius(1.7));
      const roomy = insert(db, { place: 'garden', offsetX: -12, offsetZ: 6 }, specOfRadius(1));
      const free = insert(db, { place: 'garden', offsetX: 1.2, offsetZ: -1.4, freeCoords: true }, specOfRadius(3));
      const elsewhere = insert(db, { place: 'pond', offsetX: 1.2, offsetZ: -1.4 }, specOfRadius(2));

      const first = relayoutCrowdedPlacements(db);
      expect(first).toEqual({ moved: 1, ids: [crowded.id] });

      const after = (id: number) => repo.getCreationRecord(db, id)!.anchor;
      expect(after(keeper.id)).toMatchObject({ offsetX: 1.2, offsetZ: -1.4 });
      expect(after(roomy.id)).toMatchObject({ offsetX: -12, offsetZ: 6 });
      expect(after(free.id)).toMatchObject({ offsetX: 1.2, offsetZ: -1.4, freeCoords: true });
      expect(after(elsewhere.id)).toMatchObject({ offsetX: 1.2, offsetZ: -1.4 });
      const moved = after(crowded.id);
      expect(clearOf([{ x: 1.2, z: -1.4, r: 2.6 }], { x: moved.offsetX, z: moved.offsetZ }, 1.7)).toBe(true);
      // A silent tidy, not a content revision.
      expect(repo.getCreationRecord(db, crowded.id)!.version).toBe(crowded.version);

      expect(relayoutCrowdedPlacements(db)).toEqual({ moved: 0, ids: [] });
    } finally {
      runtime.stop();
    }
  });

  it('runs once at startup and logs what it moved', () => {
    const { runtime, db } = makeRuntime();
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      insert(db, { place: 'bench', offsetX: 0, offsetZ: 0 }, specOfRadius(2));
      const second = insert(db, { place: 'bench', offsetX: 0.5, offsetZ: 0.5 }, specOfRadius(2));
      runtime.start();
      const anchor = repo.getCreationRecord(db, second.id)!.anchor;
      expect(clearOf([{ x: 0, z: 0, r: 2 }], { x: anchor.offsetX, z: anchor.offsetZ }, 2)).toBe(true);
      expect(log.mock.calls.some((args) => args.some((a) => String(a).includes('relayout: moved 1 crowded creations')))).toBe(true);
    } finally {
      runtime.stop();
      log.mockRestore();
    }
  });
});

describe('visual span clamp', () => {
  it('scales only works larger than the max span', () => {
    expect(VISUAL_MAX_SPAN).toBe(22);
    expect(visualSpanScale(40)).toBeCloseTo(0.55);
    expect(visualSpanScale(10)).toBe(1);
    expect(visualSpanScale(22)).toBe(1);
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
    expect(system).toContain('12-24 units tall');
    expect(system).toContain('Pieces taller than ~22 units are scaled down gently when hung');
  });
});
