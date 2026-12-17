import { describe, expect, it } from 'vitest';
import type { Creation, CreationAnchor } from '../src/shared/types';
import {
  overlayPendingMoves,
  resolveMoveFailure,
  settleMoveSuccess,
  shouldToastMove,
  type PendingMoves,
} from '../src/client/lib/creation-moves';

const original: CreationAnchor = { place: 'garden', offsetX: 1, offsetZ: 2 };
const drop = { x: 8, z: -3 };
const atDrop: CreationAnchor = { ...original, freeCoords: true, offsetX: 8, offsetZ: -3 };

function creation(version: number, anchor: CreationAnchor = original): Creation {
  return {
    id: 5,
    kind: 'object',
    title: 'bell',
    description: '',
    accent: '#ffffff',
    anchor,
    version,
    spec: null,
    renderUrl: null,
    createdAt: '',
    updatedAt: '',
  };
}

describe('pending creation moves', () => {
  it('shows a pending drop with the facing it was dropped with', () => {
    const pending: PendingMoves = new Map([[5, { drop, yaw: 1.2345, token: 1, savedVersion: null }]]);
    expect(overlayPendingMoves([creation(3)], pending)[0].anchor).toEqual({ ...atDrop, yaw: 1.235 });
    // Without a yaw the overlay anchor is unchanged from before.
    const plain: PendingMoves = new Map([[5, { drop, token: 1, savedVersion: null }]]);
    expect(overlayPendingMoves([creation(3)], plain)[0].anchor).toEqual(atDrop);
  });

  it('holds a drop over stale broadcasts until one carries the saved version', () => {
    const pending: PendingMoves = new Map([[5, { drop, token: 1, savedVersion: null }]]);
    // In flight: a broadcast built before the save keeps showing the drop.
    expect(overlayPendingMoves([creation(3)], pending)[0].anchor).toEqual(atDrop);

    // PATCH returns version 4 while the snapshot is still at 3: keep it pending.
    expect(settleMoveSuccess(pending, 5, 1, 4, 3)).toBe(true);
    expect(pending.get(5)?.savedVersion).toBe(4);

    // A stale broadcast arriving after the response must not pull it back.
    expect(overlayPendingMoves([creation(3)], pending)[0].anchor).toEqual(atDrop);
    expect(pending.has(5)).toBe(true);

    // The echo at version 4 is authoritative and clears the pending entry.
    const echoed = overlayPendingMoves([creation(4, atDrop)], pending);
    expect(echoed[0].anchor).toEqual(atDrop);
    expect(pending.has(5)).toBe(false);
  });

  it('clears straight away when the snapshot already caught up before the response', () => {
    const pending: PendingMoves = new Map([[5, { drop, token: 1, savedVersion: null }]]);
    expect(settleMoveSuccess(pending, 5, 1, 4, 4)).toBe(true);
    expect(pending.has(5)).toBe(false);
  });

  it('a later move by someone else (higher version) wins over our pending drop', () => {
    const pending: PendingMoves = new Map([[5, { drop, token: 1, savedVersion: 4 }]]);
    const theirs: CreationAnchor = { ...original, freeCoords: true, offsetX: -10, offsetZ: 10 };
    expect(overlayPendingMoves([creation(6, theirs)], pending)[0].anchor).toEqual(theirs);
    expect(pending.has(5)).toBe(false);
  });

  it('ignores responses for a drop that a newer drop superseded', () => {
    const pending: PendingMoves = new Map([[5, { drop: { x: 0, z: 0 }, token: 2, savedVersion: null }]]);
    expect(settleMoveSuccess(pending, 5, 1, 4, 3)).toBe(false);
    expect(resolveMoveFailure(pending, 5, 1, creation(3), original)).toEqual({ action: 'ignore' });
    expect(pending.get(5)?.token).toBe(2);
  });

  it('on failure reverts only while the snapshot still shows our drop', () => {
    const shown: PendingMoves = new Map([[5, { drop, token: 1, savedVersion: null }]]);
    expect(resolveMoveFailure(shown, 5, 1, creation(3, atDrop), original)).toEqual({ action: 'revert', anchor: original });
    expect(shown.has(5)).toBe(false);

    // Snapshot never had the drop (no optimistic write): just snap the mesh back to it.
    const untouched: PendingMoves = new Map([[5, { drop, token: 1, savedVersion: null }]]);
    expect(resolveMoveFailure(untouched, 5, 1, creation(3), original)).toEqual({ action: 'resync' });

    // Someone else moved it meanwhile: their spot stands.
    const elsewhere: PendingMoves = new Map([[5, { drop, token: 1, savedVersion: null }]]);
    const theirs: CreationAnchor = { ...original, freeCoords: true, offsetX: -10, offsetZ: 10 };
    expect(resolveMoveFailure(elsewhere, 5, 1, creation(6, theirs), original)).toEqual({ action: 'resync' });
  });

  it('rate-limits the moved toast from the last one actually shown', () => {
    expect(shouldToastMove(10_000, 0)).toBe(true);
    expect(shouldToastMove(12_000, 10_000)).toBe(false);
    expect(shouldToastMove(18_001, 10_000)).toBe(true);
  });
});
