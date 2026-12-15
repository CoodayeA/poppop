/**
 * Server persistence for dreams and memory cue associations.
 * Keyed by (planId, actStartMs) so restarts and multiple viewers share the exact same
 * dream timeline and at most one waking fragment is ever applied per sleep act.
 */
import type { Db } from './db';
import * as repo from './repo';
import type { PlaceId } from '../shared/catalog';
import { composeDream, type DreamKind, type DreamScene, type DreamTransformation } from '../shared/dreams';
import { listHomeItems } from './home';

interface DreamDbRow {
  id: number;
  dream_key: string;
  created_at: string;
  started_at: string;
  ends_at: string;
  seed: number;
  kind: string;
  title: string;
  motifs_json: string;
  broken_rule: string;
  transformation: string;
  waking_fragment: string | null;
  fragment_applied: number;
}

function mapDream(row: DreamDbRow): DreamScene {
  let motifs: string[] = [];
  try {
    motifs = JSON.parse(row.motifs_json) as string[];
  } catch {
    motifs = [];
  }
  return {
    id: row.id,
    dreamKey: row.dream_key,
    startedAt: row.started_at,
    endsAt: row.ends_at,
    seed: row.seed,
    kind: row.kind as DreamKind,
    title: row.title,
    motifs,
    brokenRule: row.broken_rule,
    transformation: row.transformation as DreamTransformation,
    wakingFragment: row.waking_fragment,
    fragmentApplied: row.fragment_applied === 1,
    label: 'imagination',
  };
}

/** Collects up to two recognizable personal motifs from this resident's actual life. */
function gatherPersonalMotifs(db: Db, place: PlaceId | null): string[] {
  const motifs: string[] = [];
  const home = listHomeItems(db).filter((i) => i.spot !== null);
  if (home.length > 0) motifs.push(home[home.length - 1].label);

  const recentMem = db
    .prepare("SELECT text FROM memories WHERE source != 'dream' ORDER BY id DESC LIMIT 4")
    .all() as unknown as { text: string }[];
  for (const m of recentMem) {
    const snippet = m.text.replace(/^I\s+/i, '').split(/[.,;!?]/)[0]?.trim();
    if (snippet && snippet.length >= 6 && snippet.length <= 44 && !motifs.includes(snippet)) {
      motifs.push(snippet);
      break;
    }
  }
  if (motifs.length < 2 && place) {
    motifs.push(`the ${place.replace(/_/g, ' ')}`);
  }
  return motifs.slice(0, 2);
}

/**
 * Ensures one compact dream exists for this sleep act. Idempotent across restarts and
 * reconnects: multiple callers always receive the same persisted dream.
 */
export function ensureDreamForSleep(
  db: Db,
  params: {
    seed: number;
    planId: number;
    actStartMs: number;
    actEndMs: number;
    place: PlaceId | null;
    mood: string | null;
    creaturePalette?: string[];
    nowMs: number;
  },
): DreamScene {
  const dreamKey = `${params.planId}:${Math.floor(params.actStartMs)}`;
  const existing = db.prepare('SELECT * FROM dreams WHERE dream_key = ?').get(dreamKey) as DreamDbRow | undefined;
  if (existing) return mapDream(existing);

  const motifs = gatherPersonalMotifs(db, params.place);
  const draft = composeDream({
    seed: params.seed,
    planId: params.planId,
    actStartMs: params.actStartMs,
    actEndMs: params.actEndMs,
    motifs,
    place: params.place,
    mood: params.mood,
    creaturePalette: params.creaturePalette,
  });
  const ts = new Date(params.nowMs).toISOString();
  db.prepare(
    `INSERT OR IGNORE INTO dreams (
      dream_key, created_at, started_at, ends_at, seed, kind, title,
      motifs_json, broken_rule, transformation, waking_fragment, fragment_applied
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
  ).run(
    draft.dreamKey,
    ts,
    draft.startedAt,
    draft.endsAt,
    draft.seed,
    draft.kind,
    draft.title,
    JSON.stringify(draft.motifs),
    draft.brokenRule,
    draft.transformation,
    draft.wakingFragment,
  );
  const row = db.prepare('SELECT * FROM dreams WHERE dream_key = ?').get(dreamKey) as unknown as DreamDbRow;
  return mapDream(row);
}

/**
 * Applies at most one waking fragment for completed dreams that have not yet woken.
 * Always marks the resulting memory as source='dream' (imagination) so it never
 * masquerades as a witnessed fact or alters real inventory/trust.
 */
export function applyDueDreamFragments(db: Db, nowMs: number): number {
  const nowIso = new Date(nowMs).toISOString();
  const due = db
    .prepare('SELECT * FROM dreams WHERE fragment_applied = 0 AND ends_at <= ? ORDER BY id ASC')
    .all(nowIso) as unknown as DreamDbRow[];
  let applied = 0;
  for (const row of due) {
    const res = db
      .prepare('UPDATE dreams SET fragment_applied = 1 WHERE id = ? AND fragment_applied = 0')
      .run(row.id);
    if (Number(res.changes) === 0) continue;
    if (row.waking_fragment) {
      const motifs = (() => {
        try {
          return JSON.parse(row.motifs_json) as string[];
        } catch {
          return [];
        }
      })();
      const cue = motifs[0]?.toLowerCase().slice(0, 32) ?? null;
      const memIds = repo.addMemoriesWithMeta(
        db,
        [
          {
            text: `Dream fragment (imagination): ${row.waking_fragment}`,
            importance: 0.45,
            source: 'dream',
            cue,
            eventRef: `dream:${row.dream_key}`,
          },
        ],
        row.ends_at,
        'dream',
      );
      if (cue && memIds[0]) {
        repo.recordMemoryAssociation(db, cue, memIds[0], 0.5, row.ends_at);
      }
      applied += 1;
    }
  }
  return applied;
}

export function listRecentDreams(db: Db, limit = 6): DreamScene[] {
  const rows = db
    .prepare('SELECT * FROM dreams ORDER BY id DESC LIMIT ?')
    .all(Math.max(1, Math.min(20, limit))) as unknown as DreamDbRow[];
  return rows.map(mapDream);
}

export function getDreamView(db: Db, nowMs: number): { active: DreamScene | null; recent: DreamScene[] } {
  const recent = listRecentDreams(db, 6);
  const active =
    recent.find((d) => Date.parse(d.startedAt) <= nowMs && Date.parse(d.endsAt) > nowMs) ?? null;
  return { active, recent };
}
