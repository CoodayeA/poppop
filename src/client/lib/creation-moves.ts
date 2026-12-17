import type { Creation, CreationAnchor } from '../../shared/types';
import { movedAnchor, type GroundPoint } from '../scene/creation-drag';

/**
 * A drop waiting to show up in the shared snapshot. Until a broadcast carries the saved version,
 * older broadcasts (built before the save) would pull the creation back to where it was.
 */
export interface PendingMove {
  drop: GroundPoint;
  /** Facing the piece was dropped with (radians). */
  yaw?: number;
  token: number;
  /** Version the PATCH returned; null while the request is in flight. */
  savedVersion: number | null;
}

export type PendingMoves = Map<number, PendingMove>;

/** Show pending drops over incoming creations; forget the ones the snapshot has caught up with. */
export function overlayPendingMoves(creations: Creation[], pending: PendingMoves): Creation[] {
  if (pending.size === 0) return creations;
  return creations.map((creation) => {
    const move = pending.get(creation.id);
    if (!move) return creation;
    if (move.savedVersion !== null && creation.version >= move.savedVersion) {
      pending.delete(creation.id);
      return creation;
    }
    return { ...creation, anchor: movedAnchor(creation.anchor, move.drop, move.yaw) };
  });
}

/**
 * The PATCH landed. Keep the pending entry (now carrying the saved version) until a snapshot at or
 * past that version arrives, unless the current one already is. Returns false if a newer drop of the
 * same creation superseded this one.
 */
export function settleMoveSuccess(
  pending: PendingMoves,
  id: number,
  token: number,
  savedVersion: number,
  currentVersion: number | undefined,
): boolean {
  const move = pending.get(id);
  if (move?.token !== token) return false;
  if (currentVersion !== undefined && currentVersion >= savedVersion) pending.delete(id);
  else pending.set(id, { ...move, savedVersion });
  return true;
}

export function anchorAtDrop(anchor: CreationAnchor, drop: GroundPoint): boolean {
  return anchor.freeCoords === true && anchor.offsetX === drop.x && anchor.offsetZ === drop.z;
}

export type MoveFailure =
  /** A newer drop of this creation owns it now: leave everything alone. */
  | { action: 'ignore' }
  /** The snapshot still shows our drop: put the anchor back, and the mesh with it. */
  | { action: 'revert'; anchor: CreationAnchor }
  /** The snapshot already shows something else (it never had our drop, or someone moved it since): snap the mesh to it. */
  | { action: 'resync' };

export function resolveMoveFailure(
  pending: PendingMoves,
  id: number,
  token: number,
  current: Creation | undefined,
  previousAnchor: CreationAnchor,
): MoveFailure {
  const move = pending.get(id);
  if (move?.token !== token) return { action: 'ignore' };
  pending.delete(id);
  if (current && anchorAtDrop(current.anchor, move.drop) && !anchorAtDrop(previousAnchor, move.drop)) {
    return { action: 'revert', anchor: previousAnchor };
  }
  return { action: 'resync' };
}

/** Rate-limits the "Moved …" toast; only a toast actually shown starts a new window. */
export function shouldToastMove(now: number, lastShownAt: number, windowMs = 8000): boolean {
  return now - lastShownAt > windowMs;
}
