import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { MAX_WORLD_COORD, PLACES } from '../src/shared/catalog';
import type { Creation } from '../src/shared/types';
import { buildCreationsGroup } from '../src/client/scene/props';
import { FALLBACK_IDENTITY } from '../src/server/brain/fallback';
import * as repo from '../src/server/repo';
import {
  DROP_EDGE_MARGIN,
  IDLE,
  anchorWorldPosition,
  clampDropPoint,
  creationKey,
  creationYaw,
  diffCreations,
  dragDropPoint,
  dragReducer,
  exceedsDragThreshold,
  faceCenterYaw,
  isRealMove,
  movePatch,
  movedAnchor,
  placeCreationEntry,
  type DragEvent,
  type DragState,
} from '../src/client/scene/creation-drag';
import { makeRuntime } from './helpers';

describe('creation drag helpers', () => {
  it('clamps drops inside the world bounds with a margin', () => {
    const limit = MAX_WORLD_COORD - DROP_EDGE_MARGIN;
    expect(clampDropPoint({ x: 999, z: -999 })).toEqual({ x: limit, z: -limit });
    expect(clampDropPoint({ x: 3.14159, z: -2.71828 })).toEqual({ x: 3.14, z: -2.72 });
    expect(clampDropPoint({ x: Number.NaN, z: Number.POSITIVE_INFINITY })).toEqual({ x: 0, z: 0 });
    expect(clampDropPoint({ x: 80, z: 0 }, 0).x).toBe(MAX_WORLD_COORD);
  });

  it('keeps the grab offset and clamps the result', () => {
    expect(dragDropPoint({ x: 4, z: -2 }, { x: 0.5, z: -0.25 })).toEqual({ x: 4.5, z: -2.25 });
    expect(dragDropPoint({ x: MAX_WORLD_COORD, z: 0 }, { x: 3, z: 0 }).x).toBe(MAX_WORLD_COORD - DROP_EDGE_MARGIN);
  });

  it('resolves free coords as absolute and landmark anchors as offsets', () => {
    const garden = PLACES.garden.feature;
    expect(anchorWorldPosition({ place: 'garden', offsetX: 1, offsetZ: -2, offsetY: 0.5 })).toEqual({
      x: garden.x + 1,
      y: 0.5,
      z: garden.z - 2,
    });
    expect(anchorWorldPosition({ place: 'garden', offsetX: 7, offsetZ: -3, freeCoords: true })).toEqual({ x: 7, y: 0, z: -3 });
  });

  it('maps a drop to a free-coord anchor and a worldX/worldZ patch', () => {
    const drop = { x: 6.5, z: -4.25 };
    const anchor = movedAnchor({ place: 'pond', offsetX: 1, offsetY: 2, offsetZ: 1 }, drop);
    expect(anchor).toEqual({ place: 'pond', offsetX: 6.5, offsetY: 2, offsetZ: -4.25, freeCoords: true });
    expect(anchorWorldPosition(anchor)).toEqual({ x: 6.5, y: 2, z: -4.25 });
    expect(movePatch(drop)).toEqual({ worldX: 6.5, worldZ: -4.25 });
  });

  it('only treats travel past the threshold as a drag', () => {
    expect(exceedsDragThreshold({ x: 10, y: 10 }, { x: 14, y: 14 })).toBe(false);
    expect(exceedsDragThreshold({ x: 10, y: 10 }, { x: 17, y: 10 })).toBe(true);
  });
});

