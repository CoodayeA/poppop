/**
 * Pure simulation for the clearing's expressive pet: the Pocket Kite.
 * A tiny, round wind-loving creature with ribbon ears that keeps one continuous
 * identity from wild neighbor to chosen companion, separate from anonymous wildlife.
 */
import { PLACES, type PlaceId } from './catalog';

export type PetSpecies = 'pocket_kite';
export type PetStage = 'wild' | 'familiar' | 'companion' | 'shared';
export type PetInterest =
  | 'sunning'
  | 'rooftop'
  | 'wind_watch'
  | 'yarn_nest'
  | 'doorstep'
  | 'following'
  | 'napping';

export interface PetState {
  id: number;
  species: PetSpecies;
  name: string | null;
  stage: PetStage;
  homePlace: PlaceId;
  currentPlace: PlaceId;
  x: number;
  z: number;
  interest: PetInterest;
  trust: Record<string, number>; // residentKey ('founder' | 'companion:<id>') -> 0..100
  favoritePlaces: PlaceId[];
  learnedRoutines: string[];
  windSqueak: boolean;
  lastStepMinute: number;
  createdAt: string;
}

export interface PetStepEnv {
  seed: number;
  minute: number;
  /** True when a wind or weather front is about to shift. */
  windChanging: boolean;
  /** True when it is dusk or twilight. */
  isDusk: boolean;
  /** True when the sun is warm and sky is clear. */
  isSunny: boolean;
  /** True when raining or storming. */
  isRainy: boolean;
  /** Residents currently near the kite's place (e.g. 'founder', 'companion:1'). */
  nearbyResidents: Array<{ key: string; place: PlaceId; calm: boolean }>;
  /** Whether soft scraps / yarn / offerings were left out recently. */
  softScrapsOut: boolean;
}

const DEFAULT_HOME_RANGE: PlaceId[] = ['old_tree', 'hollow', 'garden', 'bench'];

function hash(seed: number, minute: number, salt: number): number {
  let h = (seed ^ Math.imul(minute, 0x9e3779b1) ^ salt) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d) >>> 0;
  h ^= h >>> 12;
  return h >>> 0;
}

export function derivePetStage(trust: Record<string, number>): PetStage {
  const values = Object.values(trust);
  const maxTrust = values.length ? Math.max(...values) : 0;
  const trustedCount = values.filter((v) => v >= 55).length;
  if (trustedCount >= 2 && maxTrust >= 65) return 'shared';
  if (maxTrust >= 60) return 'companion';
  if (maxTrust >= 25) return 'familiar';
  return 'wild';
}

export function initialPet(seed: number, minute: number, nowIso: string): Omit<PetState, 'id'> {
  const home = PLACES.old_tree.nav;
  return {
    species: 'pocket_kite',
    name: null,
    stage: 'wild',
    homePlace: 'old_tree',
    currentPlace: 'old_tree',
    x: Number((home.x + 1.1).toFixed(2)),
    z: Number((home.z - 0.8).toFixed(2)),
    interest: 'wind_watch',
    trust: {},
    favoritePlaces: ['old_tree', 'hollow'],
    learnedRoutines: [],
    windSqueak: false,
    lastStepMinute: minute,
    createdAt: nowIso,
  };
}

function placeCoords(place: PlaceId, seed: number, minute: number): { x: number; z: number } {
  const base = PLACES[place]?.nav ?? PLACES.hollow.nav;
  const angle = ((hash(seed, minute, 17) % 360) * Math.PI) / 180;
  const radius = 0.9 + ((hash(seed, minute, 31) % 100) / 100) * 0.9;
  return {
    x: Number((base.x + Math.cos(angle) * radius).toFixed(2)),
    z: Number((base.z + Math.sin(angle) * radius).toFixed(2)),
  };
}

/**
 * Advances the Pocket Kite by one simulated minute.
 * Deterministic, pure, zero model calls. Never loses its identity; trust never decays
 * from visitor absence.
 */
