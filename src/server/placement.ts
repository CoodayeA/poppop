// Footprint-aware placement for creations anchored to a landmark.
//
// Offsets are in the landmark's frame (anchor.offsetX/Z). Each creation gets a rough horizontal
// footprint radius from its spec so new pieces land clear of their neighbours instead of piling
// onto the same spot, and a one-time relayout spreads out anchors that already overlap.

import type { Db } from './db';
import { transactional } from './db';
import { listCreationRecords, updateCreationAnchorOffsets } from './repos/atelier';
import { MAX_ACTIVE_CREATIONS, MAX_CREATION_OFFSET, MIN_LAND_RADIUS, PLACES, type PlaceId } from '../shared/catalog';

export const MIN_FOOTPRINT_RADIUS = 1.0;
export const MAX_FOOTPRINT_RADIUS = 7.0;
export const DEFAULT_FOOTPRINT_RADIUS = 1.6;
export const WEB_FOOTPRINT_RADIUS = 1.9;
/** Breathing room kept between two footprints. */
export const PLACEMENT_GAP = 0.4;

const RING_STEP = 0.6;
const RING_ANGLES = 20;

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

/** Footprints of the anchored (non-free) creations hung at `place`, in that landmark's frame. */
export function occupiedAt(
  creations: Array<{ kind?: string; spec?: unknown; data?: unknown; anchor: { place: string; offsetX: number; offsetZ: number; freeCoords?: boolean } }>,
  place: string,
): Footprint[] {
  return creations
    .filter((c) => !c.anchor.freeCoords && c.anchor.place === place)
    .map((c) => ({ x: c.anchor.offsetX, z: c.anchor.offsetZ, r: creationFootprintRadius(c) }));
}

const round2 = (n: number) => {
  const r = Math.round(n * 100) / 100;
  return r === 0 ? 0 : r;
};

/** Smallest (centre distance - required distance) against all occupied footprints; Infinity when empty. */
function minClearance(occupied: Footprint[], x: number, z: number, radius: number): number {
  let min = Infinity;
  for (const o of occupied) {
    const slack = Math.hypot(o.x - x, o.z - z) - (radius + o.r + PLACEMENT_GAP);
    if (slack < min) min = slack;
  }
  return min;
}

export interface PlacementBounds {
  /** Landmark position in world space; with landRadius, candidates on land are preferred. */
  base?: { x: number; z: number };
  landRadius?: number;
}

/**
 * Return `desired` (rounded) when it clears every occupied footprint; otherwise search outward in
 * rings (step 0.6, 20 angles) for the first clear spot, preferring candidates within
 * ±MAX_CREATION_OFFSET and on land. If nothing is clear, return the roomiest candidate seen.
 */
export function findFreePlacement(
  occupied: Footprint[],
  desired: { x: number; z: number },
  radius: number,
  limit = 16,
  bounds: PlacementBounds = {},
): { x: number; z: number } {
  const start = { x: round2(desired.x), z: round2(desired.z) };
  if (minClearance(occupied, start.x, start.z, radius) >= 0) return start;

  const inFrame = (x: number, z: number) => Math.abs(x) <= MAX_CREATION_OFFSET && Math.abs(z) <= MAX_CREATION_OFFSET;
  const onLand = (x: number, z: number) => {
    if (!bounds.base) return true;
    const land = (bounds.landRadius ?? MIN_LAND_RADIUS) - Math.min(radius, 3);
    return Math.hypot(bounds.base.x + x, bounds.base.z + z) <= land;
  };

  const candidates: { x: number; z: number }[] = [];
  for (let ring = 1; ring * RING_STEP <= limit + 1e-9; ring += 1) {
    const d = ring * RING_STEP;
    // Rotate each ring a little so successive rings don't probe the same rays.
    const phase = ring * 0.37;
    for (let i = 0; i < RING_ANGLES; i += 1) {
      const a = phase + (i / RING_ANGLES) * Math.PI * 2;
      candidates.push({ x: round2(start.x + Math.cos(a) * d), z: round2(start.z + Math.sin(a) * d) });
    }
  }

  const preferred = candidates.filter((c) => inFrame(c.x, c.z));
  for (const pool of [preferred.filter((c) => onLand(c.x, c.z)), preferred, candidates]) {
    const hit = pool.find((c) => minClearance(occupied, c.x, c.z, radius) >= 0);
    if (hit) return hit;
  }

  let best = start;
  let bestClearance = minClearance(occupied, start.x, start.z, radius);
  for (const c of preferred.length > 0 ? preferred : candidates) {
    const clearance = minClearance(occupied, c.x, c.z, radius);
    if (clearance > bestClearance) {
      best = c;
      bestClearance = clearance;
    }
  }
  return best;
}

/**
 * One-time tidy: per landmark, walk active anchored (non-free) creations in id order, keep the ones
 * that already have room, and move only those overlapping an earlier keeper. Idempotent.
 */
export function relayoutCrowdedPlacements(db: Db, options: { landRadius?: number } = {}): { moved: number; ids: number[] } {
  const records = listCreationRecords(db, { limit: Math.max(200, MAX_ACTIVE_CREATIONS) })
    .filter((r) => r.status === 'active' && !r.anchor.freeCoords)
    .sort((a, b) => a.id - b.id);
  if (records.length === 0) return { moved: 0, ids: [] };

  const moves: { id: number; offsetX: number; offsetZ: number }[] = [];
  const byPlace = new Map<PlaceId, Footprint[]>();
  for (const record of records) {
    const place = record.anchor.place;
    const placed = byPlace.get(place) ?? [];
    byPlace.set(place, placed);
    const r = creationFootprintRadius({ kind: record.kind, data: record.data });
    const desired = { x: record.anchor.offsetX, z: record.anchor.offsetZ };
    if (minClearance(placed, desired.x, desired.z, r) >= 0) {
      placed.push({ ...desired, r });
      continue;
    }
    const base = PLACES[place]?.feature;
    const spot = findFreePlacement(placed, desired, r, 16, { base, landRadius: options.landRadius });
    // Only move to a genuinely clear spot; a best-effort squeeze stays put so reruns stay stable.
    if (minClearance(placed, spot.x, spot.z, r) < 0) {
      placed.push({ ...desired, r });
      continue;
    }
    placed.push({ ...spot, r });
    moves.push({ id: record.id, offsetX: spot.x, offsetZ: spot.z });
  }

  if (moves.length > 0) {
    transactional(db, () => {
      for (const move of moves) updateCreationAnchorOffsets(db, move.id, move.offsetX, move.offsetZ);
    });
  }
  return { moved: moves.length, ids: moves.map((m) => m.id) };
}