describe('moving a creation by world coordinates', () => {
  it('lets the maker and the owner move it, and rejects other visitors', () => {
    const { runtime, db } = makeRuntime();
    try {
      repo.saveCreature(db, FALLBACK_IDENTITY);
      const maker = { actorKey: 'user:10', actorName: 'Mira' };
      const created = runtime.createCreation({ prompt: 'a tin can target', place: 'garden' }, maker);
      const id = created.creation.id;

      expect(runtime.getSnapshot(maker).creations.find((c) => c.id === id)?.canEdit).toBe(true);
      expect(runtime.getSnapshot({ actorKey: 'ip:stranger' }).creations.find((c) => c.id === id)?.canEdit).toBe(false);

      const moved = runtime.editCreation(id, movePatch({ x: 6.5, z: -4.25 }), maker);
      expect(moved.anchor).toMatchObject({ offsetX: 6.5, offsetZ: -4.25, freeCoords: true });
      expect(moved.canEdit).toBe(true);

      const ownerMoved = runtime.editCreation(id, { worldX: -12, worldZ: 9 }, { actorKey: 'user:99', actorName: 'Cody', isOwner: true });
      expect(ownerMoved.anchor).toMatchObject({ offsetX: -12, offsetZ: 9, freeCoords: true });

      expect(() => runtime.editCreation(id, { worldX: 1, worldZ: 1 }, { actorKey: 'ip:stranger', actorName: 'a visitor' })).toThrowError(
        /caretaker/,
      );
      const after = runtime.getSnapshot({ actorKey: 'user:10' }).creations.find((c) => c.id === id);
      expect(after?.anchor).toMatchObject({ offsetX: -12, offsetZ: 9, freeCoords: true });
    } finally {
      runtime.stop();
      db.close();
    }
  });
});

function objectCreation(overrides: Partial<Creation> = {}): Creation {
  return {
    id: 1,
    kind: 'object',
    title: 'lantern stump',
    description: '',
    accent: '#ffcc66',
    anchor: { place: 'garden', offsetX: 1, offsetZ: 2 },
    version: 1,
    spec: {
      shapes: [{ type: 'box', position: [0, 0.5, 0], scale: [1, 1, 1], color: '#886644' }],
      lights: [{ color: '#ffcc66', intensity: 1.5, position: [0, 1.2, 0] }],
    },
    renderUrl: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    canEdit: true,
    ...overrides,
  };
}

const down = (pointerId: number, creationId: number | null, x = 100, y = 100, extra: Partial<Extract<DragEvent, { type: 'down' }>> = {}): DragEvent => ({
  type: 'down',
  pointerId,
  button: 0,
  x,
  y,
  creationId,
  allowed: creationId !== null,
  ...extra,
});
const move = (pointerId: number, x: number, y: number, buttons = 1): DragEvent => ({ type: 'move', pointerId, x, y, buttons });
const up = (pointerId: number): DragEvent => ({ type: 'up', pointerId });

function run(events: DragEvent[], from: DragState = IDLE) {
  let state = from;
  const effects: string[] = [];
  for (const event of events) {
    const step = dragReducer(state, event);
    state = step.state;
    effects.push(step.effect);
  }
  return { state, effects };
}

