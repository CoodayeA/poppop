import { MAX_WORLD_COORD, PLACES } from '../../shared/catalog';
import type { Creation, CreationAnchor } from '../../shared/types';

/** Screen-space travel (px) before a press on a creation becomes a drag instead of a click. */
export const DRAG_THRESHOLD_PX = 6;
/** Keep dropped creations a little inside the world edge the server clamps to. */
export const DROP_EDGE_MARGIN = 1;

export interface GroundPoint {
  x: number;
  z: number;
}

/** World position for a creation anchor: free coords are absolute, otherwise offsets from the landmark. */
export function anchorWorldPosition(anchor: CreationAnchor): { x: number; y: number; z: number } {
  const place = PLACES[anchor.place];
  const free = anchor.freeCoords;
  return {
    x: free ? anchor.offsetX : (place?.feature.x ?? 0) + anchor.offsetX,
    y: anchor.offsetY ?? 0,
    z: free ? anchor.offsetZ : (place?.feature.z ?? 0) + anchor.offsetZ,
  };
}

export function exceedsDragThreshold(start: { x: number; y: number }, current: { x: number; y: number }): boolean {
  return Math.hypot(current.x - start.x, current.y - start.y) > DRAG_THRESHOLD_PX;
}

/** Clamp a drop point to the world bounds (inside a small margin), rounded to centimetres. */
export function clampDropPoint(point: GroundPoint, margin = DROP_EDGE_MARGIN): GroundPoint {
  const limit = MAX_WORLD_COORD - margin;
  const clampAxis = (value: number) => {
    const safe = Number.isFinite(value) ? value : 0;
    return Math.round(Math.max(-limit, Math.min(limit, safe)) * 100) / 100;
  };
  return { x: clampAxis(point.x), z: clampAxis(point.z) };
}

/** Where the creation lands for a pointer ground hit, keeping the offset from where it was grabbed. */
export function dragDropPoint(hit: GroundPoint, grabOffset: GroundPoint): GroundPoint {
  return clampDropPoint({ x: hit.x + grabOffset.x, z: hit.z + grabOffset.z });
}

/** Wrap a yaw into (-PI, PI], rounded to 3 decimals (mirrors the server); non-finite -> undefined. */
export function normalizeYaw(yaw: number | undefined): number | undefined {
  if (typeof yaw !== 'number' || !Number.isFinite(yaw)) return undefined;
  const turn = Math.PI * 2;
  let wrapped = yaw - turn * Math.floor(yaw / turn);
  if (wrapped > Math.PI) wrapped -= turn;
  const rounded = Math.round(wrapped * 1000) / 1000;
  if (rounded <= -Math.PI) return Math.round((rounded + turn) * 1000) / 1000;
  return rounded === 0 ? 0 : rounded;
}

/** The anchor a dropped creation ends up with (mirrors the server's worldX/worldZ edit). */
export function movedAnchor(anchor: CreationAnchor, drop: GroundPoint, yaw?: number): CreationAnchor {
  const moved: CreationAnchor = { ...anchor, freeCoords: true, offsetX: drop.x, offsetZ: drop.z };
  const facing = normalizeYaw(yaw);
  return facing === undefined ? moved : { ...moved, yaw: facing };
}

/** PATCH body for a drop, carrying the facing the piece was dropped with. */
export function movePatch(drop: GroundPoint, yaw?: number): { worldX: number; worldZ: number; yaw?: number } {
  return typeof yaw === 'number' && Number.isFinite(yaw) ? { worldX: drop.x, worldZ: drop.z, yaw } : { worldX: drop.x, worldZ: drop.z };
}

/** True when a drop is far enough from where the carry started to count as a move. */
export function isRealMove(origin: GroundPoint, drop: GroundPoint | null): drop is GroundPoint {
  return drop !== null && Math.hypot(drop.x - origin.x, drop.z - origin.z) > 0.05;
}

// ---------------------------------------------------------------------------
// facing

/** Yaw that turns a piece at (x, z) toward the clearing centre (matches props.ts). */
export function faceCenterYaw(x: number, z: number): number {
  return Math.atan2(-x, -z);
}

/**
 * Yaw a creation renders with. Web frames always face the clearing from wherever they stand;
 * place-anchored objects face it too, free-coord builds keep authored axes. A stored `anchor.yaw`
 * (saved with a drop) wins, so a reload restores it. `kept` is the yaw the scene carried through a
 * drag this session, used until the saved anchor shows up.
 */
