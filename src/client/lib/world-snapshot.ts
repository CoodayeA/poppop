import type { Creation, WorldSnapshot } from '../../shared/types';

/**
 * Broadcasts are shared by all viewers: owner status and per-creation `canEdit` come from the
 * authenticated HTTP/initial WebSocket read, so keep them when a generic broadcast arrives.
 * When the snapshot carries the clearing's edit policy, also recompute edit rights we can
 * determine locally (maker user id, caretaker, allowlisted username, or `everyone`).
 */
export function mergeLiveSnapshot(
  previous: WorldSnapshot | null,
  next: WorldSnapshot,
  viewer?: { id: number; username: string } | null,
): WorldSnapshot {
  const isOwner = next.isOwner || (previous?.isOwner ?? false);
  const previousEdits = new Map<number, boolean | undefined>();
  for (const creation of previous?.creations ?? []) previousEdits.set(creation.id, creation.canEdit);
  const policy = next.creationEditPolicy;
  const editors = next.creationEditors ?? [];
  const canEditFor = (creation: Creation): boolean | undefined => {
    if (creation.canEdit !== undefined) return creation.canEdit;
    const preserved = previousEdits.get(creation.id);
    if (preserved !== undefined) return preserved;
    if (isOwner) return true;
    if (policy === 'everyone') return true;
    if (policy === 'owner_only') return false;
    if (viewer) {
      if (creation.createdBy === `user:${viewer.id}`) return true;
      if (editors.includes(viewer.username)) return true;
      if (editors.includes(`@${viewer.username}`)) return true;
    }
    return undefined;
  };
  return {
    ...next,
    isOwner,
    creations: next.creations.map((creation) => {
      const canEdit = canEditFor(creation);
      return canEdit === undefined ? creation : { ...creation, canEdit };
    }),
  };
}
