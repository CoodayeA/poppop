import type { Db } from './db';
import {
  MAX_ACTIVE_PROJECTS,
  PROJECT_KINDS,
  type CreationKind,
  type OfferingId,
  type SkillId,
  type PlaceId,
  type ProjectKind,
} from '../shared/catalog';
import type {
  Artifact,
  Belief,
  Creation,
  CreationAnchor,
  LibraryEntry,
  ObjectCreationSpec,
  BodySpec,
  CreatureRecord,
  Identity,
  JournalEntry,
  MemoryDraft,
  Note,
  Offering,
  PaintingSpec,
  Project,
  ProjectDraft,
  ReflectionResponse,
  ReplyDraft,
  ResolvedAct,
  ResponseRecord,
  Thought,
  WakeResponse,
  WorldStatus,
} from '../shared/types';

function idOf(result: { lastInsertRowid: number | bigint }): number {
  return Number(result.lastInsertRowid);
}

// ---------------------------------------------------------------------------
// meta

export function getMeta(db: Db, key: string): string | null {
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  return row ? row.value : null;
}

export function setMeta(db: Db, key: string, value: string): void {
  db.prepare(
    'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  ).run(key, value);
}

export function getMood(db: Db): string | null {
  return getMeta(db, 'mood');
}

export function setMood(db: Db, mood: string | null): void {
  if (mood === null) {
    db.prepare('DELETE FROM meta WHERE key = ?').run('mood');
  } else {
    setMeta(db, 'mood', mood);
  }
}

// ---------------------------------------------------------------------------
// creature & profile

type CreatureRow = {
  id: number;
  name: string;
  species: string;
  body_json: string;
  palette_json: string;
  traits_json: string;
  longing: string;
  fear: string;
  favorite_place: string;
  birth_note: string;
  created_at: string;
};

function mapCreature(row: CreatureRow): CreatureRecord {
  return {
    id: row.id,
    name: row.name,
    species: row.species,
    body: JSON.parse(row.body_json) as BodySpec,
    palette: JSON.parse(row.palette_json) as string[],
    traits: JSON.parse(row.traits_json) as string[],
    longing: row.longing,
    fear: row.fear,
    favoritePlace: row.favorite_place as PlaceId,
    birthNote: row.birth_note,
    createdAt: row.created_at,
  };
}

export function getCreature(db: Db): CreatureRecord | null {
  const row = db.prepare('SELECT * FROM creature WHERE id = 1').get() as CreatureRow | undefined;
  return row ? mapCreature(row) : null;
}

export function saveCreature(db: Db, identity: Identity, ts = new Date().toISOString()): CreatureRecord {
  db.prepare(
    `INSERT INTO creature (id, name, species, body_json, palette_json, traits_json, longing, fear, favorite_place, birth_note, created_at)
     VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       species = excluded.species,
       body_json = excluded.body_json,
       palette_json = excluded.palette_json,
       traits_json = excluded.traits_json,
       longing = excluded.longing,
       fear = excluded.fear,
       favorite_place = excluded.favorite_place,
       birth_note = excluded.birth_note`,
  ).run(
    identity.name,
    identity.species,
    JSON.stringify(identity.body),
    JSON.stringify(identity.palette),
    JSON.stringify(identity.traits),
    identity.longing,
    identity.fear,
    identity.favorite_place,
    identity.birth_note,
    ts,
  );
  const creature = getCreature(db);
  if (!creature) throw new Error('Failed to save creature');
  return creature;
}

export function getProfile(db: Db): { selfStory: string; updatedAt: string } | null {
  const row = db.prepare('SELECT self_story, updated_at FROM creature_profile WHERE id = 1').get() as
    | { self_story: string; updated_at: string }
    | undefined;
  return row ? { selfStory: row.self_story, updatedAt: row.updated_at } : null;
}

export function saveProfile(db: Db, selfStory: string, ts = new Date().toISOString()): void {
  db.prepare(
    `INSERT INTO creature_profile (id, self_story, updated_at) VALUES (1, ?, ?)
     ON CONFLICT(id) DO UPDATE SET self_story = excluded.self_story, updated_at = excluded.updated_at`,
  ).run(selfStory, ts);
}

export function getBeliefs(db: Db): Belief[] {
  const rows = db.prepare('SELECT id, text, confidence FROM beliefs ORDER BY confidence DESC, id ASC').all() as unknown as {
    id: number;
    text: string;
    confidence: number;
  }[];
  return rows.map((r) => ({ id: r.id, text: r.text, confidence: r.confidence }));
}

export function replaceBeliefs(
  db: Db,
  beliefs: { text: string; confidence: number }[],
  ts = new Date().toISOString(),
): void {
  db.prepare('DELETE FROM beliefs').run();
  const insert = db.prepare('INSERT INTO beliefs (text, confidence, updated_at) VALUES (?, ?, ?)');
  for (const belief of beliefs.slice(0, 16)) {
    insert.run(belief.text.slice(0, 240), Math.min(1, Math.max(0, belief.confidence)), ts);
  }
}

export function applyReflection(db: Db, reflection: ReflectionResponse, ts = new Date().toISOString()): void {
  replaceBeliefs(db, reflection.beliefs, ts);
  saveProfile(db, reflection.self_story.slice(0, 2000), ts);
}

// ---------------------------------------------------------------------------
// memories

export interface MemoryRow {
  id: number;
  ts: string;
  text: string;
  importance: number;
  kind: string;
  lastRecalledAt: string | null;
}

export function listMemories(db: Db): MemoryRow[] {
  const rows = db.prepare('SELECT id, ts, text, importance, kind, last_recalled_at FROM memories').all() as unknown as {
    id: number;
    ts: string;
    text: string;
    importance: number;
    kind: string;
    last_recalled_at: string | null;
  }[];
  return rows.map((r) => ({
    id: r.id,
    ts: r.ts,
    text: r.text,
    importance: r.importance,
    kind: r.kind,
    lastRecalledAt: r.last_recalled_at,
  }));
}

export function addMemories(
  db: Db,
  drafts: MemoryDraft[],
  ts = new Date().toISOString(),
  kind = 'experience',
): void {
  const insert = db.prepare('INSERT INTO memories (ts, text, importance, kind) VALUES (?, ?, ?, ?)');
  for (const draft of drafts) {
    const text = draft.text.trim();
    if (!text) continue;
    insert.run(ts, text.slice(0, 400), Math.min(1, Math.max(0, draft.importance)), kind);
  }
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
// notes, offerings, responses

type NoteRow = { id: number; ts: string; visitor_name: string | null; body: string; seen_at: string | null };
type OfferingRow = {
  id: number;
  ts: string;
  visitor_name: string | null;
  item: string;
  body: string | null;
  seen_at: string | null;
};

function mapNote(row: NoteRow): Note {
  return { id: row.id, createdAt: row.ts, visitorName: row.visitor_name, body: row.body };
}
function mapOffering(row: OfferingRow): Offering {
  return {
    id: row.id,
    createdAt: row.ts,
    visitorName: row.visitor_name,
    item: row.item as OfferingId,
    body: row.body,
  };
}

export function addNote(
  db: Db,
  input: { visitorName: string | null; body: string; ipHash: string; ts?: string },
): Note {
  const ts = input.ts ?? new Date().toISOString();
  const result = db
    .prepare('INSERT INTO notes (ts, visitor_name, body, ip_hash) VALUES (?, ?, ?, ?)')
    .run(ts, input.visitorName, input.body, input.ipHash);
  return { id: idOf(result), createdAt: ts, visitorName: input.visitorName, body: input.body };
}

export function getNote(db: Db, id: number): Note | null {
  const row = db.prepare('SELECT id, ts, visitor_name, body, seen_at FROM notes WHERE id = ?').get(id) as
    | NoteRow
    | undefined;
  return row ? mapNote(row) : null;
}

export function listNotes(db: Db, limit = 300): Note[] {
  const rows = db
    .prepare('SELECT id, ts, visitor_name, body, seen_at FROM notes ORDER BY id ASC LIMIT ?')
    .all(limit) as unknown as NoteRow[];
  return rows.map(mapNote);
}

export function unseenNotes(db: Db, limit = 30): Note[] {
  const rows = db
    .prepare(
      'SELECT id, ts, visitor_name, body, seen_at FROM notes WHERE seen_at IS NULL ORDER BY id ASC LIMIT ?',
    )
    .all(limit) as unknown as NoteRow[];
  return rows.map(mapNote);
}

export function markNotesSeen(db: Db, ids: number[], ts = new Date().toISOString()): void {
  const update = db.prepare('UPDATE notes SET seen_at = ? WHERE id = ? AND seen_at IS NULL');
  for (const id of ids) update.run(ts, id);
}

export function addOffering(
  db: Db,
  input: {
    visitorName: string | null;
    item: OfferingId;
    body: string | null;
    ipHash: string;
    ts?: string;
  },
): Offering {
  const ts = input.ts ?? new Date().toISOString();
  const result = db
    .prepare('INSERT INTO offerings (ts, visitor_name, item, body, ip_hash) VALUES (?, ?, ?, ?, ?)')
    .run(ts, input.visitorName, input.item, input.body, input.ipHash);
  return {
    id: idOf(result),
    createdAt: ts,
    visitorName: input.visitorName,
    item: input.item,
    body: input.body,
  };
}

export function getOffering(db: Db, id: number): Offering | null {
  const row = db.prepare('SELECT * FROM offerings WHERE id = ?').get(id) as OfferingRow | undefined;
  return row ? mapOffering(row) : null;
}

export function listOfferings(db: Db, limit = 300): Offering[] {
  const rows = db
    .prepare('SELECT id, ts, visitor_name, item, body, seen_at FROM offerings ORDER BY id ASC LIMIT ?')
    .all(limit) as unknown as OfferingRow[];
  return rows.map(mapOffering);
}

export function unseenOfferings(db: Db, limit = 30): Offering[] {
  const rows = db
    .prepare(
      'SELECT id, ts, visitor_name, item, body, seen_at FROM offerings WHERE seen_at IS NULL ORDER BY id ASC LIMIT ?',
    )
    .all(limit) as unknown as OfferingRow[];
  return rows.map(mapOffering);
}

export function markOfferingsSeen(db: Db, ids: number[], ts = new Date().toISOString()): void {
  const update = db.prepare('UPDATE offerings SET seen_at = ? WHERE id = ? AND seen_at IS NULL');
  for (const id of ids) update.run(ts, id);
}

export function addResponse(
  db: Db,
  input: { noteId: number | null; offeringId: number | null; body: string; ts?: string },
): ResponseRecord {
  const ts = input.ts ?? new Date().toISOString();
  const result = db
    .prepare('INSERT INTO responses (ts, note_id, offering_id, body) VALUES (?, ?, ?, ?)')
    .run(ts, input.noteId, input.offeringId, input.body.slice(0, 600));
  return {
    id: idOf(result),
    createdAt: ts,
    noteId: input.noteId,
    offeringId: input.offeringId,
    body: input.body.slice(0, 600),
  };
}

export function listResponses(db: Db, limit = 300): ResponseRecord[] {
  const rows = db
    .prepare('SELECT id, ts, note_id, offering_id, body FROM responses ORDER BY id ASC LIMIT ?')
    .all(limit) as unknown as {
    id: number;
    ts: string;
    note_id: number | null;
    offering_id: number | null;
    body: string;
  }[];
  return rows.map((r) => ({
    id: r.id,
    createdAt: r.ts,
    noteId: r.note_id,
    offeringId: r.offering_id,
    body: r.body,
  }));
}

// ---------------------------------------------------------------------------
// projects

type ProjectRow = {
  id: number;
  title: string;
  intention: string;
  kind: string;
  stages_json: string;
  current_stage: number;
  status: string;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
};

function mapProject(row: ProjectRow): Project {
  return {
    id: row.id,
    title: row.title,
    intention: row.intention,
    kind: row.kind as ProjectKind,
    stages: JSON.parse(row.stages_json) as string[],
    currentStage: row.current_stage,
    status: row.status as Project['status'],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
  };
}

export function listProjects(db: Db, limit = 100): Project[] {
  const rows = db
    .prepare(
      "SELECT * FROM projects ORDER BY CASE status WHEN 'active' THEN 0 ELSE 1 END, CASE status WHEN 'active' THEN created_at END ASC, updated_at DESC LIMIT ?",
    )
    .all(limit) as unknown as ProjectRow[];
  return rows.map(mapProject);
}

export function getProject(db: Db, id: number): Project | null {
  const row = db.prepare('SELECT * FROM projects WHERE id = ?').get(id) as ProjectRow | undefined;
  return row ? mapProject(row) : null;
}

export function listActiveProjects(db: Db): Project[] {
  const rows = db.prepare("SELECT * FROM projects WHERE status = 'active' ORDER BY created_at ASC").all() as unknown as ProjectRow[];
  return rows.map(mapProject);
}

export function createProject(db: Db, draft: ProjectDraft, ts = new Date().toISOString()): Project | null {
  if (draft.action !== 'start') return null;
  const active = listActiveProjects(db);
  if (active.length >= MAX_ACTIVE_PROJECTS) return null;
  const kindInfo = PROJECT_KINDS[draft.kind];
  if (!kindInfo) return null;
  const stages = draft.stages
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, kindInfo.maxStages);
  while (stages.length < kindInfo.minStages) stages.push(`Stage ${stages.length + 1}`);
  const result = db
    .prepare(
      'INSERT INTO projects (title, intention, kind, stages_json, current_stage, status, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?, ?)',
    )
    .run(draft.title.slice(0, 80), draft.intention.slice(0, 300), draft.kind, JSON.stringify(stages), 'active', ts, ts);
  const id = idOf(result);
  return getProject(db, id);
}

export function advanceProject(db: Db, id: number, ts = new Date().toISOString()): Project | null {
  const project = getProject(db, id);
  if (!project || project.status !== 'active') return null;
  const next = project.currentStage + 1;
  const completed = next >= project.stages.length;
  db.prepare(
    'UPDATE projects SET current_stage = ?, status = ?, updated_at = ?, completed_at = ? WHERE id = ?',
  ).run(next, completed ? 'completed' : 'active', ts, completed ? ts : null, id);
  return getProject(db, id);
}

export function abandonProject(db: Db, id: number, ts = new Date().toISOString()): Project | null {
  const project = getProject(db, id);
  if (!project || project.status !== 'active') return null;
  db.prepare("UPDATE projects SET status = 'abandoned', updated_at = ? WHERE id = ?").run(ts, id);
  return getProject(db, id);
}

// ---------------------------------------------------------------------------
// artifacts

type ArtifactRow = {
  id: number;
  kind: string;
  title: string;
  caption: string;
  spec_json: string;
  created_at: string;
};

function mapArtifact(row: ArtifactRow): Artifact {
  return {
    id: row.id,
    kind: 'painting',
    title: row.title,
    caption: row.caption,
    spec: JSON.parse(row.spec_json) as PaintingSpec,
    createdAt: row.created_at,
    imageUrl: `/api/artifacts/${row.id}/image.svg`,
  };
}

export function addArtifact(
  db: Db,
  input: { title: string; caption: string; spec: PaintingSpec; ts?: string; projectId?: number | null },
): Artifact {
  const ts = input.ts ?? new Date().toISOString();
  const result = db
    .prepare(
      "INSERT INTO artifacts (kind, title, caption, spec_json, created_at, project_id) VALUES ('painting', ?, ?, ?, ?, ?)",
    )
    .run(input.title.slice(0, 100), input.caption.slice(0, 400), JSON.stringify(input.spec), ts, input.projectId ?? null);
  const id = idOf(result);
  const artifact = getArtifact(db, id);
  if (!artifact) throw new Error('Failed to create artifact');
  return artifact;
}

export function getArtifact(db: Db, id: number): Artifact | null {
  const row = db.prepare('SELECT id, kind, title, caption, spec_json, created_at FROM artifacts WHERE id = ?').get(id) as
    | ArtifactRow
    | undefined;
  return row ? mapArtifact(row) : null;
}

export function listArtifacts(db: Db, limit = 100): Artifact[] {
  const rows = db
    .prepare('SELECT id, kind, title, caption, spec_json, created_at FROM artifacts ORDER BY id DESC LIMIT ?')
    .all(limit) as unknown as ArtifactRow[];
  return rows.map(mapArtifact);
}

// ---------------------------------------------------------------------------
// plans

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

// ---------------------------------------------------------------------------
// usage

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

// ---------------------------------------------------------------------------
// helpers for runtime apply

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

export const _typeGuard = {
  creatures: getCreature,
};


// ---------------------------------------------------------------------------
// creations (the atelier)

export interface CreationRecord {
  id: number;
  kind: CreationKind;
  title: string;
  description: string;
  accent: string;
  anchor: CreationAnchor;
  data: string;
  version: number;
  status: 'active' | 'deleted';
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

type CreationDbRow = {
  id: number;
  kind: string;
  title: string;
  description: string;
  accent: string;
  anchor_place: string;
  anchor_x: number;
  anchor_z: number;
  data: string;
  version: number;
  status: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
};

function mapCreationRecord(row: CreationDbRow): CreationRecord {
  return {
    id: row.id,
    kind: row.kind as CreationKind,
    title: row.title,
    description: row.description,
    accent: row.accent,
    anchor: { place: row.anchor_place as PlaceId, offsetX: row.anchor_x, offsetZ: row.anchor_z },
    data: row.data,
    version: row.version,
    status: row.status === 'deleted' ? 'deleted' : 'active',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

export function createCreationRecord(db: Db, input: {
  kind: CreationKind;
  title: string;
  description: string;
  accent: string;
  anchor: CreationAnchor;
  data: string;
  note?: string | null;
  ts?: string;
}): CreationRecord {
  const ts = input.ts ?? new Date().toISOString();
  const result = db.prepare(
    `INSERT INTO creations (kind, title, description, accent, anchor_place, anchor_x, anchor_z, data, version, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 'active', ?, ?)`,
  ).run(
    input.kind,
    input.title,
    input.description,
    input.accent,
    input.anchor.place,
    input.anchor.offsetX,
    input.anchor.offsetZ,
    input.data,
    ts,
    ts,
  );
  const id = idOf(result);
  db.prepare(
    `INSERT INTO creation_versions (creation_id, version, title, description, accent, anchor_place, anchor_x, anchor_z, data, note, created_at)
     VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.title,
    input.description,
    input.accent,
    input.anchor.place,
    input.anchor.offsetX,
    input.anchor.offsetZ,
    input.data,
    input.note ?? null,
    ts,
  );
  return getCreationRecord(db, id)!;
}

export function updateCreationRecord(db: Db, id: number, input: {
  title: string;
  description: string;
  accent: string;
  anchor: CreationAnchor;
  data: string;
  note?: string | null;
  ts?: string;
}): CreationRecord | null {
  const existing = getCreationRecord(db, id);
  if (!existing || existing.status !== 'active') return null;
  const ts = input.ts ?? new Date().toISOString();
  const version = existing.version + 1;
  db.prepare(
    `UPDATE creations SET title = ?, description = ?, accent = ?, anchor_place = ?, anchor_x = ?, anchor_z = ?, data = ?, version = ?, updated_at = ? WHERE id = ?`,
  ).run(
    input.title,
    input.description,
    input.accent,
    input.anchor.place,
    input.anchor.offsetX,
    input.anchor.offsetZ,
    input.data,
    version,
    ts,
    id,
  );
  db.prepare(
    `INSERT INTO creation_versions (creation_id, version, title, description, accent, anchor_place, anchor_x, anchor_z, data, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    version,
    input.title,
    input.description,
    input.accent,
    input.anchor.place,
    input.anchor.offsetX,
    input.anchor.offsetZ,
    input.data,
    input.note ?? null,
    ts,
  );
  return getCreationRecord(db, id);
}

export function deleteCreationRecord(db: Db, id: number, ts = new Date().toISOString()): CreationRecord | null {
  const existing = getCreationRecord(db, id);
  if (!existing || existing.status !== 'active') return null;
  db.prepare("UPDATE creations SET status = 'deleted', deleted_at = ?, updated_at = ? WHERE id = ?").run(ts, ts, id);
  return getCreationRecord(db, id);
}

export function getCreationRecord(db: Db, id: number): CreationRecord | null {
  const row = db.prepare('SELECT * FROM creations WHERE id = ?').get(id) as CreationDbRow | undefined;
  return row ? mapCreationRecord(row) : null;
}

export function listCreationRecords(db: Db, options: { limit?: number; includeDeleted?: boolean } = {}): CreationRecord[] {
  const limit = Math.min(200, Math.max(1, options.limit ?? 100));
  const rows = options.includeDeleted
    ? db.prepare('SELECT * FROM creations ORDER BY updated_at DESC, id DESC LIMIT ?').all(limit)
    : db.prepare("SELECT * FROM creations WHERE status = 'active' ORDER BY updated_at DESC, id DESC LIMIT ?").all(limit);
  return (rows as unknown as CreationDbRow[]).map(mapCreationRecord);
}

export function listCreationVersions(db: Db, creationId: number): { version: number; note: string | null; createdAt: string; title: string; description: string }[] {
  const rows = db
    .prepare('SELECT version, note, created_at, title, description FROM creation_versions WHERE creation_id = ? ORDER BY version DESC')
    .all(creationId) as unknown as { version: number; note: string | null; created_at: string; title: string; description: string }[];
  return rows.map((r) => ({ version: r.version, note: r.note, createdAt: r.created_at, title: r.title, description: r.description }));
}

export function toPublicCreation(record: CreationRecord): Creation {
  let spec: ObjectCreationSpec | null = null;
  if (record.kind === 'object') {
    try {
      spec = JSON.parse(record.data) as ObjectCreationSpec;
    } catch {
      spec = null;
    }
  }
  return {
    id: record.id,
    kind: record.kind,
    title: record.title,
    description: record.description,
    accent: record.accent,
    anchor: record.anchor,
    version: record.version,
    spec,
    renderUrl: record.kind === 'web' ? `/api/creations/${record.id}/render` : null,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export function listPublicCreations(db: Db, limit = 100): Creation[] {
  return listCreationRecords(db, { limit }).map(toPublicCreation);
}

// ---------------------------------------------------------------------------
// library (things read and learned)

export interface LibraryRecord {
  id: number;
  createdAt: string;
  kind: 'search' | 'page' | 'source';
  title: string;
  url: string | null;
  summary: string;
  content: string;
  query: string | null;
  sourcePath: string | null;
}

type LibraryDbRow = {
  id: number;
  ts: string;
  kind: string;
  title: string;
  url: string | null;
  summary: string;
  content: string;
  query: string | null;
  source_path: string | null;
};

function mapLibraryRecord(row: LibraryDbRow): LibraryRecord {
  return {
    id: row.id,
    createdAt: row.ts,
    kind: row.kind === 'search' || row.kind === 'source' ? row.kind : 'page',
    title: row.title,
    url: row.url,
    summary: row.summary,
    content: row.content,
    query: row.query,
    sourcePath: row.source_path,
  };
}

export function addLibraryEntry(db: Db, input: {
  kind: 'search' | 'page' | 'source';
  title: string;
  url?: string | null;
  summary: string;
  content?: string;
  query?: string | null;
  sourcePath?: string | null;
  ts?: string;
}): LibraryRecord {
  const ts = input.ts ?? new Date().toISOString();
  const result = db.prepare(
    `INSERT INTO library_entries (ts, kind, title, url, summary, content, query, source_path) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    ts,
    input.kind,
    input.title.slice(0, 240),
    input.url ?? null,
    input.summary.slice(0, 4000),
    (input.content ?? '').slice(0, 80_000),
    input.query ?? null,
    input.sourcePath ?? null,
  );
  return getLibraryRecord(db, idOf(result))!;
}

export function getLibraryRecord(db: Db, id: number): LibraryRecord | null {
  const row = db.prepare('SELECT * FROM library_entries WHERE id = ?').get(id) as LibraryDbRow | undefined;
  return row ? mapLibraryRecord(row) : null;
}

export function listLibraryRecords(db: Db, limit = 50): LibraryRecord[] {
  const rows = db
    .prepare('SELECT * FROM library_entries ORDER BY id DESC LIMIT ?')
    .all(Math.min(200, Math.max(1, limit))) as unknown as LibraryDbRow[];
  return rows.map(mapLibraryRecord);
}

export function toPublicLibraryEntry(record: LibraryRecord): LibraryEntry {
  return {
    id: record.id,
    createdAt: record.createdAt,
    kind: record.kind,
    title: record.title,
    url: record.url,
    summary: record.summary,
    query: record.query,
    contentExcerpt: record.content.slice(0, 600),
  };
}

export function listPublicLibrary(db: Db, limit = 30): LibraryEntry[] {
  return listLibraryRecords(db, limit).map(toPublicLibraryEntry);
}

// ---------------------------------------------------------------------------
// growth skills

export function getCreatureSkills(db: Db): Partial<Record<SkillId, number>> {
  const row = db.prepare('SELECT skills_json FROM creature WHERE id = 1').get() as { skills_json: string } | undefined;
  if (!row) return {};
  try {
    const parsed = JSON.parse(row.skills_json) as Record<string, unknown>;
    const result: Partial<Record<SkillId, number>> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === 'number' && Number.isFinite(value)) result[key as SkillId] = Math.max(0, value);
    }
    return result;
  } catch {
    return {};
  }
}

export function saveCreatureSkills(db: Db, skills: Partial<Record<SkillId, number>>): void {
  db.prepare('UPDATE creature SET skills_json = ? WHERE id = 1').run(JSON.stringify(skills));
}

// ---------------------------------------------------------------------------
// eyes (gaze frames)

export interface GazeRecord {
  id: number;
  createdAt: string;
  angle: string;
  filePath: string;
  caption: string;
  seenAt: string | null;
}

type GazeDbRow = {
  id: number;
  ts: string;
  angle: string;
  file_path: string;
  caption: string;
  seen_at: string | null;
};

function mapGazeRecord(row: GazeDbRow): GazeRecord {
  return {
    id: row.id,
    createdAt: row.ts,
    angle: row.angle,
    filePath: row.file_path,
    caption: row.caption,
    seenAt: row.seen_at,
  };
}

export function addGazeFrame(db: Db, input: { angle: string; filePath: string; caption: string; ts?: string }): GazeRecord {
  const ts = input.ts ?? new Date().toISOString();
  const result = db
    .prepare('INSERT INTO gaze_frames (ts, angle, file_path, caption) VALUES (?, ?, ?, ?)')
    .run(ts, input.angle, input.filePath, input.caption);
  return getGazeRecord(db, idOf(result))!;
}

export function getGazeRecord(db: Db, id: number): GazeRecord | null {
  const row = db.prepare('SELECT * FROM gaze_frames WHERE id = ?').get(id) as GazeDbRow | undefined;
  return row ? mapGazeRecord(row) : null;
}

export function listGazeRecords(db: Db, limit = 20): GazeRecord[] {
  const rows = db
    .prepare('SELECT * FROM gaze_frames ORDER BY id DESC LIMIT ?')
    .all(Math.min(200, Math.max(1, limit))) as unknown as GazeDbRow[];
  return rows.map(mapGazeRecord);
}

export function deleteGazeRecord(db: Db, id: number): void {
  db.prepare('DELETE FROM gaze_frames WHERE id = ?').run(id);
}

export function listPublicGazeFrames(db: Db, limit = 8): import('../shared/types').GazeFrame[] {
  return listGazeRecords(db, limit).map((record) => ({
    id: record.id,
    createdAt: record.createdAt,
    angle: record.angle,
    caption: record.caption,
    imageUrl: `/api/gaze/${record.id}/image`,
  }));
}

// ---------------------------------------------------------------------------
// core proposals (Wick's suggested changes to its own app, for human approval)

export interface ProposalRecord {
  id: number;
  createdAt: string;
  updatedAt: string;
  title: string;
  summary: string;
  idea: string;
  filePath: string;
  baseContent: string;
  proposedContent: string;
  diff: string;
  status: import('../shared/types').CoreProposal['status'];
  testStatus: import('../shared/types').CoreProposal['testStatus'];
  testOutput: string;
}

type ProposalDbRow = {
  id: number;
  ts: string;
  title: string;
  summary: string;
  idea: string;
  file_path: string;
  base_content: string;
  proposed_content: string;
  diff: string;
  status: string;
  test_status: string;
  test_output: string | null;
  created_at: string;
  updated_at: string;
};

function mapProposalRecord(row: ProposalDbRow): ProposalRecord {
  return {
    id: row.id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    title: row.title,
    summary: row.summary,
    idea: row.idea ?? '',
    filePath: row.file_path ?? '',
    baseContent: row.base_content ?? '',
    proposedContent: row.proposed_content ?? '',
    diff: row.diff,
    status: row.status as ProposalRecord['status'],
    testStatus: row.test_status as ProposalRecord['testStatus'],
    testOutput: row.test_output ?? '',
  };
}

export function createProposalRecord(db: Db, input: {
  title: string;
  summary: string;
  idea: string;
  filePath?: string;
  baseContent?: string;
  proposedContent?: string;
  diff?: string;
  status?: ProposalRecord['status'];
  testStatus?: ProposalRecord['testStatus'];
  testOutput?: string;
  ts?: string;
}): ProposalRecord {
  const ts = input.ts ?? new Date().toISOString();
  const result = db
    .prepare(
      `INSERT INTO proposals (ts, title, summary, idea, file_path, base_content, proposed_content, diff, status, test_status, test_output, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      ts,
      input.title.slice(0, 200),
      input.summary.slice(0, 4000),
      input.idea.slice(0, 2000),
      input.filePath ?? '',
      input.baseContent ?? '',
      input.proposedContent ?? '',
      input.diff ?? '',
      input.status ?? 'drafting',
      input.testStatus ?? 'not_run',
      input.testOutput ?? '',
      ts,
      ts,
    );
  return getProposalRecord(db, idOf(result))!;
}

export function updateProposalRecord(db: Db, id: number, input: {
  title?: string;
  summary?: string;
  idea?: string;
  filePath?: string;
  baseContent?: string;
  proposedContent?: string;
  diff?: string;
  status?: ProposalRecord['status'];
  testStatus?: ProposalRecord['testStatus'];
  testOutput?: string;
  ts?: string;
}): ProposalRecord | null {
  const existing = getProposalRecord(db, id);
  if (!existing) return null;
  const next = {
    title: input.title ?? existing.title,
    summary: input.summary ?? existing.summary,
    idea: input.idea ?? existing.idea,
    filePath: input.filePath ?? existing.filePath,
    baseContent: input.baseContent ?? existing.baseContent,
    proposedContent: input.proposedContent ?? existing.proposedContent,
    diff: input.diff ?? existing.diff,
    status: input.status ?? existing.status,
    testStatus: input.testStatus ?? existing.testStatus,
    testOutput: input.testOutput ?? existing.testOutput,
    updatedAt: input.ts ?? new Date().toISOString(),
  };
  db.prepare(
    `UPDATE proposals SET title = ?, summary = ?, idea = ?, file_path = ?, base_content = ?, proposed_content = ?, diff = ?, status = ?, test_status = ?, test_output = ?, updated_at = ? WHERE id = ?`,
  ).run(
    next.title.slice(0, 200),
    next.summary.slice(0, 4000),
    next.idea.slice(0, 2000),
    next.filePath,
    next.baseContent,
    next.proposedContent,
    next.diff,
    next.status,
    next.testStatus,
    next.testOutput,
    next.updatedAt,
    id,
  );
  return getProposalRecord(db, id);
}

export function getProposalRecord(db: Db, id: number): ProposalRecord | null {
  const row = db.prepare('SELECT * FROM proposals WHERE id = ?').get(id) as ProposalDbRow | undefined;
  return row ? mapProposalRecord(row) : null;
}

export function listProposalRecords(db: Db, limit = 20): ProposalRecord[] {
  const rows = db
    .prepare('SELECT * FROM proposals ORDER BY id DESC LIMIT ?')
    .all(Math.min(200, Math.max(1, limit))) as unknown as ProposalDbRow[];
  return rows.map(mapProposalRecord);
}

export function listPendingProposalRecords(db: Db): ProposalRecord[] {
  const rows = db
    .prepare("SELECT * FROM proposals WHERE status = 'testing' OR test_status = 'running' ORDER BY id ASC")
    .all() as unknown as ProposalDbRow[];
  return rows.map(mapProposalRecord);
}

export function toPublicProposal(record: ProposalRecord): import('../shared/types').CoreProposal {
  return {
    id: record.id,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    title: record.title,
    summary: record.summary,
    filePath: record.filePath,
    diff: record.diff.slice(0, 40_000),
    status: record.status,
    testStatus: record.testStatus,
    testOutput: record.testOutput.slice(0, 8_000),
  };
}

export function listPublicProposals(db: Db, limit = 8): import('../shared/types').CoreProposal[] {
  return listProposalRecords(db, limit).map(toPublicProposal);
}