export function creationYaw(creation: Pick<Creation, 'kind' | 'anchor'>, kept?: number): number {
  const { x, z } = anchorWorldPosition(creation.anchor);
  if (creation.kind === 'web') return faceCenterYaw(x, z);
  if (typeof creation.anchor.yaw === 'number') return creation.anchor.yaw;
  if (kept !== undefined) return kept;
  return creation.anchor.freeCoords ? 0 : faceCenterYaw(x, z);
}

/** Put an already-built creation group at its anchor and facing, touching nothing inside it. */
export function placeCreationEntry(
  entry: { position: { set(x: number, y: number, z: number): unknown }; rotation: { y: number } },
  creation: Pick<Creation, 'kind' | 'anchor'>,
  kept?: number,
): void {
  const { x, y, z } = anchorWorldPosition(creation.anchor);
  entry.position.set(x, y, z);
  entry.rotation.y = creationYaw(creation, kept);
}

// ---------------------------------------------------------------------------
// per-creation diff, so a move repositions instead of rebuilding every creation

export interface CreationKey {
  version: number;
  anchor: string;
  /** Everything that changes the built mesh. Recomputed only when the version moves. */
  content: string;
}

export function creationContentKey(creation: Creation): string {
  return JSON.stringify([
    creation.kind,
    creation.title,
    creation.description,
    creation.accent,
    creation.spec,
    creation.renderUrl,
    creation.meshUrl ?? null,
    creation.traits ?? null,
    creation.parts ?? null,
    creation.collider ?? null,
  ]);
}

export function creationKey(creation: Creation): CreationKey {
  return { version: creation.version, anchor: JSON.stringify(creation.anchor), content: creationContentKey(creation) };
}

export type CreationsDiff =
  | { type: 'none' }
  /** Something was added, removed or reworked: rebuild the group. */
  | { type: 'rebuild'; keys: Map<number, CreationKey> }
  /** Only anchors (and the version bump a move makes) changed: move those groups in place. */
  | { type: 'reposition'; ids: number[]; keys: Map<number, CreationKey> };

export function diffCreations(previous: Map<number, CreationKey> | null, next: Creation[]): CreationsDiff {
  const rebuild = (): CreationsDiff => ({ type: 'rebuild', keys: new Map(next.map((c) => [c.id, creationKey(c)])) });
  if (!previous || previous.size !== next.length) return rebuild();
  const keys = new Map<number, CreationKey>();
  const moved: number[] = [];
  for (const creation of next) {
    const before = previous.get(creation.id);
    if (!before) return rebuild();
    const anchor = JSON.stringify(creation.anchor);
    if (before.version === creation.version) {
      keys.set(creation.id, { ...before, anchor });
    } else {
      const content = creationContentKey(creation);
      if (content !== before.content) return rebuild();
      keys.set(creation.id, { version: creation.version, anchor, content });
    }
    if (anchor !== before.anchor) moved.push(creation.id);
  }
  return moved.length > 0 ? { type: 'reposition', ids: moved, keys } : { type: 'none' };
}

// ---------------------------------------------------------------------------
// pointer state machine: idle -> candidate -> active -> commit | cancel

export type DragState =
  | { phase: 'idle' }
  /** Pressed on an editable creation; still a click until it travels past the threshold. */
  | { phase: 'candidate'; creationId: number; pointerId: number; startX: number; startY: number }
  /** Carrying the creation. */
  | { phase: 'active'; creationId: number; pointerId: number }
  /** Escape dropped the carry while the button is still down: that press must not orbit. */
  | { phase: 'held'; pointerId: number };

export const IDLE: DragState = { phase: 'idle' };

export type DragEvent =
  | {
      type: 'down';
      pointerId: number;
      button: number;
      x: number;
      y: number;
      /** Editable creation under the pointer, if any. */
      creationId: number | null;
      /** False while aiming, conjuring, inside, gazing, or dreaming. */
      allowed: boolean;
    }
  | { type: 'move'; pointerId: number; x: number; y: number; buttons: number }
  | { type: 'up'; pointerId: number }
  | { type: 'cancel'; pointerId: number }
  | { type: 'escape' }
  /** A snapshot arrived; `editable` is false when the creation is gone or no longer ours to move. */
  | { type: 'snapshot'; editable: (id: number) => boolean }
  /** Mode change (aim armed, camera mode, home, gaze): drop everything. */
  | { type: 'reset' };

