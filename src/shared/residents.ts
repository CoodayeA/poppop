/**
 * Pure simulation for independent companions: persistent preferences, needs,
 * timed errands, and private knowledge. Runs cheaply on the server with zero
 * paid model calls, including while the founder sleeps and with no viewers.
 */
import { PLACES, type PlaceId } from './catalog';

export const MARKET_GOODS = ['reeds', 'berries', 'clay', 'wood', 'lantern', 'cup', 'mat'] as const;
export type MarketGood = (typeof MARKET_GOODS)[number];

export const GOOD_META: Record<MarketGood, { label: string; baseNeed: 'food' | 'warmth' | 'craft'; gatherPlace: PlaceId }> = {
  reeds: { label: 'bundle of reeds', baseNeed: 'craft', gatherPlace: 'pond' },
  berries: { label: 'basket of berries', baseNeed: 'food', gatherPlace: 'garden' },
  clay: { label: 'potter’s clay', baseNeed: 'craft', gatherPlace: 'pond' },
  wood: { label: 'fallen branches', baseNeed: 'warmth', gatherPlace: 'old_tree' },
  lantern: { label: 'warm lantern', baseNeed: 'warmth', gatherPlace: 'workshop' },
  cup: { label: 'glazed cup', baseNeed: 'craft', gatherPlace: 'workshop' },
  mat: { label: 'woven reed mat', baseNeed: 'warmth', gatherPlace: 'hollow' },
};

export type CompanionErrandKind =
  | 'rest'
  | 'gather'
  | 'craft'
  | 'visit_market'
  | 'stroll'
  | 'chat'
  | 'deliver';

export interface CompanionErrand {
  kind: CompanionErrandKind;
  targetPlace: PlaceId;
  targetX: number;
  targetZ: number;
  startedAtMs: number;
  endsAtMs: number;
  note: string;
  good?: MarketGood;
  withResidentKey?: string;
}

export interface CompanionNeeds {
  food: number; // 0..100 (low = hungry/short)
  warmth: number; // 0..100 (low = chilly/needs wood or lantern)
  craft: number; // 0..100 (low = itching to make/gather materials)
  company: number; // 0..100 (low = wants company)
}

export interface CompanionPreferences {
  favoriteGood: MarketGood;
  favoritePlace: PlaceId;
  /** 0..100: higher = more willing to give or accept slightly uneven trades. */
  generosity: number;
  /** 0..100: higher = more likely to decline unfavorable trades. */
  caution: number;
}

export interface CompanionKnowledgeItem {
  ts: string;
  fact: string;
  source: 'witnessed' | 'hearsay';
}

export interface CompanionLiveState {
  companionId: number;
  x: number;
  z: number;
  place: PlaceId;
  mood: string;
  needs: CompanionNeeds;
  preferences: CompanionPreferences;
  knowledge: CompanionKnowledgeItem[];
  errand: CompanionErrand;
  lastStepMinute: number;
}

function hash(seed: number, a: number, b: number): number {
  let h = (seed ^ Math.imul(a, 0x9e3779b1) ^ Math.imul(b, 0x85ebca6b)) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d) >>> 0;
  h ^= h >>> 12;
  return h >>> 0;
}

function clamp100(n: number): number {
  return Math.max(0, Math.min(100, Math.round(n)));
}

const PLACE_LIST: PlaceId[] = ['hollow', 'pond', 'garden', 'old_tree', 'bench', 'workshop', 'waystone'];

