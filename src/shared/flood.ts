/**
 * Pure simulation for seasonal habitat succession (with hysteresis) and the
 * floodable reed bank (separating hazard, exposure, and vulnerability).
 *
 * Equal-seed floods produce strictly different outcomes when residents raise
 * the bank, elevate shelves, or move stores to higher ground.
 */
import type { PatchId } from './watershed';

export type HabitatKind = 'woodland' | 'grass' | 'wildflower' | 'path' | 'sedge' | 'marsh' | 'moss';

export interface PatchSuccession {
  patch: Exclude<PatchId, 'pond'>;
  habitat: HabitatKind;
  wetStreakHours: number;
  dryStreakHours: number;
  footfall: number;
}

export type SuccessionState = Record<Exclude<PatchId, 'pond'>, PatchSuccession>;

export interface BankProtection {
  bankHeight: number; // 0..4 (each levee/embankment work raises by 1)
  raisedShelves: number; // 0..4 (protects stored goods on the low bank)
  pathClosed: boolean;
  lastFloodAtMs: number | null;
  lastRepairAtMs: number | null;
  works: Array<{
    id: number;
    kind: 'levee' | 'raised_shelf' | 'repair_path';
    builderKey: string;
    builderName: string;
    createdAt: string;
  }>;
}

export interface FloodEventRecord {
  id: number;
  eventKey: string;
  ts: string;
  slotIndex: number;
  hazardIntensity: number; // 1..100 (determined purely by weather + seed)
  bankHeight: number;
  raisedShelves: number;
  damagedUnits: number;
  pathClosed: boolean;
  repaired: boolean;
  cause: string;
  outcome: string;
}

export interface FloodRollInput {
  seed: number;
  slotIndex: number;
  /** Combined upstream water on ridge + meadow + reed_bank (drops). */
  upstreamWater: number;
  /** True when current front is storm or heavy rain. */
  heavyRain: boolean;
  /** True when within the 24-hour recovery grace window after a prior damaging flood. */
  inGracePeriod: boolean;
}

export interface FloodExposureInput {
  hazardIntensity: number;
  bankHeight: number;
  raisedShelves: number;
  exposedUnits: number;
}

export interface FloodExposureResult {
  overflowDepth: number; // 0 if bank held completely
  damagedUnits: number;
  pathClosed: boolean;
}

export const FLOOD_GRACE_MS = 24 * 3600_000;

export function initialSuccession(): SuccessionState {
  return {
    ridge: { patch: 'ridge', habitat: 'woodland', wetStreakHours: 0, dryStreakHours: 0, footfall: 0 },
    meadow: { patch: 'meadow', habitat: 'wildflower', wetStreakHours: 0, dryStreakHours: 0, footfall: 0 },
    reed_bank: { patch: 'reed_bank', habitat: 'grass', wetStreakHours: 0, dryStreakHours: 0, footfall: 0 },
  };
}

/**
 * Steps habitat succession by one simulated hour using separate enter/leave
 * thresholds (hysteresis) so one rainy afternoon never flips a bank.
 */
