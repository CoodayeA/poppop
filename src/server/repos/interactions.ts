import type { Db } from '../db';
import {
  BENCH_MAX_TURNS,
  REACTION_KINDS,
  type NudgeKind,
  type ReactionKind,
} from '../../shared/catalog';
import type {
  BenchSession,
  BenchTurn,
  NudgeEvent,
  ReactionCounts,
  VisitorTie,
} from '../../shared/types';
import { idOf } from './utils';

// ---------------------------------------------------------------------------
// reactions

export type ReactionTargetKind = 'artifact' | 'journal' | 'creation';

export function emptyReactionCounts(): ReactionCounts {
  return { warmth: 0, wonder: 0, quiet_nod: 0, spark: 0 };
}

export function reactionTargetKey(targetKind: ReactionTargetKind, targetId: number): string {
  return `${targetKind}:${targetId}`;
}

export function getTargetReactionCounts(
  db: Db,
  targetKind: ReactionTargetKind,
  targetId: number,
): ReactionCounts {
  const counts = emptyReactionCounts();
  const rows = db
    .prepare(
      'SELECT kind, COUNT(*) AS count FROM reactions WHERE target_kind = ? AND target_id = ? GROUP BY kind',
    )
    .all(targetKind, targetId) as { kind: string; count: number }[];
  for (const row of rows) {
    if ((REACTION_KINDS as readonly string[]).includes(row.kind)) {
      counts[row.kind as ReactionKind] = Number(row.count);
    }
  }
  return counts;
}

export function toggleReaction(
  db: Db,
  input: {
    targetKind: ReactionTargetKind;
    targetId: number;
    kind: ReactionKind;
    actorKey: string;
    ts?: string;
  },
): { active: boolean; counts: ReactionCounts } {
  const ts = input.ts ?? new Date().toISOString();
  const existing = db
    .prepare(
      'SELECT id FROM reactions WHERE target_kind = ? AND target_id = ? AND kind = ? AND actor_key = ?',
    )
    .get(input.targetKind, input.targetId, input.kind, input.actorKey) as { id: number } | undefined;

  let active: boolean;
  if (existing) {
    db.prepare('DELETE FROM reactions WHERE id = ?').run(existing.id);
    active = false;
  } else {
    db.prepare(
      'INSERT INTO reactions (ts, target_kind, target_id, kind, actor_key) VALUES (?, ?, ?, ?, ?)',
    ).run(ts, input.targetKind, input.targetId, input.kind, input.actorKey);
    active = true;
  }
  return {
    active,
    counts: getTargetReactionCounts(db, input.targetKind, input.targetId),
  };
}

export function getReactionCountsMap(db: Db): Record<string, ReactionCounts> {
  const rows = db
    .prepare('SELECT target_kind, target_id, kind, COUNT(*) AS count FROM reactions GROUP BY target_kind, target_id, kind')
    .all() as { target_kind: string; target_id: number; kind: string; count: number }[];
  const out: Record<string, ReactionCounts> = {};
  for (const row of rows) {
    if (!(REACTION_KINDS as readonly string[]).includes(row.kind)) continue;
    const key = `${row.target_kind}:${row.target_id}`;
    if (!out[key]) out[key] = emptyReactionCounts();
    out[key][row.kind as ReactionKind] = Number(row.count);
  }
  return out;
}

export function listRecentReactionSummary(db: Db, limit = 6): string[] {
  const rows = db
    .prepare(
      `SELECT target_kind, target_id, kind, COUNT(*) AS count, MAX(ts) AS latest
       FROM reactions
       GROUP BY target_kind, target_id, kind
       ORDER BY latest DESC
       LIMIT ?`,
    )
    .all(limit) as { target_kind: string; target_id: number; kind: string; count: number }[];
  return rows.map((r) => `${r.target_kind} #${r.target_id} received ${r.count}× ${r.kind.replace('_', ' ')}`);
}

// ---------------------------------------------------------------------------
// nudges

