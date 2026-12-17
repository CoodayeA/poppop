// Footprint-aware placement for creations, shared across the whole clearing.
//
// Anchored creations store offsets in their landmark's frame (anchor.offsetX/Z), but spacing is
// checked in world space: every active creation (free-coord or anchored at any landmark) is an
// obstacle, and each landmark prop has a keep-out disc. Each creation gets a rough horizontal
// footprint radius from its spec so new pieces land clear of their neighbours instead of piling
// onto the same spot, and a one-time relayout spreads out anchors that already overlap.

import type { Db } from './db';
import { transactional } from './db';
import { listCreationRecords, updateCreationAnchorOffsets } from './repos/atelier';
import { MAX_ACTIVE_CREATIONS, MAX_CREATION_OFFSET, MIN_LAND_RADIUS, PLACE_IDS, PLACES, type PlaceId } from '../shared/catalog';

export const MIN_FOOTPRINT_RADIUS = 1.0;
export const MAX_FOOTPRINT_RADIUS = 7.0;
export const DEFAULT_FOOTPRINT_RADIUS = 1.6;
export const WEB_FOOTPRINT_RADIUS = 1.9;
/** Breathing room kept between two footprints. */
export const PLACEMENT_GAP = 0.55;

const RING_STEP = 0.6;
const RING_ANGLES = 24;

export interface Footprint {
  x: number;
  z: number;
  r: number;
}

function finite(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function parseSpec(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return null;
  }
}

function objectSpecRadius(raw: unknown): number | null {
  const spec = parseSpec(raw);
  if (!spec || typeof spec !== 'object') return null;
  const shapes = (spec as { shapes?: unknown }).shapes;
  if (!Array.isArray(shapes) || shapes.length === 0) return null;
  let radius: number | null = null;
  for (const shape of shapes) {
    if (!shape || typeof shape !== 'object') continue;
    const { position, scale } = shape as { position?: unknown; scale?: unknown };
    const px = Array.isArray(position) ? finite(position[0]) ?? 0 : 0;
    const pz = Array.isArray(position) ? finite(position[2]) ?? 0 : 0;
    const sx = Array.isArray(scale) ? Math.abs(finite(scale[0]) ?? 1) : 1;
    const sz = Array.isArray(scale) ? Math.abs(finite(scale[2]) ?? 1) : 1;
    const extent = Math.hypot(px, pz) + 0.55 * Math.max(sx, sz);
    if (Number.isFinite(extent)) radius = Math.max(radius ?? 0, extent);
  }
  return radius;
}

/** Rough horizontal footprint radius of a creation, clamped to [1, 7]. */
export function creationFootprintRadius(input: { kind?: string; spec?: unknown; data?: unknown }): number {
  const kind = input.kind ?? 'object';
  if (kind === 'web') return WEB_FOOTPRINT_RADIUS;
  if (kind !== 'object') return DEFAULT_FOOTPRINT_RADIUS;
  const radius = objectSpecRadius(input.spec ?? input.data);
  if (radius === null) return DEFAULT_FOOTPRINT_RADIUS;
  return Math.max(MIN_FOOTPRINT_RADIUS, Math.min(MAX_FOOTPRINT_RADIUS, radius));
}

/** Keep-out radius around each landmark prop (centred on PLACES[place].feature). */
export const LANDMARK_KEEPOUT: Partial<Record<PlaceId, number>> = {
  hollow: 3.5,
  pond: 3.6,
  old_tree: 2.4,
  workshop: 2.4,
  garden: 1.8,
  notice_post: 1.4,
  offering_stone: 1.5,
  bench: 1.8,
  waystone: 1.8,
};
export const DEFAULT_LANDMARK_KEEPOUT = 1.5;
/** A piece must clear a landmark's keep-out by this fraction of its own footprint radius. */
export const KEEPOUT_FOOTPRINT_FACTOR = 0.4;

interface PlacementSubject {
  kind?: string;
  spec?: unknown;
  data?: unknown;
  anchor: { place: string; offsetX: number; offsetZ: number; freeCoords?: boolean };
}

/** World-space origin of a landmark's frame (the landmark prop itself). */
export function placeOrigin(place: string): { x: number; z: number } {
  return PLACES[place as PlaceId]?.feature ?? { x: 0, z: 0 };
}

