import { useEffect, useState } from 'react';
import type { WorldSnapshot } from '../../shared/types';
import { computeSky } from '../../shared/world-clock';

const receipts = new Map<string, number>();

export function noteSnapshotReceived(worldTime: string, receivedAt = Date.now()): number {
  const existing = receipts.get(worldTime);
  if (existing !== undefined) return existing;
  receipts.set(worldTime, receivedAt);
  if (receipts.size > 64) receipts.delete(receipts.keys().next().value!);
  return receivedAt;
}

export function skyAfterSnapshot(snapshot: WorldSnapshot, elapsedMs: number) {
  return snapshot.landscape ? computeSky(snapshot.landscape.context, Date.parse(snapshot.worldTime) + Math.max(0, elapsedMs)) : null;
}

export function useWorldSky(snapshot: WorldSnapshot) {
  const [now, setNow] = useState(() => Date.now());
  const receivedAt = noteSnapshotReceived(snapshot.worldTime);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return skyAfterSnapshot(snapshot, now - receivedAt);
}
