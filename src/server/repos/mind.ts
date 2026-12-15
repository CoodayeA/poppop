import type { Db } from '../db';
import type {
  Artifact,
  JournalEntry,
  MemoryDraft,
  Project,
  ReplyDraft,
  ResolvedAct,
  ResponseRecord,
  Thought,
  WakeResponse,
  WorldStatus,
} from '../../shared/types';
import { idOf } from './utils';

// ---------------------------------------------------------------------------
// memories

export interface MemoryRow {
  id: number;
  ts: string;
  text: string;
  importance: number;
  kind: string;
  lastRecalledAt: string | null;
  source?: string;
  cue?: string | null;
  entityRef?: string | null;
  eventRef?: string | null;
}

type MemoryDbRow = {
  id: number;
  ts: string;
  text: string;
  importance: number;
  kind: string;
  last_recalled_at: string | null;
  source?: string;
  cue?: string | null;
  entity_ref?: string | null;
  event_ref?: string | null;
};

function mapMemory(r: MemoryDbRow): MemoryRow {
  return {
    id: r.id,
    ts: r.ts,
    text: r.text,
    importance: r.importance,
    kind: r.kind,
    lastRecalledAt: r.last_recalled_at,
    source: r.source ?? 'experience',
    cue: r.cue ?? null,
    entityRef: r.entity_ref ?? null,
    eventRef: r.event_ref ?? null,
  };
}

export function listMemories(db: Db): MemoryRow[] {
  const rows = db
    .prepare('SELECT id, ts, text, importance, kind, last_recalled_at, source, cue, entity_ref, event_ref FROM memories')
    .all() as unknown as MemoryDbRow[];
  return rows.map(mapMemory);
}

/**
 * Loads a bounded candidate pool of memories (most recent + highest importance)
 * so wake context assembly remains O(1) as the database grows over months.
 */
export function listBoundedMemories(db: Db, recentLimit = 200, importantLimit = 200): MemoryRow[] {
  const recent = db
    .prepare('SELECT id, ts, text, importance, kind, last_recalled_at, source, cue, entity_ref, event_ref FROM memories ORDER BY id DESC LIMIT ?')
    .all(Math.max(1, recentLimit)) as unknown as MemoryDbRow[];
  const important = db
    .prepare('SELECT id, ts, text, importance, kind, last_recalled_at, source, cue, entity_ref, event_ref FROM memories ORDER BY importance DESC, id DESC LIMIT ?')
    .all(Math.max(1, importantLimit)) as unknown as MemoryDbRow[];
  const byId = new Map<number, MemoryRow>();
  for (const r of recent) byId.set(r.id, mapMemory(r));
  for (const r of important) {
    if (!byId.has(r.id)) byId.set(r.id, mapMemory(r));
  }
  return [...byId.values()];
}

export function addMemories(
  db: Db,
  drafts: MemoryDraft[],
  ts = new Date().toISOString(),
  kind = 'experience',
): void {
  const insert = db.prepare('INSERT INTO memories (ts, text, importance, kind, source) VALUES (?, ?, ?, ?, ?)');
  for (const draft of drafts) {
    const text = draft.text.trim();
    if (!text) continue;
    insert.run(ts, text.slice(0, 400), Math.min(1, Math.max(0, draft.importance)), kind, kind === 'dream' ? 'dream' : 'experience');
  }
}

export interface MemoryMetaDraft extends MemoryDraft {
  source?: string;
  cue?: string | null;
  entityRef?: string | null;
  eventRef?: string | null;
}

