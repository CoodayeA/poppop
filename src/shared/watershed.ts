/**
 * The clearing's watershed: four coarse patches linked downhill, a conservative integer water ledger,
 * and the few functional parts a resident can install. Pure functions of (state, weather) so the
 * server can settle minute steps and tests can replay them exactly. Water is counted in drops.
 */
import type { PlaceId } from './catalog';
import { FRONT_MS, weatherForSlot, type WeatherContext } from './world-clock';

export const PATCH_IDS = ['ridge', 'meadow', 'reed_bank', 'pond'] as const;
export type PatchId = (typeof PATCH_IDS)[number];

/** Where water goes when a patch drains or overflows. Water never flows uphill. */
export const PATCH_DOWNSTREAM: Record<PatchId, PatchId | 'outflow'> = {
  ridge: 'meadow',
  meadow: 'reed_bank',
  reed_bank: 'pond',
  pond: 'outflow',
};

export const PATCH_META: Record<PatchId, { name: string; capacity: number; height: number }> = {
  ridge: { name: 'the wooded ridge', capacity: 40, height: 3 },
  meadow: { name: 'the flower meadow', capacity: 60, height: 2 },
  reed_bank: { name: 'the reed bank', capacity: 80, height: 1 },
  pond: { name: 'the pond', capacity: 400, height: 0 },
};

export const PLACE_PATCH: Record<PlaceId, PatchId> = {
  old_tree: 'ridge',
  hollow: 'ridge',
  notice_post: 'ridge',
  garden: 'meadow',
  bench: 'meadow',
  offering_stone: 'meadow',
  workshop: 'reed_bank',
  waystone: 'reed_bank',
  pond: 'pond',
};

/** Where each patch's parts stand in the clearing. */
export const PATCH_ANCHOR: Record<PatchId, PlaceId> = { ridge: 'old_tree', meadow: 'garden', reed_bank: 'workshop', pond: 'pond' };

/** A collector's shape decides how much of the rain it gathers; other parts ignore it. */
export const COLLECTOR_SHAPES = ['flat', 'grooved'] as const;
export type CollectorShape = (typeof COLLECTOR_SHAPES)[number];
export const COLLECTOR_CATCH: Record<CollectorShape, number> = { flat: 3, grooved: 9 };

export const PART_KINDS = ['collector', 'channel', 'vessel', 'float', 'hinge', 'bell'] as const;
export type PartKind = (typeof PART_KINDS)[number];

export const PART_META: Record<PartKind, { label: string; capacity: number; description: string }> = {
  collector: { label: 'collector', capacity: 0, description: 'catches falling drops and passes them to a linked part; a flat leaf catches up to 3 a minute, a grooved one up to 9' },
  channel: { label: 'channel', capacity: 0, description: 'carries water from its patch to a linked part or patch that is not uphill' },
  vessel: { label: 'vessel', capacity: 24, description: 'stores up to 24 drops; extra water spills onto its patch' },
  float: { label: 'float', capacity: 0, description: 'rises when a linked vessel is at least half full' },
  hinge: { label: 'hinge', capacity: 0, description: 'a sluice gate that swings open while a linked float is raised; from the minute after it opens, it lets up to 2 drops a minute out of its patch to the patch downhill (or out of the clearing from the pond)' },
  bell: { label: 'bell', capacity: 0, description: 'rings once each time a linked float or hinge rises' },
};

/** Drops an open hinge lets out of its patch each minute. */
export const HINGE_RELEASE = 2;

/** At most this many parts per clearing for the pilot. */
export const MAX_PARTS = 16;
/** Most Wonder Book pages that may wait to be checked at once. */
export const WONDER_OPEN_LIMIT = 4;

export interface WaterPart {
  id: number;
  kind: PartKind;
  patch: PatchId;
  name: string;
  /** Part id this part feeds or watches; null when unconnected. */
  linkId: number | null;
  /** Drops held, for vessels. */
  contents: number;
  /** Floats and hinges: raised/open. */
  active: boolean;
  /** Collectors only; absent means flat. */
  shape?: CollectorShape;
}

export interface WaterLedger {
  rainIn: number;
  evaporated: number;
  outflow: number;
}

export interface WatershedState {
  /** First minute not yet settled (epoch minutes). */
  minute: number;
  patches: Record<PatchId, number>;
  ledger: WaterLedger;
}

export interface StepEvent {
  kind: 'bell' | 'float_rose' | 'float_fell' | 'vessel_full';
  partId: number;
  minute: number;
}

export const MINUTE_MS = 60_000;