/** World x/z of a creation: free-coord anchors are already world; others are relative to their landmark. */
export function creationWorldPosition(anchor: PlacementSubject['anchor']): { x: number; z: number } {
  if (anchor.freeCoords) return { x: anchor.offsetX, z: anchor.offsetZ };
  const base = placeOrigin(anchor.place);
  return { x: base.x + anchor.offsetX, z: base.z + anchor.offsetZ };
}

/** World-space footprints of every given creation (free-coord and anchored at any landmark). */
export function occupiedWorld(creations: PlacementSubject[]): Footprint[] {
  return creations.map((c) => ({ ...creationWorldPosition(c.anchor), r: creationFootprintRadius(c) }));
}

/** World-space keep-out discs around every landmark prop. */
export function landmarkKeepouts(): Footprint[] {
  return PLACE_IDS.map((id) => ({ ...PLACES[id].feature, r: LANDMARK_KEEPOUT[id] ?? DEFAULT_LANDMARK_KEEPOUT }));
}

const round2 = (n: number) => {
  const r = Math.round(n * 100) / 100;
  return r === 0 ? 0 : r;
};

/**
 * Smallest (centre distance - required distance) against all occupied footprints (r1 + r2 + gap)
 * and landmark keep-outs (keepOut + 0.4 * r); Infinity when both are empty.
 */
function minClearance(occupied: Footprint[], keepouts: Footprint[], x: number, z: number, radius: number): number {
  let min = Infinity;
  for (const o of occupied) {
    const slack = Math.hypot(o.x - x, o.z - z) - (radius + o.r + PLACEMENT_GAP);
    if (slack < min) min = slack;
  }
  for (const k of keepouts) {
    const slack = Math.hypot(k.x - x, k.z - z) - (k.r + KEEPOUT_FOOTPRINT_FACTOR * radius);
    if (slack < min) min = slack;
  }
  return min;
}

export interface PlacementBounds {
  /**
   * World position of the owning landmark. Results stay within ±MAX_CREATION_OFFSET of it so they
   * can be stored as an offset, and land on 2-decimal offsets from it. Defaults to (0, 0).
   */
  origin?: { x: number; z: number };
  /** Island radius; when set (or an origin is given), candidates on land are preferred. */
  landRadius?: number;
  /** Landmark keep-out discs (world space). */
  keepouts?: Footprint[];
}

/**
 * World-space search. Return `desired` (snapped to the origin's 2-decimal grid) when it clears every
 * occupied footprint and keep-out; otherwise search outward in rings (step 0.6, 24 angles) for the
 * nearest clear spot, preferring candidates within ±MAX_CREATION_OFFSET of the origin and on land.
 * If nothing is clear, return the roomiest in-frame candidate seen.
 */
export function findFreePlacement(
  occupied: Footprint[],
  desired: { x: number; z: number },
  radius: number,
  limit = 16,
  bounds: PlacementBounds = {},
): { x: number; z: number } {
  const origin = bounds.origin ?? { x: 0, z: 0 };
  const keepouts = bounds.keepouts ?? [];
  // Candidates are origin + a 2-decimal offset so callers can store the offset losslessly and
  // recomputing the world position later gives exactly the same point.
  const snap = (x: number, z: number) => ({ x: origin.x + round2(x - origin.x), z: origin.z + round2(z - origin.z) });
  const clearance = (c: { x: number; z: number }) => minClearance(occupied, keepouts, c.x, c.z, radius);
  const start = snap(desired.x, desired.z);
  if (clearance(start) >= 0) return start;

  const inFrame = (c: { x: number; z: number }) =>
    Math.abs(c.x - origin.x) <= MAX_CREATION_OFFSET && Math.abs(c.z - origin.z) <= MAX_CREATION_OFFSET;
  const checkLand = bounds.landRadius !== undefined || bounds.origin !== undefined;
  const onLand = (c: { x: number; z: number }) => {
    if (!checkLand) return true;
    const land = (bounds.landRadius ?? MIN_LAND_RADIUS) - Math.min(radius, 3);
    return Math.hypot(c.x, c.z) <= land;
  };

  const candidates: { x: number; z: number }[] = [];
  for (let ring = 1; ring * RING_STEP <= limit + 1e-9; ring += 1) {
    const d = ring * RING_STEP;
    // Rotate each ring a little so successive rings don't probe the same rays.
    const phase = ring * 0.37;
    for (let i = 0; i < RING_ANGLES; i += 1) {
      const a = phase + (i / RING_ANGLES) * Math.PI * 2;
      candidates.push(snap(start.x + Math.cos(a) * d, start.z + Math.sin(a) * d));
    }
  }

  const preferred = candidates.filter(inFrame);
  // Outside the frame a spot can't be stored as an offset, so only fall back to it without an origin.
  const pools = [preferred.filter(onLand), preferred, ...(bounds.origin ? [] : [candidates])];
  for (const pool of pools) {
    const hit = pool.find((c) => clearance(c) >= 0);
    if (hit) return hit;
  }

  let best = start;
  let bestClearance = clearance(start);
  for (const c of preferred.length > 0 ? preferred : candidates) {
    const value = clearance(c);
    if (value > bestClearance) {
      best = c;
      bestClearance = value;
    }
  }
  return best;
}