export function addMemoriesWithMeta(
  db: Db,
  drafts: MemoryMetaDraft[],
  ts = new Date().toISOString(),
  kind = 'experience',
): number[] {
  const insert = db.prepare(
    'INSERT INTO memories (ts, text, importance, kind, source, cue, entity_ref, event_ref) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  );
  const ids: number[] = [];
  for (const draft of drafts) {
    const text = draft.text.trim();
    if (!text) continue;
    const res = insert.run(
      ts,
      text.slice(0, 400),
      Math.min(1, Math.max(0, draft.importance)),
      kind,
      draft.source ?? (kind === 'dream' ? 'dream' : 'experience'),
      draft.cue ? draft.cue.toLowerCase().trim().slice(0, 48) : null,
      draft.entityRef ? draft.entityRef.slice(0, 64) : null,
      draft.eventRef ? draft.eventRef.slice(0, 80) : null,
    );
    ids.push(idOf(res));
  }
  return ids;
}

export function recordMemoryAssociation(
  db: Db,
  cue: string,
  memoryId: number,
  strength = 0.6,
  ts = new Date().toISOString(),
): void {
  const cleanCue = cue.toLowerCase().trim().slice(0, 48);
  if (!cleanCue) return;
  const clamped = Math.max(0.05, Math.min(1, strength));
  db.prepare(
    `INSERT INTO memory_associations (cue, memory_id, strength, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(cue, memory_id) DO UPDATE SET
       strength = MIN(1.0, MAX(0.05, excluded.strength)),
       updated_at = excluded.updated_at`,
  ).run(cleanCue, memoryId, clamped, ts);
}

/** Finds up to `limit` memories associated with any of the active cues. */
export function findCueMemories(db: Db, cues: string[], excludeIds: number[] = [], limit = 2): MemoryRow[] {
  const cleaned = [...new Set(cues.map((c) => c.toLowerCase().trim().slice(0, 48)).filter(Boolean))];
  if (cleaned.length === 0) return [];
  const excluded = new Set(excludeIds);
  const placeholders = cleaned.map(() => '?').join(', ');
  const rows = db
    .prepare(
      `SELECT m.id, m.ts, m.text, m.importance, m.kind, m.last_recalled_at, m.source, m.cue, m.entity_ref, m.event_ref,
              MAX(a.strength) AS assoc_strength
       FROM memory_associations a
       JOIN memories m ON m.id = a.memory_id
       WHERE a.cue IN (${placeholders})
       GROUP BY m.id
       ORDER BY assoc_strength DESC, m.id DESC
       LIMIT ?`,
    )
    .all(...cleaned, Math.max(1, limit + excluded.size)) as unknown as MemoryDbRow[];
  const out: MemoryRow[] = [];
  for (const r of rows) {
    if (excluded.has(r.id)) continue;
    out.push(mapMemory(r));
    if (out.length >= limit) break;
  }
  return out;
}

export function markMemoriesRecalled(db: Db, ids: number[], ts = new Date().toISOString()): void {
  const update = db.prepare('UPDATE memories SET last_recalled_at = ? WHERE id = ?');
  for (const id of ids) update.run(ts, id);
}

// ---------------------------------------------------------------------------
// events

export interface EventRow {
  id: number;
  ts: string;
  kind: string;
  summary: string;
  data: unknown;
  source: string;
}

export function addEvent(
  db: Db,
  event: { kind: string; summary: string; data?: unknown; source?: string; ts?: string },
): number {
  const ts = event.ts ?? new Date().toISOString();
  const result = db
    .prepare('INSERT INTO events (ts, kind, summary, data_json, source) VALUES (?, ?, ?, ?, ?)')
    .run(ts, event.kind, event.summary, JSON.stringify(event.data ?? {}), event.source ?? 'world');
  return idOf(result);
}

export function listRecentEvents(db: Db, limit = 30): EventRow[] {
  const rows = db
    .prepare('SELECT id, ts, kind, summary, data_json, source FROM events ORDER BY id DESC LIMIT ?')
    .all(limit) as unknown as {
    id: number;
    ts: string;
    kind: string;
    summary: string;
    data_json: string;
    source: string;
  }[];
  return rows.reverse().map((r) => ({
    id: r.id,
    ts: r.ts,
    kind: r.kind,
    summary: r.summary,
    data: JSON.parse(r.data_json) as unknown,
    source: r.source,
  }));
}

export function countEventsSince(db: Db, kind: string, sinceIso: string): number {
  const row = db
    .prepare('SELECT COUNT(*) AS count FROM events WHERE kind = ? AND ts >= ?')
    .get(kind, sinceIso) as { count: number };
  return Number(row.count);
}

// ---------------------------------------------------------------------------
// thoughts & journal

export function addThought(
  db: Db,
  thought: { body: string; planId?: number | null; ts?: string },
): Thought {
  const ts = thought.ts ?? new Date().toISOString();
  const result = db
    .prepare('INSERT INTO thoughts (ts, plan_id, body) VALUES (?, ?, ?)')
    .run(ts, thought.planId ?? null, thought.body.slice(0, 400));
  return { id: idOf(result), createdAt: ts, body: thought.body.slice(0, 400), planId: thought.planId ?? null };
}

export function listThoughts(db: Db, limit = 60): Thought[] {
  const rows = db
    .prepare('SELECT id, ts, plan_id, body FROM thoughts ORDER BY id DESC LIMIT ?')
    .all(limit) as unknown as { id: number; ts: string; plan_id: number | null; body: string }[];
  return rows.map((r) => ({ id: r.id, createdAt: r.ts, body: r.body, planId: r.plan_id }));
}

export function getLastThought(db: Db): Thought | null {
  const row = db.prepare('SELECT id, ts, plan_id, body FROM thoughts ORDER BY id DESC LIMIT 1').get() as
    | { id: number; ts: string; plan_id: number | null; body: string }
    | undefined;
  return row ? { id: row.id, createdAt: row.ts, body: row.body, planId: row.plan_id } : null;
}

export function addJournal(
  db: Db,
  entry: {
    title: string;
    body: string;
    mood?: string | null;
    noteId?: number | null;
    offeringId?: number | null;
    ts?: string;
  },
): JournalEntry {
  const ts = entry.ts ?? new Date().toISOString();
  const result = db
    .prepare(
      'INSERT INTO journal_entries (ts, title, body, mood, note_id, offering_id) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .run(ts, entry.title.slice(0, 120), entry.body.slice(0, 1400), entry.mood ?? null, entry.noteId ?? null, entry.offeringId ?? null);
  return {
    id: idOf(result),
    createdAt: ts,
    title: entry.title.slice(0, 120),
    body: entry.body.slice(0, 1400),
    mood: entry.mood ?? null,
    noteId: entry.noteId ?? null,
    offeringId: entry.offeringId ?? null,
  };
}

export function listJournal(db: Db, limit = 100): JournalEntry[] {
  const rows = db
    .prepare('SELECT id, ts, title, body, mood, note_id, offering_id FROM journal_entries ORDER BY id DESC LIMIT ?')
    .all(limit) as unknown as {
    id: number;
    ts: string;
    title: string;
    body: string;
    mood: string | null;
    note_id: number | null;
    offering_id: number | null;
  }[];
  return rows.map((r) => ({
    id: r.id,
    createdAt: r.ts,
    title: r.title,
    body: r.body,
    mood: r.mood,
    noteId: r.note_id,
    offeringId: r.offering_id,
  }));
}

// ---------------------------------------------------------------------------
// plans & usage

export interface PlanRecord {
  id: number;
  ts: string;
  trigger: string;
  model: string;
  thinkingEffort: string | null;
  inputTokens: number;
  outputTokens: number;
  output: WakeResponse | null;
  resolved: ResolvedAct[] | null;
  validation: string | null;
  startedAt: string | null;
  endsAt: string | null;
}

type PlanRow = {
  id: number;
  ts: string;
  trigger: string;
  model: string;
  thinking_effort: string | null;
  input_tokens: number;
  output_tokens: number;
  output_json: string | null;
  resolved_json: string | null;
  validation: string | null;
  started_at: string | null;
  ends_at: string | null;
};

function mapPlan(row: PlanRow): PlanRecord {
  return {
    id: row.id,
    ts: row.ts,
    trigger: row.trigger,
    model: row.model,
    thinkingEffort: row.thinking_effort,
    inputTokens: row.input_tokens,
    outputTokens: row.output_tokens,
    output: row.output_json ? (JSON.parse(row.output_json) as WakeResponse) : null,
    resolved: row.resolved_json ? (JSON.parse(row.resolved_json) as ResolvedAct[]) : null,
    validation: row.validation,
    startedAt: row.started_at,
    endsAt: row.ends_at,
  };
}

export function createPlan(
  db: Db,
  input: {
    trigger: string;
    model: string;
    thinkingEffort: string | null;
    inputTokens: number;
    outputTokens: number;
    output: WakeResponse | null;
    resolved: ResolvedAct[];
    validation?: string | null;
    startedAt: string;
    endsAt: string;
    ts?: string;
  },
): PlanRecord {
  const ts = input.ts ?? new Date().toISOString();
  const result = db
    .prepare(
      `INSERT INTO plans (ts, trigger, model, thinking_effort, input_tokens, output_tokens, output_json, resolved_json, validation, started_at, ends_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      ts,
      input.trigger,
      input.model,
      input.thinkingEffort,
      input.inputTokens,
      input.outputTokens,
      input.output ? JSON.stringify(input.output) : null,
      JSON.stringify(input.resolved),
      input.validation ?? null,
      input.startedAt,
      input.endsAt,
    );
  const id = idOf(result);
  const row = db.prepare('SELECT * FROM plans WHERE id = ?').get(id) as PlanRow;
  return mapPlan(row);
}

export function getLatestPlan(db: Db): PlanRecord | null {
  const row = db.prepare('SELECT * FROM plans ORDER BY id DESC LIMIT 1').get() as PlanRow | undefined;
  return row ? mapPlan(row) : null;
}

export function getActivePlan(db: Db, nowIso = new Date().toISOString()): PlanRecord | null {
  const row = db
    .prepare('SELECT * FROM plans WHERE started_at <= ? AND ends_at > ? ORDER BY id DESC LIMIT 1')
    .get(nowIso, nowIso) as PlanRow | undefined;
  return row ? mapPlan(row) : null;
}

export function addUsage(
  db: Db,
  input: { kind: string; model: string; inputTokens: number; outputTokens: number; ts?: string },
): void {
  db.prepare('INSERT INTO usage (ts, kind, model, input_tokens, output_tokens) VALUES (?, ?, ?, ?, ?)').run(
    input.ts ?? new Date().toISOString(),
    input.kind,
    input.model,
    Math.max(0, Math.round(input.inputTokens)),
    Math.max(0, Math.round(input.outputTokens)),
  );
}

export function usageSince(db: Db, sinceIso: string): { ts: string; inputTokens: number; outputTokens: number; kind: string }[] {
  const rows = db
    .prepare('SELECT ts, input_tokens, output_tokens, kind FROM usage WHERE ts >= ? ORDER BY ts ASC')
    .all(sinceIso) as unknown as { ts: string; input_tokens: number; output_tokens: number; kind: string }[];
  return rows.map((r) => ({ ts: r.ts, inputTokens: r.input_tokens, outputTokens: r.output_tokens, kind: r.kind }));
}

/** Keeps operational log tables bounded over long-running deployments while preserving journal/memories/beliefs/art. */
export function pruneHistory(
  db: Db,
  opts: {
    keepEvents?: number;
    keepThoughts?: number;
    keepPlans?: number;
    usageRetentionDays?: number;
    now?: Date;
  } = {},
): void {
  const keepEvents = opts.keepEvents ?? 2000;
  const keepThoughts = opts.keepThoughts ?? 500;
  const keepPlans = opts.keepPlans ?? 200;
  const usageDays = opts.usageRetentionDays ?? 90;
  const now = opts.now ?? new Date();
  const usageCutoff = new Date(now.getTime() - usageDays * 86_400_000).toISOString();

  db.prepare('DELETE FROM events WHERE id <= (SELECT COALESCE(MAX(id), 0) - ? FROM events)').run(keepEvents);
  db.prepare('DELETE FROM thoughts WHERE id <= (SELECT COALESCE(MAX(id), 0) - ? FROM thoughts)').run(keepThoughts);
  db.prepare('DELETE FROM plans WHERE id <= (SELECT COALESCE(MAX(id), 0) - ? FROM plans)').run(keepPlans);
  db.prepare('DELETE FROM usage WHERE ts < ?').run(usageCutoff);
}

export interface AppliedWake {
  planId: number;
  thought: Thought;
  journalEntries: JournalEntry[];
  artifacts: Artifact[];
  projects: Project[];
  responses: ResponseRecord[];
  memoriesAdded: number;
  replies: ReplyDraft[];
  status: WorldStatus;
}
