import type { WorldSnapshot } from '../../shared/types';

/** Broadcasts are shared by all viewers; owner status comes from the authenticated HTTP read. */
export function mergeLiveSnapshot(previous: WorldSnapshot | null, next: WorldSnapshot): WorldSnapshot {
  return { ...next, isOwner: next.isOwner || (previous?.isOwner ?? false) };
}