export type DragEffect =
  /** Not a drag concern: the scene handles the event as before. */
  | 'pass'
  /** Swallow the event (e.g. another finger while carrying). */
  | 'consume'
  /** A press became a candidate: stop orbit rotating under it, but still a possible click. */
  | 'candidate'
  /** A candidate gave way (second finger, button released elsewhere, snapshot): restore orbit. */
  | 'abandon'
  /** The candidate was released without travelling: restore orbit and let the click through. */
  | 'click'
  /** Crossed the threshold: take the pointer and start carrying (then move). */
  | 'promote'
  | 'move'
  /** Released while carrying: commit the drop. */
  | 'commit'
  /** Carry abandoned: put the creation back. */
  | 'cancel'
  /** Carry abandoned by Escape with the button still down: put it back and hold orbit until up. */
  | 'cancel-hold'
  /** The held press ended: orbit may rotate again. Does not consume the event. */
  | 'release-hold';

export interface DragStep {
  state: DragState;
  effect: DragEffect;
}

export function dragReducer(state: DragState, event: DragEvent): DragStep {
  if (event.type === 'reset') {
    if (state.phase === 'active') return { state: IDLE, effect: 'cancel' };
    if (state.phase === 'candidate') return { state: IDLE, effect: 'abandon' };
    if (state.phase === 'held') return { state: IDLE, effect: 'release-hold' };
    return { state, effect: 'pass' };
  }
  switch (state.phase) {
    case 'idle':
      if (event.type === 'down' && event.allowed && event.button === 0 && event.creationId !== null) {
        return {
          state: { phase: 'candidate', creationId: event.creationId, pointerId: event.pointerId, startX: event.x, startY: event.y },
          effect: 'candidate',
        };
      }
      return { state, effect: 'pass' };

    case 'candidate':
      if (event.type === 'down') {
        // A second finger: the press yields to pinch/pan and doesn't start a carry of its own.
        return { state: IDLE, effect: 'abandon' };
      }
      if (event.type === 'move') {
        if (event.pointerId !== state.pointerId) return { state, effect: 'pass' };
        if ((event.buttons & 1) === 0) return { state: IDLE, effect: 'abandon' };
        if (exceedsDragThreshold({ x: state.startX, y: state.startY }, event)) {
          return { state: { phase: 'active', creationId: state.creationId, pointerId: state.pointerId }, effect: 'promote' };
        }
        return { state, effect: 'pass' };
      }
      if (event.type === 'up') {
        return event.pointerId === state.pointerId ? { state: IDLE, effect: 'click' } : { state, effect: 'pass' };
      }
      if (event.type === 'cancel') {
        return event.pointerId === state.pointerId ? { state: IDLE, effect: 'abandon' } : { state, effect: 'pass' };
      }
      if (event.type === 'snapshot') {
        return event.editable(state.creationId) ? { state, effect: 'pass' } : { state: IDLE, effect: 'abandon' };
      }
      return { state, effect: 'pass' };

    case 'active':
      if (event.type === 'down') return { state, effect: 'consume' };
      if (event.type === 'move') return { state, effect: event.pointerId === state.pointerId ? 'move' : 'consume' };
      if (event.type === 'up') {
        return event.pointerId === state.pointerId ? { state: IDLE, effect: 'commit' } : { state, effect: 'consume' };
      }
      if (event.type === 'cancel') {
        return event.pointerId === state.pointerId ? { state: IDLE, effect: 'cancel' } : { state, effect: 'pass' };
      }
      if (event.type === 'escape') return { state: { phase: 'held', pointerId: state.pointerId }, effect: 'cancel-hold' };
      if (event.type === 'snapshot') {
        return event.editable(state.creationId) ? { state, effect: 'pass' } : { state: IDLE, effect: 'cancel' };
      }
      return { state, effect: 'pass' };

    case 'held':
      // The release may land off-canvas and never reach us, so any later press also clears the hold;
      // the press itself then goes through as if idle.
      if (event.type === 'down') {
        const next = dragReducer(IDLE, event);
        return next.effect === 'candidate' ? next : { state: next.state, effect: 'release-hold' };
      }
      if ((event.type === 'up' || event.type === 'cancel') && event.pointerId === state.pointerId) {
        return { state: IDLE, effect: 'release-hold' };
      }
      if (event.type === 'move' && event.pointerId === state.pointerId && (event.buttons & 1) === 0) {
        return { state: IDLE, effect: 'release-hold' };
      }
      return { state, effect: 'pass' };
  }
}
