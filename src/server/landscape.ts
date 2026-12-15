import type { Db } from './db';
import { transactional } from './db';
import * as repo from './repo';
import { computeSky, frontAt, hashString, slotAt, WORLD_RULES_VERSION, MAX_LANDSCAPE_CATCHUP_MS, type WeatherContext } from '../shared/world-clock';
import type { BiomeId } from '../shared/catalog';
import type { WorldSnapshot } from '../shared/types';

export interface LandscapeTrace {
  eventKey: string;
  createdAt: string;
  kind: string;
  summary: string;
}

export function landscapeContext(db: Db, slug: string, biome: BiomeId, timezone: string): WeatherContext {
  let seed = repo.getMeta(db, 'landscape_seed');
  if (seed === null) {
    seed = String(hashString(slug));
    repo.setMeta(db, 'landscape_seed', seed);
  }
  return { seed: Number(seed), biome, timezone };
}

export function listLandscapeTraces(db: Db): LandscapeTrace[] {
  return db.prepare(`SELECT event_key AS eventKey, created_at AS createdAt, kind, summary
    FROM landscape_traces ORDER BY created_at DESC LIMIT 24`).all() as unknown as LandscapeTrace[];
}

export function listLandscapeFinds(db: Db): NonNullable<WorldSnapshot['landscapeFinds']> {
  return db.prepare(`SELECT event_key AS eventKey, created_at AS createdAt, owner_id AS ownerId,
    place, discovered_at AS discoveredAt FROM landscape_finds ORDER BY created_at DESC LIMIT 64`).all() as unknown as NonNullable<WorldSnapshot['landscapeFinds']>;
}

export function discoverLandscapeFind(db: Db, place: string, nowMs: number): string | null {
  const creature = repo.getCreature(db);
  if (!creature) return null;
  const find = db.prepare(`SELECT event_key AS eventKey FROM landscape_finds
    WHERE owner_id IS NULL AND place = ? AND created_at <= ? ORDER BY created_at LIMIT 1`).get(place, new Date(nowMs).toISOString()) as { eventKey: string } | undefined;
  if (!find) return null;
  const ts = new Date(nowMs).toISOString();
  db.prepare(`UPDATE landscape_finds SET owner_id = ?, place = 'hollow', discovered_at = ?
    WHERE event_key = ? AND owner_id IS NULL`).run(creature.id, ts, find.eventKey);
  const summary = `${creature.name} found a blue glass branch beneath the old tree and carried it home.`;
  repo.addEvent(db, { ts, kind: 'find_discovered', summary, data: { eventKey: find.eventKey, place }, source: 'world' });
  repo.addMemories(db, [{ text: 'I found a blue glass branch beneath the old tree. I did not see how it got there.', importance: 0.65 }], ts);
  return find.eventKey;
}

/**
 * Bounded catch-up also runs without viewers and does not ask the brain to wake.
 * `earliestMs` lets replayed past acts share the lookback anchored at the replay instant
 * instead of reaching a day before each act.
 */
export function settleLandscape(db: Db, ctx: WeatherContext, nowMs: number, earliestMs = -Infinity): boolean {
  const end = slotAt(nowMs);
  const previous = Number(repo.getMeta(db, 'landscape_settled_slot') ?? end);
  if (previous > end) return false;
  const cutoff = Math.max(nowMs - MAX_LANDSCAPE_CATCHUP_MS, earliestMs);
  // Old saves only recorded the resume instant, so their suppressed events cannot be distinguished from pre-pause events.
  const legacyResumeAfter = Number(repo.getMeta(db, 'landscape_resume_after') ?? 0);
  const start = Math.max(slotAt(cutoff), previous);
  const overlapsPause = db.prepare(`SELECT 1 FROM landscape_pause_intervals
    WHERE paused_at_ms < ? AND resumed_at_ms > ? LIMIT 1`);
  return transactional(db, () => {
    let changed = false;
    for (let slot = start; slot <= end; slot++) {
      const front = frontAt(ctx, slot);
      if (front.condition !== 'storm' || front.startMs < cutoff || front.startMs < legacyResumeAfter ||
        overlapsPause.get(front.startMs, front.startMs)) continue;
      const eventKey = `v${WORLD_RULES_VERSION}:${front.eventKey}:storm_glass`;
      const ts = new Date(front.startMs).toISOString();
      const summary = 'A blue glass branch glints beneath the old tree. Nobody has picked it up yet.';
      const inserted = db.prepare(`INSERT OR IGNORE INTO landscape_traces
        (event_key, created_at, kind, summary) VALUES (?, ?, 'storm_glass', ?)`).run(eventKey, ts, summary);
      if (inserted.changes) {
        changed = true;
        db.prepare(`INSERT INTO landscape_finds (event_key, created_at, place) VALUES (?, ?, 'old_tree')`).run(eventKey, ts);
        repo.addEvent(db, { ts, kind: 'landscape_trace', summary, data: { eventKey, place: 'old_tree' }, source: 'world' });
      }
    }
    repo.setMeta(db, 'landscape_settled_slot', String(end));
    return changed;
  });
}

export function currentLandscape(db: Db, slug: string, biome: BiomeId, timezone: string, nowMs: number) {
  const context = landscapeContext(db, slug, biome, timezone);
  return { context, sky: computeSky(context, nowMs) };
}