export function deriveInitialCompanionState(params: {
  companionId: number;
  seed: number;
  homeX: number;
  homeZ: number;
  role: string;
  nowMs: number;
}): CompanionLiveState {
  const h = hash(params.seed, params.companionId, 11);
  const roleLower = params.role.toLowerCase();
  let favoriteGood: MarketGood = MARKET_GOODS[h % MARKET_GOODS.length];
  if (roleLower.includes('potter') || roleLower.includes('clay')) favoriteGood = 'clay';
  else if (roleLower.includes('weaver') || roleLower.includes('reed') || roleLower.includes('tailor')) favoriteGood = 'reeds';
  else if (roleLower.includes('lantern') || roleLower.includes('light')) favoriteGood = 'lantern';
  else if (roleLower.includes('garden') || roleLower.includes('forag') || roleLower.includes('berry')) favoriteGood = 'berries';
  else if (roleLower.includes('wood') || roleLower.includes('carpenter')) favoriteGood = 'wood';

  const favoritePlace = PLACE_LIST[(h >>> 4) % PLACE_LIST.length];
  const generosity = 30 + ((h >>> 8) % 50);
  const caution = 30 + ((h >>> 16) % 50);
  const minute = Math.floor(params.nowMs / 60_000);

  return {
    companionId: params.companionId,
    x: params.homeX,
    z: params.homeZ,
    place: 'hollow',
    mood: 'settled',
    needs: { food: 65, warmth: 65, craft: 60, company: 60 },
    preferences: { favoriteGood, favoritePlace, generosity, caution },
    knowledge: [],
    errand: {
      kind: 'rest',
      targetPlace: 'hollow',
      targetX: params.homeX,
      targetZ: params.homeZ,
      startedAtMs: params.nowMs,
      endsAtMs: params.nowMs + 10 * 60_000,
      note: 'settling in near home',
    },
    lastStepMinute: minute,
  };
}

export function starterInventoryForCompanion(companionId: number, favoriteGood: MarketGood): Record<MarketGood, number> {
  const base: Record<MarketGood, number> = {
    reeds: 0,
    berries: 0,
    clay: 0,
    wood: 0,
    lantern: 0,
    cup: 0,
    mat: 0,
  };
  base[favoriteGood] = 3;
  const secondary = MARKET_GOODS[(companionId + 2) % MARKET_GOODS.length];
  if (secondary !== favoriteGood) base[secondary] = 1;
  return base;
}

export interface StepCompanionInput {
  state: CompanionLiveState;
  homeX: number;
  homeZ: number;
  inventory: Record<MarketGood, number>;
  seed: number;
  minute: number;
  isNight: boolean;
  isRainy: boolean;
  hasOpenMarketOffers: boolean;
  otherCompanionAtBench: string | null;
}

export interface StepCompanionOutput {
  state: CompanionLiveState;
  gathered: { good: MarketGood; qty: number } | null;
  consumed: { good: MarketGood; qty: number } | null;
}

/**
 * Advances one independent companion by one simulated minute.
 * Moves smoothly along their timed errand, decays needs gradually, consumes stock
 * when needed, and picks a new errand when the current one finishes — all deterministically
 * and without paid model calls.
 */