/** Plant cover per patch, 0..100. The pond's value is unused. */
export type PatchCover = Record<PatchId, number>;

export const INITIAL_COVER: PatchCover = { ridge: 70, meadow: 60, reed_bank: 55, pond: 0 };

/** Plants grow only with this much water underfoot, and wilt below WILT_DROPS; in between they hold. */
export const GROW_DROPS = 12;
export const WILT_DROPS = 4;

/**
 * One hour of plant growth. Thick cover shades its own soil (see stepWatershed's `shaded`), so a
 * lush bank holds water through a dry spell that a thin one loses.
 */
export function stepCover(cover: PatchCover, patches: Record<PatchId, number>, light: number, temperature: number): PatchCover {
  const next = { ...cover };
  for (const id of PATCH_IDS) {
    if (id === 'pond') continue;
    const water = patches[id];
    if (water < WILT_DROPS) next[id] = Math.max(2, cover[id] - (temperature > 20 ? 3 : 1.5));
    else if (water >= GROW_DROPS && temperature > 4) next[id] = Math.min(100, cover[id] + 2.5 * light * (1 - cover[id] / 100) + 0.2);
  }
  return next;
}

/** Patches whose cover is thick enough to halve evaporation. */
export function shadedPatches(cover: PatchCover): Set<PatchId> {
  return new Set(PATCH_IDS.filter(id => id !== 'pond' && cover[id] >= 70));
}

export function initialWatershed(minute: number): WatershedState {
  return {
    minute,
    patches: { ridge: 10, meadow: 20, reed_bank: 30, pond: 240 },
    ledger: { rainIn: 0, evaporated: 0, outflow: 0 },
  };
}

export function totalStored(state: WatershedState, parts: WaterPart[]): number {
  return PATCH_IDS.reduce((sum, id) => sum + state.patches[id], 0) + parts.reduce((sum, p) => sum + p.contents, 0);
}

/** Integer drops falling on each patch in one minute; deterministic for the seed and minute. */
export function rainDrops(ctx: WeatherContext, minute: number): number {
  const w = weatherForSlot(ctx, Math.floor((minute * MINUTE_MS) / FRONT_MS));
  if (w.condition !== 'rain' && w.condition !== 'storm') return 0;
  const rate = (w.condition === 'storm' ? 4 : 1.5) * (0.5 + w.intensity);
  // Spread the fractional rate across minutes without randomness: drops = floor((m+1)r) - floor(mr).
  return Math.floor((minute + 1) * rate) - Math.floor(minute * rate);
}

/** Every nth warm dry minute each non-empty patch and open vessel loses one drop to the air. */
export function evaporates(ctx: WeatherContext, minute: number): boolean {
  const w = weatherForSlot(ctx, Math.floor((minute * MINUTE_MS) / FRONT_MS));
  if (w.condition !== 'clear' || w.temperature < 16) return false;
  return minute % (w.temperature > 24 ? 10 : 20) === 0;
}

function isDownhillOrLevel(from: PatchId, to: PatchId): boolean {
  return PATCH_META[to].height <= PATCH_META[from].height;
}

/**
 * Advances one minute. Reads the starting state, computes every transfer, then commits.
 * Each drop is moved at most once per step, so a second tilt cannot spend the same water.
 */
