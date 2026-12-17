// Visitor bonds: a gentle, derived view of how well the resident knows a repeat visitor.
// Pure and dependency-free so the server (wake context) and client (bond card) agree.

export interface BondTier {
  level: number;
  name: string;
  minInteractions: number;
  perk: string;
}

export const BOND_TIERS: readonly BondTier[] = [
  { level: 1, name: 'A New Light', minInteractions: 1, perk: 'The resident remembers you between visits.' },
  { level: 2, name: 'A Familiar Face', minInteractions: 3, perk: 'Your wishes are marked as familiar in the resident’s waking thoughts.' },
  { level: 3, name: 'A Regular Glow', minInteractions: 6, perk: 'Your bond tier is shown when the resident thinks of its regulars.' },
  { level: 4, name: 'A Kindred Flame', minInteractions: 10, perk: 'The resident holds you close among its most-visited regulars.' },
  { level: 5, name: 'A Thread of Gold', minInteractions: 16, perk: 'The highest bond the resident can hold — a golden thread it keeps.' },
];

export const MAX_BOND_LEVEL = BOND_TIERS.length;

export interface BondInfo {
  level: number;
  name: string;
  perk: string;
  interactions: number;
  nextName: string | null;
  nextMin: number | null;
  nextPerk: string | null;
  toNext: number;
  progress: number;
}

const sanitizeCount = (count: number): number =>
  typeof count === 'number' && Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;

export function bondForInteractions(count: number): BondInfo {
  const interactions = sanitizeCount(count);
  const first = BOND_TIERS[0];
  if (interactions < first.minInteractions) {
    return {
      level: 0,
      name: 'A Passing Breeze',
      perk: 'The resident has not met you yet.',
      interactions,
      nextName: first.name,
      nextMin: first.minInteractions,
      nextPerk: first.perk,
      toNext: first.minInteractions - interactions,
      progress: 0,
    };
  }
  let index = 0;
  for (let i = 0; i < BOND_TIERS.length; i += 1) if (interactions >= BOND_TIERS[i].minInteractions) index = i;
  const tier = BOND_TIERS[index];
  const next = BOND_TIERS[index + 1];
  if (!next) {
    return { level: tier.level, name: tier.name, perk: tier.perk, interactions, nextName: null, nextMin: null, nextPerk: null, toNext: 0, progress: 1 };
  }
  const raw = (interactions - tier.minInteractions) / (next.minInteractions - tier.minInteractions);
  const progress = Math.round(Math.min(1, Math.max(0, raw)) * 1000) / 1000;
  return {
    level: tier.level,
    name: tier.name,
    perk: tier.perk,
    interactions,
    nextName: next.name,
    nextMin: next.minInteractions,
    nextPerk: next.perk,
    toNext: next.minInteractions - interactions,
    progress,
  };
}

export function bondProgressLabel(info: BondInfo): string {
  if (info.nextName === null) return `${info.name} — the highest bond`;
  const n = info.toNext;
  if (info.level === 0) return `${n} visit${n === 1 ? '' : 's'} to ${info.nextName}`;
  return `${n} more visit${n === 1 ? '' : 's'} to ${info.nextName}`;
}