export function addNudge(
  db: Db,
  input: { kind: NudgeKind; visitorName: string | null; actorKey: string; ts?: string },
): NudgeEvent {
  const ts = input.ts ?? new Date().toISOString();
  const result = db
    .prepare('INSERT INTO nudges (ts, kind, visitor_name, actor_key) VALUES (?, ?, ?, ?)')
    .run(ts, input.kind, input.visitorName, input.actorKey);
  return {
    id: idOf(result),
    kind: input.kind,
    visitorName: input.visitorName,
    createdAt: ts,
  };
}

export function listUnseenNudges(db: Db, limit = 10, nonRippleThrough?: string): NudgeEvent[] {
  const rows = db
    .prepare(`SELECT id, ts, kind, visitor_name FROM nudges WHERE seen_at IS NULL
      ${nonRippleThrough === undefined ? '' : "AND kind != 'ripple' AND ts <= ?"} ORDER BY id ASC LIMIT ?`)
    .all(...(nonRippleThrough === undefined ? [limit] : [nonRippleThrough, limit])) as { id: number; ts: string; kind: string; visitor_name: string | null }[];
  return rows.map((r) => ({
    id: r.id,
    kind: (r.kind === 'lantern' || r.kind === 'ripple' ? r.kind : 'chime') as NudgeKind,
    visitorName: r.visitor_name,
    createdAt: r.ts,
  }));
}

export type RippleBatch = { count: number; throughId: number; throughTs: string };

export function getUnseenRippleBatch(db: Db, throughTs: string): RippleBatch {
  const row = db.prepare(`SELECT COUNT(*) AS count, COALESCE(MAX(id), 0) AS throughId FROM nudges
    WHERE kind = 'ripple' AND seen_at IS NULL AND ts <= ?`).get(throughTs) as Omit<RippleBatch, 'throughTs'>;
  return { ...row, throughTs };
}

export function markRippleBatchSeen(db: Db, batch: RippleBatch, ts: string): void {
  db.prepare(`UPDATE nudges SET seen_at = ?
    WHERE kind = 'ripple' AND seen_at IS NULL AND id <= ? AND ts <= ?`).run(ts, batch.throughId, batch.throughTs);
}

export function markNudgesSeen(db: Db, ids: number[], ts = new Date().toISOString()): void {
  const update = db.prepare('UPDATE nudges SET seen_at = ? WHERE id = ? AND seen_at IS NULL');
  for (const id of ids) update.run(ts, id);
}

// ---------------------------------------------------------------------------
// visitor ties

export function touchVisitorTie(
  db: Db,
  input: {
    actorKey: string;
    displayName: string;
    isCaretaker?: boolean;
    affinityNote?: string;
    ts?: string;
  },
): void {
  const ts = input.ts ?? new Date().toISOString();
  const cleanName = input.displayName.trim().slice(0, 32) || 'a visitor';
  const note = input.affinityNote?.trim().slice(0, 200) ?? '';
  db.prepare(
    `INSERT INTO visitor_ties (actor_key, display_name, is_caretaker, interactions_count, affinity_note, last_seen_at)
     VALUES (?, ?, ?, 1, ?, ?)
     ON CONFLICT(actor_key) DO UPDATE SET
       display_name = CASE WHEN excluded.display_name != 'a visitor' THEN excluded.display_name ELSE visitor_ties.display_name END,
       is_caretaker = MAX(visitor_ties.is_caretaker, excluded.is_caretaker),
       interactions_count = visitor_ties.interactions_count + 1,
       affinity_note = CASE WHEN excluded.affinity_note != '' THEN excluded.affinity_note ELSE visitor_ties.affinity_note END,
       last_seen_at = excluded.last_seen_at`,
  ).run(input.actorKey, cleanName, input.isCaretaker ? 1 : 0, note, ts);
}

export function listTopVisitorTies(db: Db, limit = 8): VisitorTie[] {
  const rows = db
    .prepare(
      'SELECT * FROM visitor_ties ORDER BY is_caretaker DESC, interactions_count DESC, last_seen_at DESC LIMIT ?',
    )
    .all(limit) as {
    actor_key: string;
    display_name: string;
    is_caretaker: number;
    interactions_count: number;
    affinity_note: string;
    last_seen_at: string;
  }[];
  return rows.map((r) => ({
    actorKey: r.actor_key,
    displayName: r.display_name,
    isCaretaker: r.is_caretaker === 1,
    interactionsCount: r.interactions_count,
    affinityNote: r.affinity_note,
    lastSeenAt: r.last_seen_at,
  }));
}