export function stepWatershed(
  state: WatershedState,
  parts: WaterPart[],
  rain: number,
  evaporate: boolean,
  shaded: ReadonlySet<PatchId> = new Set(),
): { state: WatershedState; parts: WaterPart[]; events: StepEvent[] } {
  const minute = state.minute;
  const patches = { ...state.patches };
  const ledger = { ...state.ledger };
  const next = parts.map(p => ({ ...p }));
  const byId = new Map(next.map(p => [p.id, p]));
  const events: StepEvent[] = [];

  // 1. Rain: collectors take their share before the rest soaks into the patch.
  for (const patch of PATCH_IDS) {
    let left = rain;
    ledger.rainIn += rain;
    for (const part of next) {
      if (part.kind !== 'collector' || part.patch !== patch || left <= 0) continue;
      const caught = Math.min(COLLECTOR_CATCH[part.shape ?? 'flat'], left);
      left -= caught;
      const target = part.linkId === null ? undefined : byId.get(part.linkId);
      const stored = target?.kind === 'vessel' ? Math.min(caught, PART_META.vessel.capacity - target.contents) : 0;
      if (target && stored > 0) target.contents += stored;
      const spill = caught - stored;
      // A collector feeding a channel passes water to wherever the channel leads.
      const channelTarget = target?.kind === 'channel' && target.linkId !== null ? byId.get(target.linkId) : undefined;
      if (spill > 0 && channelTarget?.kind === 'vessel' && isDownhillOrLevel(target!.patch, channelTarget.patch)) {
        const room = Math.min(spill, PART_META.vessel.capacity - channelTarget.contents);
        channelTarget.contents += room;
        patches[channelTarget.patch] += spill - room;
      } else {
        patches[patch] += spill;
      }
    }
    patches[patch] += left;
  }

  // 2. Channels move up to 2 drops from their patch to a linked vessel that is not uphill.
  for (const part of next) {
    if (part.kind !== 'channel' || part.linkId === null) continue;
    const target = byId.get(part.linkId);
    if (target?.kind !== 'vessel' || !isDownhillOrLevel(part.patch, target.patch)) continue;
    const moved = Math.min(2, patches[part.patch], PART_META.vessel.capacity - target.contents);
    patches[part.patch] -= moved;
    target.contents += moved;
  }

  // 3. Evaporation is an explicit outflow to the air.
  if (evaporate) {
    for (const patch of PATCH_IDS) {
      // Shade under thick cover loses water on only every other drying minute.
      if (shaded.has(patch) && minute % 2 === 1) continue;
      if (patches[patch] > 0) { patches[patch] -= 1; ledger.evaporated += 1; }
    }
    for (const part of next) {
      if (part.kind === 'vessel' && part.contents > 0) { part.contents -= 1; ledger.evaporated += 1; }
    }
  }

  // 4. Drainage and overflow, uphill first, using the levels after rain so water moves one link per step.
  const flows: Record<PatchId, number> = { ridge: 0, meadow: 0, reed_bank: 0, pond: 0 };
  for (const patch of PATCH_IDS) {
    const level = patches[patch];
    const overflow = Math.max(0, level - PATCH_META[patch].capacity);
    const drain = patch === 'pond' ? 0 : Math.floor((level - overflow) / 20);
    flows[patch] = overflow + drain;
  }
  for (const patch of PATCH_IDS) {
    patches[patch] -= flows[patch];
    const down = PATCH_DOWNSTREAM[patch];
    if (down === 'outflow') ledger.outflow += flows[patch];
    else patches[down] += flows[patch];
  }

  // 5. Mechanisms read the committed water, so a float responds the same minute its vessel fills.
  for (const part of next) {
    if (part.kind !== 'float') continue;
    const vessel = part.linkId === null ? undefined : byId.get(part.linkId);
    const raised = vessel?.kind === 'vessel' && vessel.contents * 2 >= PART_META.vessel.capacity;
    if (raised !== part.active) {
      part.active = raised;
      events.push({ kind: raised ? 'float_rose' : 'float_fell', partId: part.id, minute });
    }
  }
  for (const part of next) {
    if (part.kind !== 'hinge') continue;
    const source = part.linkId === null ? undefined : byId.get(part.linkId);
    part.active = source?.kind === 'float' && source.active;
  }
  // 6. Sluice: a hinge that was open at the start of the step and is still open after this minute's
  // float check lets up to 2 drops out of its patch, reading the level left after drainage. Requiring
  // both means a gate never opens and drains in the same instant, and a gate whose float fell or was
  // removed shuts at once. Released water lands downstream (or in outflow from the pond) and moves no further.
  for (const part of next) {
    if (part.kind !== 'hinge' || !part.active || !parts.find(p => p.id === part.id)?.active) continue;
    const released = Math.min(HINGE_RELEASE, patches[part.patch]);
    if (released <= 0) continue;
    patches[part.patch] -= released;
    const down = PATCH_DOWNSTREAM[part.patch];
    if (down === 'outflow') ledger.outflow += released;
    else patches[down] += released;
  }
  for (const part of next) {
    if (part.kind !== 'bell' || part.linkId === null) continue;
    const source = byId.get(part.linkId);
    if (events.some(e => e.partId === source?.id && e.kind === 'float_rose') ||
      (source?.kind === 'hinge' && source.active && !parts.find(p => p.id === source.id)?.active)) {
      events.push({ kind: 'bell', partId: part.id, minute });
    }
  }
  for (const part of next) {
    const before = parts.find(p => p.id === part.id);
    if (part.kind === 'vessel' && part.contents === PART_META.vessel.capacity && before && before.contents < part.contents) {
      events.push({ kind: 'vessel_full', partId: part.id, minute });
    }
  }

  return { state: { minute: minute + 1, patches, ledger }, parts: next, events };
}
