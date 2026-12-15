/**
 * Pure fictional inheritance, wishseeds, and Kin/Care/Influence family tree logic.
 *
 * Each resident keeps a permanent birth pattern (4 visual traits with visible + tucked
 * recessive alleles so a family trait can skip a generation). Personality, memories,
 * morality, skills, and cosmic privileges are NEVER inherited as body traits.
 */
import type { EarType, PatternType, TailType } from './catalog';
import type { BodySpec } from './types';

export interface AllelePair<T extends string> {
  visible: T;
  tucked: T;
}

export interface BirthPattern {
  ears: AllelePair<EarType>;
  tail: AllelePair<TailType>;
  pattern: AllelePair<PatternType>;
  accent: AllelePair<string>;
  birthSeed: number;
}

export interface ResidentLineage {
  residentKey: string; // 'founder' | 'companion:<id>'
  displayName: string;
  birthPattern: BirthPattern;
  /** Biological origins (0, 1 for solo bud, or 2 for shared wishseed). */
  kinParents: string[];
  /** Who actually raised/cared for this resident (includes adoptive parents). */
  careParents: string[];
  /** Mentors, teachers, and cultural influences. */
  influences: string[];
  generation: number;
  createdAt: string;
}

export interface WishseedRecord {
  id: number;
  wishseedKey: string;
  parentAKey: string;
  parentBKey: string | null; // null for solo bud
  parentAConsent: boolean;
  parentBConsent: boolean;
  childName: string;
  birthSeed: number;
  status: 'growing' | 'hatched' | 'withdrawn';
  hatchedResidentKey: string | null;
  createdAt: string;
  hatchedAt: string | null;
}

function hash32(seed: number, salt: number): number {
  let h = (seed ^ Math.imul(salt, 0x9e3779b1) ^ 0x85ebca6b) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d) >>> 0;
  h ^= h >>> 12;
  return h >>> 0;
}

const EAR_FLOURISH: EarType[] = ['round', 'pointed', 'long', 'frill'];
const TAIL_FLOURISH: TailType[] = ['bushy', 'curly', 'feathered', 'thin'];
const PATTERN_FLOURISH: PatternType[] = ['solid', 'spots', 'stripes', 'patches'];

/** Seeds a founder's or existing companion's permanent birth pattern from their current look. */
export function birthPatternFromBody(body: BodySpec, accentColor: string, birthSeed: number): BirthPattern {
  const h = hash32(birthSeed, 3);
  return {
    ears: { visible: body.ears, tucked: EAR_FLOURISH[h % EAR_FLOURISH.length] },
    tail: { visible: body.tail, tucked: TAIL_FLOURISH[(h >>> 4) % TAIL_FLOURISH.length] },
    pattern: { visible: body.pattern, tucked: PATTERN_FLOURISH[(h >>> 8) % PATTERN_FLOURISH.length] },
    accent: { visible: accentColor || '#e2b56e', tucked: accentColor || '#8ab89c' },
    birthSeed,
  };
}

function combineTrait<T extends string>(
  a: AllelePair<T>,
  b: AllelePair<T>,
  seed: number,
  salt: number,
  novelPool?: readonly T[],
): AllelePair<T> {
  const h = hash32(seed, salt);
  // Each parent contributes either their visible or tucked allele (50/50)
  const fromA = (h & 1) === 0 ? a.visible : a.tucked;
  const fromB = ((h >>> 1) & 1) === 0 ? b.visible : b.tucked;
  // Tiny 5% chance of a novel flourish when a pool is supplied
  const novel = novelPool && (h >>> 4) % 20 === 0 ? novelPool[(h >>> 10) % novelPool.length] : null;
  if (novel) return { visible: novel, tucked: fromA };
  // If both alleles match (including two tucked alleles!), that trait expresses visibly.
  if (fromA === fromB) return { visible: fromA, tucked: fromB };
  // Otherwise pick deterministically which is visible and which stays tucked.
  return ((h >>> 2) & 1) === 0 ? { visible: fromA, tucked: fromB } : { visible: fromB, tucked: fromA };
}

/**
 * Resolves a child's permanent birth pattern once from parent birth patterns and a saved birth seed.
 * Recessive tucked traits can skip a generation and resurface when both parents carry them or pass them on.
 */
export function inheritBirthPattern(
  parentA: BirthPattern,
  parentB: BirthPattern | null,
  birthSeed: number,
): BirthPattern {
  const b = parentB ?? parentA;
  return {
    ears: combineTrait(parentA.ears, b.ears, birthSeed, 11, EAR_FLOURISH),
    tail: combineTrait(parentA.tail, b.tail, birthSeed, 17, TAIL_FLOURISH),
    pattern: combineTrait(parentA.pattern, b.pattern, birthSeed, 23, PATTERN_FLOURISH),
    accent: combineTrait(parentA.accent, b.accent, birthSeed, 29),
    birthSeed,
  };
}

/** Checks whether two residents are close kin (self, parent-child, or full/half siblings). */
export function areCloseKin(a: ResidentLineage, b: ResidentLineage): boolean {
  if (a.residentKey === b.residentKey) return true;
  if (a.kinParents.includes(b.residentKey) || b.kinParents.includes(a.residentKey)) return true;
  if (a.kinParents.length > 0 && b.kinParents.length > 0) {
    if (a.kinParents.some((p) => b.kinParents.includes(p))) return true;
  }
  return false;
}

/** Applies a birth pattern to a starter BodySpec for a newly hatched young resident. */
export function bodySpecFromBirthPattern(pattern: BirthPattern): BodySpec {
  return {
    body: 'round',
    ears: pattern.ears.visible,
    wings: 'none',
    tail: pattern.tail.visible,
    horns: 'none',
    legs: 'two',
    pattern: pattern.pattern.visible,
    size: 'small',
  };
}