export function stepPet(state: PetState, env: PetStepEnv): { state: PetState; ribbonGiftTo: string | null } {
  const trust: Record<string, number> = { ...state.trust };
  let ribbonGiftTo: string | null = null;
  const learnedRoutines = [...state.learnedRoutines];

  // Calm presence or soft scraps gradually build trust without rushing.
  for (const r of env.nearbyResidents) {
    const cur = trust[r.key] ?? 0;
    if (r.place === state.currentPlace && r.calm) {
      // Gentle gain once every ~10 minutes of shared quiet
      if (hash(env.seed, env.minute, r.key.length * 13) % 10 === 0) {
        const next = Math.min(100, cur + (env.softScrapsOut ? 4 : 2));
        trust[r.key] = next;
        if (cur < 60 && next >= 60) {
          ribbonGiftTo = r.key;
        }
      }
    }
  }

  const stage = derivePetStage(trust);
  const windSqueak = env.windChanging;

  // Choose destination & interest every ~15 minutes or when wind shifts.
  let currentPlace = state.currentPlace;
  let interest = state.interest;
  let x = state.x;
  let z = state.z;

  const shouldMove = windSqueak || env.minute % 15 === 0;
  if (shouldMove) {
    const roll = hash(env.seed, env.minute, 7) % 100;
    if (windSqueak) {
      interest = 'wind_watch';
      currentPlace = state.favoritePlaces[0] ?? 'old_tree';
    } else if (env.isRainy) {
      interest = 'napping';
      currentPlace = stage === 'wild' ? 'old_tree' : 'hollow';
    } else if (env.isDusk) {
      interest = stage === 'wild' ? 'wind_watch' : 'doorstep';
      currentPlace = stage === 'wild' ? 'old_tree' : 'hollow';
      if (stage !== 'wild' && !learnedRoutines.includes('dusk_ledge')) {
        learnedRoutines.push('dusk_ledge');
      }
    } else if (env.isSunny && roll < 40) {
      // Even a bonded kite can still choose the sunny roof over company!
      interest = 'rooftop';
      currentPlace = 'hollow';
    } else if ((stage === 'companion' || stage === 'shared') && env.nearbyResidents.length > 0 && roll < 75) {
      const favorite = env.nearbyResidents
        .slice()
        .sort((a, b) => (trust[b.key] ?? 0) - (trust[a.key] ?? 0))[0];
      if (favorite && (trust[favorite.key] ?? 0) >= 50) {
        interest = 'following';
        currentPlace = favorite.place;
        if (!learnedRoutines.includes('errand_tagalong')) {
          learnedRoutines.push('errand_tagalong');
        }
      }
    } else if (roll < 85) {
      interest = 'yarn_nest';
      currentPlace = DEFAULT_HOME_RANGE[roll % DEFAULT_HOME_RANGE.length];
    } else {
      interest = 'sunning';
      currentPlace = state.favoritePlaces[roll % Math.max(1, state.favoritePlaces.length)] ?? 'bench';
    }
    const coords = placeCoords(currentPlace, env.seed, env.minute);
    x = coords.x;
    z = coords.z;
  }

  return {
    state: {
      ...state,
      stage,
      currentPlace,
      x,
      z,
      interest,
      trust,
      learnedRoutines: learnedRoutines.slice(0, 6),
      windSqueak,
      lastStepMinute: env.minute,
    },
    ribbonGiftTo,
  };
}

export function describePetStage(stage: PetStage): string {
  switch (stage) {
    case 'wild':
      return 'wild neighbor';
    case 'familiar':
      return 'familiar visitor';
    case 'companion':
      return 'chosen companion';
    case 'shared':
      return 'shared friend';
  }
}

export function describePetInterest(interest: PetInterest): string {
  switch (interest) {
    case 'sunning':
      return 'sunning on a warm stone';
    case 'rooftop':
      return 'perched on the sunny roof';
    case 'wind_watch':
      return 'ears lifted toward a shifting breeze';
    case 'yarn_nest':
      return 'tucking loose yarn into a nest';
    case 'doorstep':
      return 'curled beside the doorstep';
    case 'following':
      return 'gliding along on an errand';
    case 'napping':
      return 'napping out of the rain';
  }
}
