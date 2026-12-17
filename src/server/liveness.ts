import type { Hub } from './hub';

/** The slice of a Runtime the liveness timer needs. */
export interface SweepTarget {
  hub: Hub;
  broadcastPresence(): void;
}

/** The slice of ClearingManager the liveness timer needs. */
export interface SweepSource {
  listPublicClearings(): Array<{ slug: string; remote?: boolean }>;
  getClearing(slug: string): { runtime: SweepTarget } | null;
  getFlagshipOrNull(): { runtime: SweepTarget } | null;
}

/**
 * Every local runtime whose hub should be swept this tick, each hub exactly once. The flagship is
 * usually also in the public list, so naive iteration would sweep its hub twice in one tick.
 */
export function collectHubsToSweep(source: SweepSource): SweepTarget[] {
  const out: SweepTarget[] = [];
  const seen = new Set<Hub>();
  const take = (runtime: SweepTarget | undefined) => {
    if (!runtime || seen.has(runtime.hub)) return;
    seen.add(runtime.hub);
    out.push(runtime);
  };
  for (const summary of source.listPublicClearings()) {
    if (summary.remote) continue;
    take(source.getClearing(summary.slug)?.runtime);
  }
  take(source.getFlagshipOrNull()?.runtime);
  return out;
}

/** Sweeps each target's hub once; rebroadcasts presence only where a watcher actually dropped. */
export function sweepOnce(targets: Iterable<SweepTarget>): void {
  for (const target of targets) {
    if (target.hub.sweepLiveness()) target.broadcastPresence();
  }
}
