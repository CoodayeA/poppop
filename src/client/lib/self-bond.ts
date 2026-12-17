import type { SelfBond, VisitorTie, WorldSnapshot } from '../../shared/types';

export interface SelfState {
  selfTie: VisitorTie | null;
  selfBond: SelfBond | null;
}

export const EMPTY_SELF: SelfState = { selfTie: null, selfBond: null };

/**
 * Actor-scoped snapshots always carry `selfTie`/`selfBond` (null clears them, e.g. after logout).
 * Anonymous broadcasts omit both keys, so the viewer's own bond is kept as-is.
 */
export function applySelfSnapshot(prev: SelfState, snapshot: Pick<WorldSnapshot, 'selfTie' | 'selfBond'> | null | undefined): SelfState {
  if (!snapshot || (snapshot.selfTie === undefined && snapshot.selfBond === undefined)) return prev;
  const selfTie = snapshot.selfTie ?? null;
  const selfBond = snapshot.selfBond ?? null;
  if (prev.selfTie === selfTie && prev.selfBond === selfBond) return prev;
  return { selfTie, selfBond };
}
