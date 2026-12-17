/**
 * Visitor lantern-wisp identity helpers: colours, friendly anonymous names, and spawn points.
 * Pure so the hub/server wiring and tests share one source of truth.
 */
import type { VisitorWisp } from '../shared/types';

export const WISP_COLORS = ['#ffe08a', '#9ee6f5', '#f7b8cc', '#c7b8ff', '#a8e6b8'] as const;

/** Friendly, non-identifying names for visitors who aren't signed in. */
export const ANON_WISP_NAMES = [
  'Clover Wanderer',
  'Amber Wanderer',
  'Mist Wanderer',
  'Willow Wanderer',
  'Dusk Wanderer',
  'Thimble Wanderer',
  'Fern Wanderer',
  'Pebble Wanderer',
  'Bramble Wanderer',
  'Moth Wanderer',
  'Acorn Wanderer',
  'Hazel Wanderer',
] as const;

/** Where a fresh wisp appears before its first move: the clearing's front lawn. */
export const WISP_SPAWN = { x: 0, z: 4, spread: 1.2 } as const;
export const WISP_BOUND = 24;

/** FNV-1a: tiny, stable string hash. */
function hashString(value: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Deterministic friendly name for an anonymous wisp — same id, same name. */
export function anonymousWispName(wispId: string): string {
  return ANON_WISP_NAMES[hashString(wispId) % ANON_WISP_NAMES.length];
}

export function clampWispCoord(value: number): number {
  return Math.max(-WISP_BOUND, Math.min(WISP_BOUND, value));
}

/** A new visitor's wisp, standing near the spawn point with a small random spread. */
export function spawnWisp(
  identity: { id: string; displayName?: string | null },
  rand: () => number = Math.random,
): VisitorWisp {
  const color = WISP_COLORS[Math.floor(rand() * WISP_COLORS.length) % WISP_COLORS.length];
  const name = identity.displayName?.trim() || anonymousWispName(identity.id);
  const x = clampWispCoord(WISP_SPAWN.x + (rand() * 2 - 1) * WISP_SPAWN.spread);
  const z = clampWispCoord(WISP_SPAWN.z + (rand() * 2 - 1) * WISP_SPAWN.spread);
  return { id: identity.id, name, color, x, z, yaw: 0 };
}