/** Store a world-space spot as a 2-decimal offset from `place`, clamped to ±MAX_CREATION_OFFSET. */
export function offsetFromWorld(place: string, world: { x: number; z: number }): { offsetX: number; offsetZ: number } {
  const base = placeOrigin(place);
  const clamp = (n: number) => Math.max(-MAX_CREATION_OFFSET, Math.min(MAX_CREATION_OFFSET, round2(n)));
  return { offsetX: clamp(world.x - base.x), offsetZ: clamp(world.z - base.z) };
}

/**
 * Find room for a place-anchored creation given every other active creation in the clearing.
 * `desired` is an offset from `place`; the result is the (possibly nudged) offset to store.
 */
export function placeAnchoredCreation(input: {
  place: string;
  desired: { offsetX: number; offsetZ: number };
  radius: number;
  others: PlacementSubject[];
  landRadius?: number;
}): { offsetX: number; offsetZ: number } {
  const origin = placeOrigin(input.place);
  const spot = findFreePlacement(
    occupiedWorld(input.others),
    { x: origin.x + input.desired.offsetX, z: origin.z + input.desired.offsetZ },
    input.radius,
    16,
    { origin, landRadius: input.landRadius, keepouts: landmarkKeepouts() },
  );
  return offsetFromWorld(input.place, spot);
}

/**
 * One-time global tidy. Free-coord creations are fixed obstacles; active anchored creations are
 * walked in id order across every landmark: keep the ones that already clear everything placed so
 * far and every landmark keep-out, move the rest to the nearest clear world spot (stored back as an
 * offset from their own landmark). Idempotent.
 */
export function relayoutCrowdedPlacements(db: Db, options: { landRadius?: number } = {}): { moved: number; ids: number[] } {
  const active = listCreationRecords(db, { limit: Math.max(200, MAX_ACTIVE_CREATIONS) })
    .filter((r) => r.status === 'active')
    .sort((a, b) => a.id - b.id);
  const records = active.filter((r) => !r.anchor.freeCoords);
  if (records.length === 0) return { moved: 0, ids: [] };

  const keepouts = landmarkKeepouts();
  const placed: Footprint[] = occupiedWorld(active.filter((r) => r.anchor.freeCoords));
  const moves: { id: number; offsetX: number; offsetZ: number }[] = [];
  for (const record of records) {
    const r = creationFootprintRadius({ kind: record.kind, data: record.data });
    const current = creationWorldPosition(record.anchor);
    if (minClearance(placed, keepouts, current.x, current.z, r) >= 0) {
      placed.push({ ...current, r });
      continue;
    }
    const origin = placeOrigin(record.anchor.place);
    const spot = findFreePlacement(placed, current, r, 16, { origin, landRadius: options.landRadius, keepouts });
    // Only move to a genuinely clear spot; a best-effort squeeze stays put so reruns stay stable.
    if (minClearance(placed, keepouts, spot.x, spot.z, r) < 0) {
      placed.push({ ...current, r });
      continue;
    }
    const offset = offsetFromWorld(record.anchor.place, spot);
    placed.push({ ...creationWorldPosition({ ...record.anchor, ...offset }), r });
    moves.push({ id: record.id, ...offset });
  }

  if (moves.length > 0) {
    transactional(db, () => {
      for (const move of moves) updateCreationAnchorOffsets(db, move.id, move.offsetX, move.offsetZ);
    });
  }
  return { moved: moves.length, ids: moves.map((m) => m.id) };
}
