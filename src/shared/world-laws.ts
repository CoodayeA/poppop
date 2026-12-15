/**
 * Pure discoverable local mysteries and earned bounded physical-law revisions.
 *
 * Physical laws create dated Eras. Changing or reversing a law changes dependent
 * physical processes (effective temperature, pond ice, plant dormancy) going forward
 * without ever erasing prior Chronicle history, budgets, or other worlds.
 */

export const LOCAL_MYSTERIES = ['moon_bowl', 'dewstone', 'borrowed_morning', 'featherfall'] as const;
export type LocalMysteryId = (typeof LOCAL_MYSTERIES)[number];

export const MYSTERY_META: Record<
  LocalMysteryId,
  { title: string; effect: string; limit: string }
> = {
  moon_bowl: {
    title: 'The moon remembers water',
    effect: 'A moonlit silver bowl stores the shape of its last ripple and replays the pattern in a linked basin.',
    limit: 'Carries pattern only, never water; wind can obscure the message.',
  },
  dewstone: {
    title: 'A promise of rain',
    effect: 'Moves stored moisture from a foggy hollow to a marked planter when a matching bell sounds.',
    limit: 'Only stored moisture moves; clearing the hollow shifts fog-loving moths.',
  },
  borrowed_morning: {
    title: 'Borrowed morning',
    effect: 'A woven curtain stores daytime light and releases a gentle glow at dusk.',
    limit: 'Shades the bed while charging; releasing glow at night can draw pollinators away.',
  },
  featherfall: {
    title: 'Featherfall',
    effect: 'Loose objects inside a tuned ring fall slowly while wind turns its vanes.',
    limit: 'Stops when the vanes stop; heavy loads exceed its capacity.',
  },
};

export const PHYSICAL_LAWS = ['endless_summer', 'still_moon', 'gentle_gravity'] as const;
export type PhysicalLawKey = (typeof PHYSICAL_LAWS)[number];

export const LAW_META: Record<
  PhysicalLawKey,
  { label: string; description: string; consequence: string }
> = {
  endless_summer: {
    label: 'Endless Summer',
    description: 'Holds effective ground warmth at 18°C so the pond stays thawed and summer growth continues.',
    consequence: 'Frost-loving seeds stop sprouting and ice never forms until winter is restored.',
  },
  still_moon: {
    label: 'Still Moon',
    description: 'Holds the moon steady at full silver phase over the pond.',
    consequence: 'Nocturnal moths linger longer by the water.',
  },
  gentle_gravity: {
    label: 'Gentle Gravity',
    description: 'Lightens loose pebbles and drifting lanterns while anchored homes and paths stay firm.',
    consequence: 'Unanchored trinkets drift gently upward in a breeze.',
  },
};

export interface LawEraRecord {
  id: number;
  eraNumber: number;
  lawKey: PhysicalLawKey;
  active: boolean;
  authorName: string;
  previousRule: string;
  newRule: string;
  startedAt: string;
  endedAt: string | null;
}

export interface WorldLawsView {
  currentEra: number;
  activeLaws: PhysicalLawKey[];
  eras: LawEraRecord[];
  discoveredMysteries: Array<{ id: LocalMysteryId; title: string; discoveredAt: string; discoverer: string }>;
}

export type LawRevisionRequest =
  | { action: 'enact'; law: PhysicalLawKey; reason?: string }
  | { action: 'reverse'; law: PhysicalLawKey; reason?: string };

/** Applies active physical laws to ambient temperature (drives watershed, plant cover, and pollinators). */
export function effectiveTemperature(baseTempC: number, activeLaws: readonly PhysicalLawKey[]): number {
  if (activeLaws.includes('endless_summer')) {
    return Math.max(18, baseTempC);
  }
  return baseTempC;
}

/** Applies active physical laws to pond ice state (drives living pond & pond food web). */
export function effectivePondFrozen(baseFrozen: boolean, activeLaws: readonly PhysicalLawKey[]): boolean {
  if (activeLaws.includes('endless_summer')) return false;
  return baseFrozen;
}