export function getVisitorTie(db: Db, actorKey: string): VisitorTie | null {
  const r = db
    .prepare('SELECT * FROM visitor_ties WHERE actor_key = ?')
    .get(actorKey) as
    | {
        actor_key: string;
        display_name: string;
        is_caretaker: number;
        interactions_count: number;
        affinity_note: string;
        last_seen_at: string;
      }
    | undefined;
  if (!r) return null;
  return {
    actorKey: r.actor_key,
    displayName: r.display_name,
    isCaretaker: r.is_caretaker === 1,
    interactionsCount: r.interactions_count,
    affinityNote: r.affinity_note,
    lastSeenAt: r.last_seen_at,
  };
}

// ---------------------------------------------------------------------------
// bench sessions

export interface BenchSessionRecord extends BenchSession {
  actorKey: string;
}

type BenchDbRow = {
  id: number;
  started_at: string;
  ended_at: string | null;
  visitor_name: string | null;
  actor_key: string;
  status: string;
  turns_json: string;
  summary: string | null;
};

function mapBenchRow(row: BenchDbRow): BenchSessionRecord {
  let turns: BenchTurn[] = [];
  try {
    turns = JSON.parse(row.turns_json) as BenchTurn[];
  } catch {
    turns = [];
  }
  return {
    id: row.id,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    visitorName: row.visitor_name,
    actorKey: row.actor_key,
    status: row.status === 'ended' ? 'ended' : 'active',
    turns,
    summary: row.summary,
    maxTurns: BENCH_MAX_TURNS,
  };
}

export function toPublicBenchSession(record: BenchSessionRecord | null): BenchSession | null {
  if (!record) return null;
  return {
    id: record.id,
    startedAt: record.startedAt,
    endedAt: record.endedAt,
    visitorName: record.visitorName,
    status: record.status,
    turns: record.turns,
    summary: record.summary,
    maxTurns: record.maxTurns,
  };
}

export function createBenchSession(
  db: Db,
  input: { visitorName: string | null; actorKey: string; ts?: string },
): BenchSessionRecord {
  const ts = input.ts ?? new Date().toISOString();
  const result = db
    .prepare(
      "INSERT INTO bench_sessions (started_at, visitor_name, actor_key, status, turns_json) VALUES (?, ?, ?, 'active', '[]')",
    )
    .run(ts, input.visitorName, input.actorKey);
  return getBenchSession(db, idOf(result))!;
}

export function getBenchSession(db: Db, id: number): BenchSessionRecord | null {
  const row = db.prepare('SELECT * FROM bench_sessions WHERE id = ?').get(id) as BenchDbRow | undefined;
  return row ? mapBenchRow(row) : null;
}

export function getActiveBenchSession(db: Db): BenchSessionRecord | null {
  const row = db
    .prepare("SELECT * FROM bench_sessions WHERE status = 'active' ORDER BY id DESC LIMIT 1")
    .get() as BenchDbRow | undefined;
  return row ? mapBenchRow(row) : null;
}

export function getLastEndedBenchSession(db: Db): BenchSessionRecord | null {
  const row = db
    .prepare("SELECT * FROM bench_sessions WHERE status = 'ended' ORDER BY id DESC LIMIT 1")
    .get() as BenchDbRow | undefined;
  return row ? mapBenchRow(row) : null;
}

export function saveBenchTurns(db: Db, id: number, turns: BenchTurn[]): BenchSessionRecord | null {
  db.prepare('UPDATE bench_sessions SET turns_json = ? WHERE id = ?').run(JSON.stringify(turns), id);
  return getBenchSession(db, id);
}

export function endBenchSessionRecord(
  db: Db,
  id: number,
  summary: string | null,
  ts = new Date().toISOString(),
): BenchSessionRecord | null {
  db.prepare("UPDATE bench_sessions SET status = 'ended', ended_at = ?, summary = ? WHERE id = ?").run(
    ts,
    summary,
    id,
  );
  return getBenchSession(db, id);
}