export function stepCompanion(input: StepCompanionInput): StepCompanionOutput {
  const { state, seed, minute, inventory } = input;
  const nowMs = minute * 60_000;
  let gathered: { good: MarketGood; qty: number } | null = null;
  let consumed: { good: MarketGood; qty: number } | null = null;

  const needs: CompanionNeeds = {
    food: clamp100(state.needs.food - (minute % 20 === 0 ? 1 : 0)),
    warmth: clamp100(state.needs.warmth - (input.isRainy || input.isNight ? (minute % 15 === 0 ? 1 : 0) : 0)),
    craft: clamp100(state.needs.craft - (minute % 25 === 0 ? 1 : 0)),
    company: clamp100(state.needs.company - (minute % 30 === 0 ? 1 : 0)),
  };

  // Interpolate position toward current errand target
  const errand = state.errand;
  const dur = Math.max(60_000, errand.endsAtMs - errand.startedAtMs);
  const progress = Math.max(0, Math.min(1, (nowMs - errand.startedAtMs) / dur));
  const x = Number((state.x + (errand.targetX - state.x) * Math.min(1, 0.25 + progress * 0.5)).toFixed(2));
  const z = Number((state.z + (errand.targetZ - state.z) * Math.min(1, 0.25 + progress * 0.5)).toFixed(2));

  // If current errand is still active, keep going.
  if (nowMs < errand.endsAtMs) {
    return {
      state: { ...state, x, z, needs, lastStepMinute: minute },
      gathered: null,
      consumed: null,
    };
  }

  // Complete the finished errand's tangible effect once.
  if (errand.kind === 'gather' && errand.good) {
    gathered = { good: errand.good, qty: 1 };
    if (errand.good === 'berries') needs.food = clamp100(needs.food + 12);
    else if (errand.good === 'wood') needs.warmth = clamp100(needs.warmth + 12);
    else needs.craft = clamp100(needs.craft + 15);
  } else if (errand.kind === 'rest') {
    needs.warmth = clamp100(needs.warmth + 18);
    if (inventory.berries > 0 && needs.food < 55) {
      consumed = { good: 'berries', qty: 1 };
      needs.food = clamp100(needs.food + 25);
    }
  } else if (errand.kind === 'chat') {
    needs.company = clamp100(needs.company + 22);
  } else if (errand.kind === 'craft') {
    needs.craft = clamp100(needs.craft + 20);
  }

  // Pick the next timed errand based on needs, weather, market offers, and preferences.
  const roll = hash(seed, state.companionId, minute) % 100;
  let nextErrand: CompanionErrand;
  let mood = state.mood;

  const targetCoords = (place: PlaceId, offsetSalt: number) => {
    const base = PLACES[place]?.nav ?? { x: input.homeX, z: input.homeZ };
    const ang = ((hash(seed, state.companionId, minute + offsetSalt) % 360) * Math.PI) / 180;
    return {
      x: Number((base.x + Math.cos(ang) * 1.35).toFixed(2)),
      z: Number((base.z + Math.sin(ang) * 1.35).toFixed(2)),
    };
  };

  if (input.isNight && needs.warmth < 70) {
    nextErrand = {
      kind: 'rest',
      targetPlace: 'hollow',
      targetX: input.homeX,
      targetZ: input.homeZ,
      startedAtMs: nowMs,
      endsAtMs: nowMs + 15 * 60_000,
      note: 'resting at home for the night',
    };
    mood = 'sleepy';
  } else if (input.hasOpenMarketOffers && roll < 55) {
    const pt = targetCoords('bench', 5);
    nextErrand = {
      kind: 'visit_market',
      targetPlace: 'bench',
      targetX: pt.x,
      targetZ: pt.z,
      startedAtMs: nowMs,
      endsAtMs: nowMs + 10 * 60_000,
      note: 'checking the market blanket by the bench',
    };
    mood = 'curious';
  } else if (needs.food < 50) {
    const pt = targetCoords('garden', 9);
    nextErrand = {
      kind: 'gather',
      targetPlace: 'garden',
      targetX: pt.x,
      targetZ: pt.z,
      startedAtMs: nowMs,
      endsAtMs: nowMs + 12 * 60_000,
      note: 'foraging berries near the garden',
      good: 'berries',
    };
    mood = 'focused';
  } else if (needs.warmth < 50) {
    const pt = targetCoords('old_tree', 13);
    nextErrand = {
      kind: 'gather',
      targetPlace: 'old_tree',
      targetX: pt.x,
      targetZ: pt.z,
      startedAtMs: nowMs,
      endsAtMs: nowMs + 12 * 60_000,
      note: 'gathering fallen branches under the old tree',
      good: 'wood',
    };
    mood = 'practical';
  } else if (needs.company < 55 && input.otherCompanionAtBench) {
    const pt = targetCoords('bench', 19);
    nextErrand = {
      kind: 'chat',
      targetPlace: 'bench',
      targetX: pt.x,
      targetZ: pt.z,
      startedAtMs: nowMs,
      endsAtMs: nowMs + 10 * 60_000,
      note: 'sharing quiet company by the bench',
      withResidentKey: input.otherCompanionAtBench,
    };
    mood = 'warm';
  } else if (roll < 55) {
    const fav = state.preferences.favoriteGood;
    const place = GOOD_META[fav].gatherPlace;
    const pt = targetCoords(place, 23);
    nextErrand = {
      kind: 'gather',
      targetPlace: place,
      targetX: pt.x,
      targetZ: pt.z,
      startedAtMs: nowMs,
      endsAtMs: nowMs + 12 * 60_000,
      note: `tending to ${GOOD_META[fav].label} by the ${place.replace(/_/g, ' ')}`,
      good: fav,
    };
    mood = 'content';
  } else {
    const place = state.preferences.favoritePlace;
    const pt = targetCoords(place, 29);
    nextErrand = {
      kind: 'stroll',
      targetPlace: place,
      targetX: pt.x,
      targetZ: pt.z,
      startedAtMs: nowMs,
      endsAtMs: nowMs + 10 * 60_000,
      note: `wandering near the ${place.replace(/_/g, ' ')}`,
    };
    mood = 'calm';
  }

  return {
    state: {
      ...state,
      x: Number(errand.targetX.toFixed(2)),
      z: Number(errand.targetZ.toFixed(2)),
      place: errand.targetPlace,
      mood,
      needs,
      errand: nextErrand,
      lastStepMinute: minute,
    },
    gathered,
    consumed,
  };
}
