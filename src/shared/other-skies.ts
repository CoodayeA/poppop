/**
 * Pure per-world sky atlas, ambient signal stages, and foreign discovery clues.
 *
 * Discoverability is strictly opt-in (default OFF) and separate from public viewing.
 * No peer ever receives a counterfeit reply; isolated clearings exchange nothing.
 * Clues carry a testable Wonder Book hypothesis — never private memories or global research.
 */
import type { ClearingVisibility } from './catalog';
import type { PatchId } from './watershed';

export type SkyContactStage =
  | 'odd'
  | 'pattern'
  | 'answered'
  | 'introduced'
  | 'crossing'
  | 'shared_history';

export const SKY_STAGE_ORDER: readonly SkyContactStage[] = [
  'odd',
  'pattern',
  'answered',
  'introduced',
  'crossing',
  'shared_history',
];

export interface SkyClue {
  clueKey: string;
  question: string;
  guess: string;
  watchPatch: PatchId;
  expect: 'rise' | 'fall' | 'same';
  fromStarName: string;
  testedWonderId?: number | null;
}

export interface SkyContact {
  id: number;
  pairRef: string; // opaque pair reference; never leaks slug/URL before mutual introduction
  localStarName: string;
  motif: string;
  stage: SkyContactStage;
  signalCount: number;
  lastSignalAt: string | null;
  /** Only populated once mutual introduction has occurred (stage >= 'introduced'). */
  peerHandle: string | null;
  peerDisplayName: string | null;
  observations: string[];
  receivedClues: SkyClue[];
  sharedClues: SkyClue[];
  quiet: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SkyAtlasView {
  discoverable: boolean;
  contacts: SkyContact[];
}

export type SkySignalRequest =
  | { action: 'signal'; pair_ref: string; rhythm: string; clue_wonder_id?: number }
  | { action: 'name_star'; pair_ref: string; name: string }
  | { action: 'test_clue'; pair_ref: string; clue_key: string }
  | { action: 'go_quiet'; pair_ref: string };

/**
 * Only clearings that explicitly opted in (`ambientDiscoverable === true`),
 * are public, and are not administratively paused may enter the ambient sky pool.
 */
export function isEligibleForSkyPool(clearing: {
  visibility: ClearingVisibility;
  ambientDiscoverable: boolean;
  paused: boolean;
}): boolean {
  return clearing.ambientDiscoverable === true && clearing.visibility === 'public' && !clearing.paused;
}

function fnv1a(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Deterministic opaque pair reference shared by two clearings without exposing slugs. */
export function opaquePairRef(slugA: string, slugB: string): string {
  const sorted = [slugA.toLowerCase(), slugB.toLowerCase()].sort().join('::');
  const h1 = fnv1a(`sky-pair:${sorted}`).toString(16).padStart(8, '0');
  const h2 = fnv1a(`sky-pair-b:${sorted}`).toString(16).padStart(8, '0');
  return `star-${h1}${h2.slice(0, 4)}`;
}

const STAR_PREFIXES = ['Pale', 'Copper', 'Blue', 'Wandering', 'Quiet', 'Tide', 'Lantern', 'Silver'];
const STAR_NOUNS = ['Spark', 'Beacon', 'Moth-Star', 'Drift', 'Bell', 'Ember', 'Pinpoint', 'Glint'];

export function defaultLocalStarName(seed: number, pairRef: string): string {
  const h = fnv1a(`${seed}:${pairRef}`);
  return `${STAR_PREFIXES[h % STAR_PREFIXES.length]} ${STAR_NOUNS[(h >>> 4) % STAR_NOUNS.length]}`;
}

export function advanceStage(current: SkyContactStage, target: SkyContactStage): SkyContactStage {
  const curIdx = SKY_STAGE_ORDER.indexOf(current);
  const tgtIdx = SKY_STAGE_ORDER.indexOf(target);
  return tgtIdx > curIdx ? target : current;
}

export function describeSkyStage(stage: SkyContactStage): string {
  switch (stage) {
    case 'odd':
      return 'something is odd';
    case 'pattern':
      return 'there is a pattern';
    case 'answered':
      return 'something answered';
    case 'introduced':
      return 'someone lives there';
    case 'crossing':
      return 'we can cross';
    case 'shared_history':
      return 'we share a history';
  }
}