describe('creation drag state machine', () => {
  it('a short press on an editable creation stays a click', () => {
    const { state, effects } = run([down(1, 7), move(1, 103, 102), up(1)]);
    expect(effects).toEqual(['candidate', 'pass', 'click']);
    expect(state).toEqual(IDLE);
  });

  it('travel past the threshold carries it, and release commits', () => {
    const { state, effects } = run([down(1, 7), move(1, 104, 100), move(1, 110, 100), move(1, 140, 120), up(1)]);
    expect(effects).toEqual(['candidate', 'pass', 'promote', 'move', 'commit']);
    expect(state).toEqual(IDLE);
  });

  it('ignores presses that are not a primary button on an editable creation, or when dragging is not allowed', () => {
    expect(run([down(1, null)]).effects).toEqual(['pass']);
    expect(run([down(1, 7, 100, 100, { button: 2 })]).effects).toEqual(['pass']);
    // Aim armed (or conjuring/inside/gazing): the scene reports allowed=false.
    expect(run([down(1, 7, 100, 100, { allowed: false })]).effects).toEqual(['pass']);
  });

  it('pointercancel abandons a candidate and puts a carried creation back', () => {
    expect(run([down(1, 7), { type: 'cancel', pointerId: 1 }]).effects).toEqual(['candidate', 'abandon']);
    const carried = run([down(1, 7), move(1, 130, 100), { type: 'cancel', pointerId: 1 }]);
    expect(carried.effects).toEqual(['candidate', 'promote', 'cancel']);
    expect(carried.state).toEqual(IDLE);
    // Another pointer's cancel doesn't touch the carry.
    expect(run([down(1, 7), move(1, 130, 100), { type: 'cancel', pointerId: 2 }]).state.phase).toBe('active');
  });

  it('a second finger turns a candidate into a pinch, but is ignored while carrying', () => {
    const pinch = run([down(1, 7), down(2, null, 200, 200), move(1, 140, 100)]);
    expect(pinch.effects).toEqual(['candidate', 'abandon', 'pass']);
    expect(pinch.state).toEqual(IDLE);

    const carry = run([down(1, 7), move(1, 130, 100), down(2, 7, 200, 200), move(2, 220, 200), up(2), move(1, 150, 100), up(1)]);
    expect(carry.effects).toEqual(['candidate', 'promote', 'consume', 'consume', 'consume', 'move', 'commit']);
  });

  it('a candidate whose button was released elsewhere is abandoned on the next move', () => {
    expect(run([down(1, 7), move(1, 140, 100, 0)]).effects).toEqual(['candidate', 'abandon']);
  });

  it('Escape mid-carry cancels and holds orbit only until that press ends', () => {
    const held = run([down(1, 7), move(1, 130, 100), { type: 'escape' }]);
    expect(held.effects).toEqual(['candidate', 'promote', 'cancel-hold']);
    expect(held.state).toEqual({ phase: 'held', pointerId: 1 });
    // Moves of the held press don't carry anything.
    expect(run([move(1, 160, 100)], held.state).effects).toEqual(['pass']);
    expect(run([up(1)], held.state)).toEqual({ state: IDLE, effects: ['release-hold'] });
    // Escape with nothing carried is not ours.
    expect(run([{ type: 'escape' }]).effects).toEqual(['pass']);
    expect(run([down(1, 7), { type: 'escape' }]).effects).toEqual(['candidate', 'pass']);
  });

  it('a held press whose release never reached the canvas is cleared by the next press', () => {
    const held: DragState = { phase: 'held', pointerId: 1 };
    // Next press on empty ground: hold released, orbit works normally.
    expect(run([down(3, null)], held)).toEqual({ state: IDLE, effects: ['release-hold'] });
    // Next press on a creation: straight into a fresh candidate.
    expect(run([down(3, 7)], held).effects).toEqual(['candidate']);
    // Or a buttonless move from the same pointer.
    expect(run([move(1, 10, 10, 0)], held).state).toEqual(IDLE);
  });

  it('snapshots mid-drag keep the carry while the creation is still editable and drop it otherwise', () => {
    const active = run([down(1, 7), move(1, 130, 100)]).state;
    expect(dragReducer(active, { type: 'snapshot', editable: () => true })).toEqual({ state: active, effect: 'pass' });
    expect(dragReducer(active, { type: 'snapshot', editable: (id) => id !== 7 })).toEqual({ state: IDLE, effect: 'cancel' });
    const candidate = run([down(1, 7)]).state;
    expect(dragReducer(candidate, { type: 'snapshot', editable: () => false })).toEqual({ state: IDLE, effect: 'abandon' });
  });

  it('a mode change resets whatever phase it is in', () => {
    expect(dragReducer(run([down(1, 7), move(1, 130, 100)]).state, { type: 'reset' }).effect).toBe('cancel');
    expect(dragReducer(run([down(1, 7)]).state, { type: 'reset' }).effect).toBe('abandon');
    expect(dragReducer({ phase: 'held', pointerId: 1 }, { type: 'reset' }).effect).toBe('release-hold');
    expect(dragReducer(IDLE, { type: 'reset' }).effect).toBe('pass');
  });

  it('only a drop that actually travelled counts as a move', () => {
    expect(isRealMove({ x: 1, z: 1 }, null)).toBe(false);
    expect(isRealMove({ x: 1, z: 1 }, { x: 1.02, z: 1.02 })).toBe(false);
    expect(isRealMove({ x: 1, z: 1 }, { x: 2, z: 1 })).toBe(true);
  });
});

