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
  normalizeYaw,
  placeCreationEntry,
  type DragEvent,
  type DragState,
} from '../src/client/scene/creation-drag';
import { Hub } from '../src/server/hub';
import { Runtime, normalizeYaw as serverNormalizeYaw } from '../src/server/runtime';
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

  it('carries a finite drop yaw into the anchor and the patch, normalized like the server', () => {
    const drop = { x: 6.5, z: -4.25 };
    const anchor = movedAnchor({ place: 'pond', offsetX: 1, offsetZ: 1 }, drop, 7);
    expect(anchor.yaw).toBeCloseTo(7 - 2 * Math.PI, 3);
    expect(anchor).toMatchObject({ freeCoords: true, offsetX: 6.5, offsetZ: -4.25 });
    expect(movePatch(drop, 1.25)).toEqual({ worldX: 6.5, worldZ: -4.25, yaw: 1.25 });
    // No (or a non-finite) yaw leaves both shapes exactly as before.
    expect(movePatch(drop, Number.NaN)).toEqual({ worldX: 6.5, worldZ: -4.25 });
    expect('yaw' in movedAnchor({ place: 'pond', offsetX: 1, offsetZ: 1 }, drop)).toBe(false);
    expect('yaw' in movedAnchor({ place: 'pond', offsetX: 1, offsetZ: 1 }, drop, Number.POSITIVE_INFINITY)).toBe(false);
  });

  it('wraps yaw into (-PI, PI] at 3 decimals, the same on client and server', () => {
    for (const fn of [normalizeYaw, serverNormalizeYaw]) {
      expect(fn(7)).toBe(Math.round((7 - 2 * Math.PI) * 1000) / 1000);
      expect(fn(-10)).toBe(Math.round((-10 + 4 * Math.PI) * 1000) / 1000);
      expect(fn(-Math.PI)).toBe(Math.round(Math.PI * 1000) / 1000);
      expect(fn(0.12345)).toBe(0.123);
      expect(Object.is(fn(-0), 0)).toBe(true);
      expect(fn(Number.NaN)).toBeUndefined();
      expect(fn(undefined)).toBeUndefined();
      for (const raw of [-50, -3.2, 1, 3.2, 42]) {
        const v = fn(raw)!;
        expect(v).toBeGreaterThan(-Math.PI - 0.001);
        expect(v).toBeLessThanOrEqual(Math.PI + 0.001);
      }
    }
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

describe('persisting creation facing', () => {
  it('saves a normalized yaw with a move, keeps it on later moves, and turns in place on a yaw-only edit', () => {
    const { runtime, db, config } = makeRuntime();
    try {
      repo.saveCreature(db, FALLBACK_IDENTITY);
      const maker = { actorKey: 'user:10', actorName: 'Mira' };
      const created = runtime.createCreation({ prompt: 'a tin can target', place: 'garden' }, maker);
      const id = created.creation.id;
      expect('yaw' in created.creation.anchor).toBe(false);

      const moved = runtime.editCreation(id, { worldX: 6.5, worldZ: -4.25, yaw: 7 }, maker);
      expect(moved.anchor).toEqual({
        place: created.creation.anchor.place,
        offsetX: 6.5,
        offsetY: created.creation.anchor.offsetY ?? 0,
        offsetZ: -4.25,
        freeCoords: true,
        yaw: serverNormalizeYaw(7),
      });

      // A later move without a yaw keeps the stored facing.
      const again = runtime.editCreation(id, { worldX: 2, worldZ: 3 }, maker);
      expect(again.anchor).toMatchObject({ offsetX: 2, offsetZ: 3, yaw: serverNormalizeYaw(7) });

      // Yaw alone turns it without moving it, and bumps the version.
      const turned = runtime.editCreation(id, { yaw: -1.5 }, maker);
      expect(turned.anchor).toEqual({ ...again.anchor, yaw: -1.5 });
      expect(turned.version).toBe(again.version + 1);

      // anchor.yaw in an anchor patch works too; top-level yaw wins over it.
      const viaAnchor = runtime.editCreation(id, { anchor: { offsetX: 4 }, yaw: 0.5 }, maker);
      expect(viaAnchor.anchor).toMatchObject({ offsetX: 4, offsetZ: 3, yaw: 0.5 });
      expect(runtime.editCreation(id, { anchor: { yaw: 1 } }, maker).anchor.yaw).toBe(1);

      const snap = runtime.getSnapshot(maker).creations.find((c) => c.id === id);
      expect(snap?.anchor).toMatchObject({ offsetX: 4, offsetZ: 3, freeCoords: true, yaw: 1 });

      // A fresh runtime over the same database (a reload) still has it, and renders with it.
      const reloaded = new Runtime(config, db, new Hub());
      try {
        const after = reloaded.getSnapshot(maker).creations.find((c) => c.id === id)!;
        expect(after.anchor.yaw).toBe(1);
        expect(creationYaw(after)).toBe(1);
      } finally {
        reloaded.stop();
      }
    } finally {
      runtime.stop();
      db.close();
    }
  });

  it('leaves anchors without a stored yaw unchanged', () => {
    const { runtime, db } = makeRuntime();
    try {
      repo.saveCreature(db, FALLBACK_IDENTITY);
      const maker = { actorKey: 'user:10', actorName: 'Mira' };
      const id = runtime.createCreation({ prompt: 'a tin can target', place: 'garden' }, maker).creation.id;
      const moved = runtime.editCreation(id, { worldX: 1, worldZ: 1 }, maker);
      expect('yaw' in moved.anchor).toBe(false);
      const titled = runtime.editCreation(id, { title: 'Tin can' }, maker);
      expect('yaw' in titled.anchor).toBe(false);
      expect(repo.getCreationRecord(db, id)?.anchor.yaw).toBeUndefined();
    } finally {
      runtime.stop();
      db.close();
    }
  });

  it('keeps a saved yaw when PopPop reworks the creation with a yaw-less anchor, across a reload', () => {
    const { runtime, db, config } = makeRuntime();
    try {
      repo.saveCreature(db, FALLBACK_IDENTITY);
      const maker = { actorKey: 'user:10', actorName: 'Mira' };
      const id = runtime.createCreation({ prompt: 'a tin can target', place: 'garden' }, maker).creation.id;
      runtime.editCreation(id, { worldX: 6, worldZ: -4, yaw: 0.8 }, maker);
      const existing = repo.getCreationRecord(db, id)!;

      // The atelier rework path rebuilds the anchor from placement fields only (no yaw).
      const reworked = repo.updateCreationRecord(db, id, {
        title: existing.title,
        description: existing.description,
        accent: existing.accent,
        anchor: { place: existing.anchor.place, offsetX: 6, offsetY: 0, offsetZ: -4, freeCoords: true },
        data: existing.data,
        note: 'Refine it',
      });
      expect(reworked?.version).toBe(existing.version + 1);
      expect(reworked?.anchor.yaw).toBe(0.8);
      expect(repo.getCreationRecord(db, id)?.anchor.yaw).toBe(0.8);

      const reloaded = new Runtime(config, db, new Hub());
      try {
        expect(reloaded.getSnapshot(maker).creations.find((c) => c.id === id)?.anchor.yaw).toBe(0.8);
      } finally {
        reloaded.stop();
      }
    } finally {
      runtime.stop();
      db.close();
    }
  });

  it('drops the stored yaw only when an anchor edit re-anchors to a landmark without a yaw', () => {
    const { runtime, db } = makeRuntime();
    try {
      repo.saveCreature(db, FALLBACK_IDENTITY);
      const maker = { actorKey: 'user:10', actorName: 'Mira' };
      const id = runtime.createCreation({ prompt: 'a tin can target', place: 'garden' }, maker).creation.id;
      runtime.editCreation(id, { worldX: 6, worldZ: -4, yaw: 0.8 }, maker);

      // A free-coords anchor edit (freeCoords unset or true) keeps the facing.
      expect(runtime.editCreation(id, { anchor: { offsetX: 5 } }, maker).anchor.yaw).toBe(0.8);
      expect(runtime.editCreation(id, { anchor: { offsetX: 4, freeCoords: true } }, maker).anchor.yaw).toBe(0.8);
      // Re-anchoring to a landmark with an explicit yaw keeps that yaw.
      const withYaw = runtime.editCreation(id, { anchor: { place: 'pond', offsetX: 1, offsetZ: 1, freeCoords: false, yaw: -0.5 } }, maker);
      expect(withYaw.anchor).toMatchObject({ place: 'pond', freeCoords: false, yaw: -0.5 });

      // Re-anchoring to a landmark without a yaw faces the clearing again.
      const relanded = runtime.editCreation(id, { anchor: { place: 'garden', offsetX: 1, offsetZ: 2, freeCoords: false } }, maker);
      expect(relanded.anchor).toMatchObject({ place: 'garden', offsetX: 1, offsetZ: 2, freeCoords: false });
      expect('yaw' in relanded.anchor).toBe(false);
      expect(repo.getCreationRecord(db, id)?.anchor.yaw).toBeUndefined();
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
    expect(creationYaw({ ...web, anchor: { ...web.anchor, yaw: 2 } })).toBeCloseTo(faceCenterYaw(12, -6));
  });

  it('a stored anchor yaw wins over the in-memory kept yaw, so a reload restores it', () => {
    const stored = objectCreation({ anchor: { place: 'garden', offsetX: 12, offsetZ: -6, freeCoords: true, yaw: 0.75 } });
    expect(creationYaw(stored)).toBe(0.75);
    expect(creationYaw(stored, -2)).toBe(0.75);
    const placed = objectCreation({ anchor: { place: 'garden', offsetX: 1, offsetZ: 2, yaw: -1 } });
    expect(creationYaw(placed)).toBe(-1);
    const entry = new THREE.Group();
    placeCreationEntry(entry, stored, 3);
    expect(entry.rotation.y).toBeCloseTo(0.75);
  });
});