export function stepSuccessionHour(
  state: SuccessionState,
  water: Record<PatchId, number>,
  cover: Record<PatchId, number>,
  footfallByPatch: Partial<Record<Exclude<PatchId, 'pond'>, number>> = {},
): { state: SuccessionState; transitions: Array<{ patch: Exclude<PatchId, 'pond'>; from: HabitatKind; to: HabitatKind }> } {
  const next: SuccessionState = {
    ridge: { ...state.ridge },
    meadow: { ...state.meadow },
    reed_bank: { ...state.reed_bank },
  };
  const transitions: Array<{ patch: Exclude<PatchId, 'pond'>; from: HabitatKind; to: HabitatKind }> = [];

  for (const patch of ['ridge', 'meadow', 'reed_bank'] as const) {
    const cur = next[patch];
    const prevHabitat = cur.habitat;
    const w = water[patch] ?? 0;
    const c = cover[patch] ?? 50;
    const steps = footfallByPatch[patch] ?? 0;

    cur.wetStreakHours = w >= 45 ? Math.min(72, cur.wetStreakHours + 1) : 0;
    cur.dryStreakHours = w <= 18 ? Math.min(72, cur.dryStreakHours + 1) : 0;
    cur.footfall = Math.max(0, Math.min(40, cur.footfall + steps - (steps === 0 ? 1 : 0)));

    if (patch === 'reed_bank') {
      if (cur.habitat === 'grass' && cur.wetStreakHours >= 12) cur.habitat = 'sedge';
      else if (cur.habitat === 'sedge' && cur.wetStreakHours >= 24) cur.habitat = 'marsh';
      else if (cur.habitat === 'marsh' && cur.dryStreakHours >= 18) cur.habitat = 'sedge';
      else if (cur.habitat === 'sedge' && cur.dryStreakHours >= 18) cur.habitat = 'grass';
    } else if (patch === 'meadow') {
      if (cur.habitat !== 'path' && cur.footfall >= 15) cur.habitat = 'path';
      else if (cur.habitat === 'path' && cur.footfall <= 3) cur.habitat = 'grass';
      else if (cur.habitat === 'grass' && c >= 65 && cur.dryStreakHours === 0) cur.habitat = 'wildflower';
      else if (cur.habitat === 'wildflower' && cur.dryStreakHours >= 24) cur.habitat = 'grass';
    } else if (patch === 'ridge') {
      if (cur.habitat === 'woodland' && cur.wetStreakHours >= 18 && c >= 70) cur.habitat = 'moss';
      else if (cur.habitat === 'moss' && cur.dryStreakHours >= 18) cur.habitat = 'woodland';
    }

    if (cur.habitat !== prevHabitat) {
      transitions.push({ patch, from: prevHabitat, to: cur.habitat });
    }
  }

  return { state: next, transitions };
}

function hashSlot(seed: number, slotIndex: number): number {
  let h = (seed ^ Math.imul(slotIndex, 0x9e3779b1) ^ 0x517cc1b7) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d) >>> 0;
  h ^= h >>> 12;
  return h >>> 0;
}

/**
 * Computes flood hazard intensity (0 = no flood, 1..100 = flood surge) purely from
 * world seed, weather slot, and saturated upstream ground. Independent of exposure!
 */
export function rollFloodHazard(input: FloodRollInput): number {
  if (!input.heavyRain || input.inGracePeriod) return 0;
  if (input.upstreamWater < 95) return 0;
  const roll = hashSlot(input.seed, input.slotIndex) % 100;
  // Saturated ground + heavy storm triggers a surge roughly 1 in 3 eligible storm slots.
  const saturationBonus = Math.min(35, Math.floor((input.upstreamWater - 95) / 3));
  if (roll >= 35 + saturationBonus) return 0;
  return Math.max(25, Math.min(100, 45 + (roll % 55)));
}

/**
 * Separates exposure and vulnerability from the flood hazard.
 * Each levee (`bankHeight`) absorbs 22 intensity; each raised shelf protects 2 exposed units.
 * Comparing two copies of the same storm with different bank heights changes damage
 * without changing the storm.
 */
export function evaluateFloodExposure(input: FloodExposureInput): FloodExposureResult {
  if (input.hazardIntensity <= 0) {
    return { overflowDepth: 0, damagedUnits: 0, pathClosed: false };
  }
  const absorbed = Math.max(0, input.bankHeight) * 22;
  const overflowDepth = Math.max(0, input.hazardIntensity - absorbed);
  if (overflowDepth <= 0) {
    return { overflowDepth: 0, damagedUnits: 0, pathClosed: false };
  }
  const protectedUnits = Math.max(0, input.raisedShelves) * 2;
  const vulnerable = Math.max(0, input.exposedUnits - protectedUnits);
  const severity = overflowDepth >= 50 ? 2 : 1;
  const damagedUnits = Math.min(vulnerable, severity);
  const pathClosed = overflowDepth >= 25;
  return { overflowDepth, damagedUnits, pathClosed };
}