describe('creation diff and facing', () => {
  it('treats an anchor change plus the move version bump as a reposition', () => {
    const before = [objectCreation(), objectCreation({ id: 2, title: 'other' })];
    const keys = new Map(before.map((c) => [c.id, creationKey(c)]));
    const moved = [objectCreation({ version: 2, anchor: { place: 'garden', offsetX: 9, offsetZ: -4, freeCoords: true } }), before[1]];
    const diff = diffCreations(keys, moved);
    expect(diff.type).toBe('reposition');
    if (diff.type === 'reposition') {
      expect(diff.ids).toEqual([1]);
      expect(diffCreations(diff.keys, moved).type).toBe('none');
    }
  });

  it('rebuilds for adds, removals and real content changes', () => {
    const before = [objectCreation()];
    const keys = new Map(before.map((c) => [c.id, creationKey(c)]));
    expect(diffCreations(null, before).type).toBe('rebuild');
    expect(diffCreations(keys, []).type).toBe('rebuild');
    expect(diffCreations(keys, [...before, objectCreation({ id: 2 })]).type).toBe('rebuild');
    expect(diffCreations(keys, [objectCreation({ id: 3 })]).type).toBe('rebuild');
    expect(diffCreations(keys, [objectCreation({ version: 2, accent: '#00ff00' })]).type).toBe('rebuild');
    expect(diffCreations(keys, [objectCreation({ version: 2, traits: [{ type: 'toggle' } as never] })]).type).toBe('rebuild');
    // Same version, only per-viewer / live state: nothing to do.
    expect(diffCreations(keys, [objectCreation({ canEdit: false, state: { on: false } })]).type).toBe('none');
  });

  it('a pure move repositions the existing group: same objects, same PointLights', () => {
    const before = [objectCreation(), objectCreation({ id: 2, anchor: { place: 'pond', offsetX: 0, offsetZ: 0 } })];
    const { group } = buildCreationsGroup(before);
    const lightCount = () => {
      let n = 0;
      group.traverse((obj) => {
        if ((obj as THREE.PointLight).isPointLight) n += 1;
      });
      return n;
    };
    const objects = () => {
      const all: THREE.Object3D[] = [];
      group.traverse((obj) => all.push(obj));
      return all;
    };
    const lightsBefore = lightCount();
    const objectsBefore = objects();
    expect(lightsBefore).toBe(2);

    const keys = new Map(before.map((c) => [c.id, creationKey(c)]));
    const drop = { x: 12, z: -6 };
    const moved = [objectCreation({ version: 2, anchor: movedAnchor(before[0].anchor, drop) }), before[1]];
    const diff = diffCreations(keys, moved);
    expect(diff.type).toBe('reposition');
    const entry = group.children.find((child) => child.userData.id === 1)!;
    const keptYaw = entry.rotation.y;
    placeCreationEntry(entry, moved[0], keptYaw);

    expect(entry.position.toArray()).toEqual([12, 0, -6]);
    expect(entry.rotation.y).toBeCloseTo(keptYaw);
    expect(lightCount()).toBe(lightsBefore);
    expect(objects()).toEqual(objectsBefore);
  });

  it('keeps a place-anchored piece facing the way it did once a drop makes it free-coord', () => {
    const placed = objectCreation();
    const at = anchorWorldPosition(placed.anchor);
    const faced = creationYaw(placed);
    expect(faced).toBeCloseTo(faceCenterYaw(at.x, at.z));
    const dropped = { ...placed, anchor: movedAnchor(placed.anchor, { x: 12, z: -6 }) };
    // Without the kept yaw it would swing to its authored axes.
    expect(creationYaw(dropped)).toBe(0);
    expect(creationYaw(dropped, faced)).toBeCloseTo(faced);
    // A rebuild with the kept yaw agrees with the reposition.
    const { group } = buildCreationsGroup([dropped], new Map([[placed.id, faced]]));
    expect(group.children[0].rotation.y).toBeCloseTo(faced);
  });

  it('web frames always turn to face the clearing from where they stand', () => {
    const web = objectCreation({ kind: 'web', spec: null, anchor: { place: 'garden', offsetX: 12, offsetZ: -6, freeCoords: true } });
    expect(creationYaw(web, 1.23)).toBeCloseTo(faceCenterYaw(12, -6));
  });
});
