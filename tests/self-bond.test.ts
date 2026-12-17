import { describe, expect, it } from 'vitest';
import { applySelfSnapshot, EMPTY_SELF } from '../src/client/lib/self-bond';
import { bondForInteractions } from '../src/shared/bonds';
import type { SelfBond, VisitorTie } from '../src/shared/types';

const tie: VisitorTie = { actorKey: 'user:m', displayName: 'Mira', isCaretaker: false, interactionsCount: 4, affinityNote: '', lastSeenAt: '2026-12-17T00:00:00.000Z' };
const bond: SelfBond = { tie, bond: bondForInteractions(4), wishes: { asked: 1, answered: 0 } };
const held = { selfTie: tie, selfBond: bond };

describe('applySelfSnapshot', () => {
  it('adopts actor-scoped bond fields', () => {
    expect(applySelfSnapshot(EMPTY_SELF, { selfTie: tie, selfBond: bond })).toEqual(held);
  });

  it('keeps the current bond on anonymous broadcasts (keys absent)', () => {
    expect(applySelfSnapshot(held, {})).toBe(held);
    expect(applySelfSnapshot(held, null)).toBe(held);
    expect(applySelfSnapshot(held, undefined)).toBe(held);
  });

  it('clears when an actor-scoped snapshot says there is no tie (e.g. after logout)', () => {
    expect(applySelfSnapshot(held, { selfTie: null, selfBond: null })).toEqual(EMPTY_SELF);
  });

  it('returns prev unchanged when nothing differs', () => {
    expect(applySelfSnapshot(held, { selfTie: tie, selfBond: bond })).toBe(held);
  });
});
