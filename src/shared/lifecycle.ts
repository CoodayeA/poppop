/**
 * Pure optional life passages, gentle farewell, succession, and read-only Echoes.
 *
 * Existing worlds stay ageless by default (`finiteLives: false`).
 * XP/Elder growth stages NEVER trigger mortality.
 * Echoes replay a recorded gesture under familiar conditions and can never reply
 * or mutate the world.
 */
import type { PlaceId } from './catalog';

export type LifePassage = 'childhood' | 'independence' | 'maturity' | 'later_life' | 'farewell' | 'departed';

export interface MortalityPolicy {
  finiteLives: boolean;
  /** Minimum seasons lived before natural farewell becomes possible (several full years). */
  farewellSeasons: number;
  continuityRule: 'echoes' | 'quiet_sky';
}

export interface ResidentLifecycle {
  residentKey: string;
  displayName: string;
  seasonsLived: number;
  passage: LifePassage;
  successorKey: string | null;
  departedAt: string | null;
  updatedAt: string;
}

export interface WorldEcho {
  id: number;
  echoKey: string;
  residentKey: string;
  residentName: string;
  place: PlaceId;
  triggerSeason: string; // 'spring' | 'summer' | 'autumn' | 'winter' | 'any'
  gesture: string;
  label: 'echo';
  createdAt: string;
}

export const DEFAULT_MORTALITY_POLICY: MortalityPolicy = {
  finiteLives: false,
  farewellSeasons: 16, // 4 full 4-season years
  continuityRule: 'echoes',
};

/**
 * Derives life passage purely from seasons lived and mortality policy.
 * Never enters `farewell` when `policy.finiteLives` is false!
 */
export function deriveLifePassage(
  seasonsLived: number,
  policy: MortalityPolicy,
  alreadyDeparted = false,
): LifePassage {
  if (alreadyDeparted) return 'departed';
  if (seasonsLived < 2) return 'childhood';
  if (seasonsLived < 4) return 'independence';
  if (seasonsLived < 12) return 'maturity';
  if (!policy.finiteLives || seasonsLived < policy.farewellSeasons) return 'later_life';
  return 'farewell';
}

/** Pure check whether an echo is visibly replaying in the current season (read-only). */
export function isEchoActiveInSeason(echo: WorldEcho, season: string): boolean {
  return echo.triggerSeason === 'any' || echo.triggerSeason === season;
}
