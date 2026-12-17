import type { Db } from '../db';
import {
  MAX_ACTIVE_PROJECTS,
  PROJECT_KINDS,
  type OfferingId,
  type ProjectKind,
  type VisitorWishKind,
} from '../../shared/catalog';
import type {
  Artifact,
  Note,
  Offering,
  PaintingSpec,
  Project,
  ProjectDraft,
  ResponseRecord,
  SketchSpec,
  VisitorRequest,
  VisitorWishCounts,
} from '../../shared/types';
import { idOf } from './utils';

// ---------------------------------------------------------------------------
// notes, offerings, responses

type NoteRow = {
  id: number;
  ts: string;
  visitor_name: string | null;
  body: string;
  sketch_json?: string | null;
  seen_at: string | null;
};
type OfferingRow = {
  id: number;
  ts: string;
  visitor_name: string | null;
  item: string;
  body: string | null;
  seen_at: string | null;
  drop_x?: number | null;
  drop_z?: number | null;
  has_photo?: number;
  image_data?: string | null;
  verdict?: string | null;
  verdict_note?: string | null;
};

function parseSketch(raw: string | null | undefined): SketchSpec | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as SketchSpec;
  } catch {
    return null;
  }
}

function mapNote(row: NoteRow): Note {
  const sketch = parseSketch(row.sketch_json);
  return {
    id: row.id,
    createdAt: row.ts,
    visitorName: row.visitor_name,
    body: row.body,
    ...(sketch ? { sketch } : {}),
    ...(row.seen_at ? { seenAt: row.seen_at } : {}),
  };
}

function mapOffering(row: OfferingRow): Offering {
  const hasPhoto = Boolean(row.has_photo || (row.image_data && row.image_data.length > 0));
  return {
    id: row.id,
    createdAt: row.ts,
    visitorName: row.visitor_name,
    item: row.item as OfferingId,
    body: row.body,
    ...(row.seen_at ? { seenAt: row.seen_at } : {}),
    ...(typeof row.drop_x === 'number' ? { dropX: row.drop_x } : {}),
    ...(typeof row.drop_z === 'number' ? { dropZ: row.drop_z } : {}),
    ...(hasPhoto ? { hasPhoto: true } : {}),
    ...(row.verdict ? { verdict: row.verdict as Offering['verdict'] } : {}),
    ...(row.verdict_note ? { verdictNote: row.verdict_note } : {}),
  };
}

export function addNote(
  db: Db,
  input: { visitorName: string | null; body: string; ipHash: string; sketch?: SketchSpec | null; ts?: string },
): Note {
  const ts = input.ts ?? new Date().toISOString();
  const sketchJson = input.sketch ? JSON.stringify(input.sketch) : null;
  const result = db
    .prepare('INSERT INTO notes (ts, visitor_name, body, ip_hash, sketch_json) VALUES (?, ?, ?, ?, ?)')
    .run(ts, input.visitorName, input.body, input.ipHash, sketchJson);
  return {
    id: idOf(result),
    createdAt: ts,
    visitorName: input.visitorName,
    body: input.body,
    ...(input.sketch ? { sketch: input.sketch } : {}),
  };
}

export function getNote(db: Db, id: number): Note | null {
  const row = db.prepare('SELECT id, ts, visitor_name, body, sketch_json, seen_at FROM notes WHERE id = ?').get(id) as
    | NoteRow
    | undefined;
  return row ? mapNote(row) : null;
}

export function listNotes(db: Db, limit = 300): Note[] {
  const rows = db
    .prepare('SELECT id, ts, visitor_name, body, sketch_json, seen_at FROM notes ORDER BY id ASC LIMIT ?')
    .all(limit) as unknown as NoteRow[];
  return rows.map(mapNote);
}

export function unseenNotes(db: Db, limit = 30): Note[] {
  const rows = db
    .prepare(
      'SELECT id, ts, visitor_name, body, sketch_json, seen_at FROM notes WHERE seen_at IS NULL ORDER BY id ASC LIMIT ?',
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
    dropX?: number | null;
    dropZ?: number | null;
    imageData?: string | null;
  },
): Offering {
  const ts = input.ts ?? new Date().toISOString();
  const dropX = typeof input.dropX === 'number' && Number.isFinite(input.dropX) ? Math.max(-18, Math.min(18, input.dropX)) : null;
  const dropZ = typeof input.dropZ === 'number' && Number.isFinite(input.dropZ) ? Math.max(-18, Math.min(18, input.dropZ)) : null;
  const imageData = input.imageData ?? null;
  const result = db
    .prepare('INSERT INTO offerings (ts, visitor_name, item, body, ip_hash, drop_x, drop_z, image_data) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(ts, input.visitorName, input.item, input.body, input.ipHash, dropX, dropZ, imageData);
  return {
    id: idOf(result),
    createdAt: ts,
    visitorName: input.visitorName,
    item: input.item,
    body: input.body,
    ...(dropX !== null ? { dropX } : {}),
    ...(dropZ !== null ? { dropZ } : {}),
    ...(imageData ? { hasPhoto: true } : {}),
  };
}

export function getOffering(db: Db, id: number): Offering | null {
  const row = db
    .prepare(
      'SELECT id, ts, visitor_name, item, body, seen_at, drop_x, drop_z, (image_data IS NOT NULL AND length(image_data) > 0) AS has_photo, verdict, verdict_note FROM offerings WHERE id = ?',
    )
    .get(id) as OfferingRow | undefined;
  return row ? mapOffering(row) : null;
}

export function getOfferingImage(db: Db, id: number): string | null {
  const row = db.prepare('SELECT image_data FROM offerings WHERE id = ?').get(id) as { image_data?: string | null } | undefined;
  return row?.image_data ?? null;
}

export function listOfferings(db: Db, limit = 300): Offering[] {
  const rows = db
    .prepare(
      'SELECT id, ts, visitor_name, item, body, seen_at, drop_x, drop_z, (image_data IS NOT NULL AND length(image_data) > 0) AS has_photo, verdict, verdict_note FROM offerings ORDER BY id ASC LIMIT ?',
    )
    .all(limit) as unknown as OfferingRow[];
  return rows.map(mapOffering);
}

export function unseenOfferings(db: Db, limit = 30): Offering[] {
  const rows = db
    .prepare(
      'SELECT id, ts, visitor_name, item, body, seen_at, drop_x, drop_z, (image_data IS NOT NULL AND length(image_data) > 0) AS has_photo, verdict, verdict_note FROM offerings WHERE seen_at IS NULL ORDER BY id ASC LIMIT ?',
    )
    .all(limit) as unknown as OfferingRow[];
  return rows.map(mapOffering);
}

export function markOfferingsSeen(db: Db, ids: number[], ts = new Date().toISOString()): void {
  const update = db.prepare(
    'UPDATE offerings SET seen_at = ?, verdict = COALESCE(verdict, ?), verdict_note = COALESCE(verdict_note, ?) WHERE id = ? AND seen_at IS NULL',
  );
  const verdicts: Array<{ v: 'kept' | 'remixed' | 'pondered'; note: string }> = [
    { v: 'kept', note: 'Tucked safely onto the Hollow shelf.' },
    { v: 'remixed', note: 'Inspired a fresh detail in the clearing.' },
    { v: 'pondered', note: 'Turned it over in the lantern light.' },
  ];
  for (const id of ids) {
    const pick = verdicts[id % verdicts.length];
    update.run(ts, pick.v, pick.note, id);
  }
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
// visitor wishes

type VisitorRequestRow = {
  id: number;
  created_at: string;
  visitor_name: string;
  kind: string;
  message: string;
  status: string;
  reply: string | null;
  fulfilled_at: string | null;
};

const VISITOR_REQUEST_COLUMNS = 'id, created_at, visitor_name, kind, message, status, reply, fulfilled_at';

function mapVisitorRequest(row: VisitorRequestRow): VisitorRequest {
  return {
    id: row.id,
    createdAt: row.created_at,
    visitorName: row.visitor_name,
    kind: row.kind as VisitorWishKind,
    message: row.message,
    status: row.status === 'fulfilled' ? 'fulfilled' : 'open',
    reply: row.reply,
    fulfilledAt: row.fulfilled_at,
  };
}

export function addVisitorRequest(
  db: Db,
  input: { visitorName: string; visitorKey: string; kind: VisitorWishKind; message: string; ts?: string },
): VisitorRequest {
  const ts = input.ts ?? new Date().toISOString();
  const result = db
    .prepare('INSERT INTO visitor_requests (created_at, visitor_name, visitor_key, kind, message) VALUES (?, ?, ?, ?, ?)')
    .run(ts, input.visitorName, input.visitorKey, input.kind, input.message);
  return getVisitorRequest(db, idOf(result))!;
}

export function getVisitorRequest(db: Db, id: number): VisitorRequest | null {
  const row = db.prepare(`SELECT ${VISITOR_REQUEST_COLUMNS} FROM visitor_requests WHERE id = ?`).get(id) as
    | VisitorRequestRow
    | undefined;
  return row ? mapVisitorRequest(row) : null;
}

/** Every open wish (newest first), then up to `fulfilledLimit` most recently answered ones. */
export function listVisitorRequests(db: Db, limit = 8, fulfilledLimit = 4): VisitorRequest[] {
  const open = db
    .prepare(`SELECT ${VISITOR_REQUEST_COLUMNS} FROM visitor_requests WHERE status = 'open' ORDER BY id DESC LIMIT ?`)
    .all(limit) as unknown as VisitorRequestRow[];
  const fulfilled = db
    .prepare(
      `SELECT ${VISITOR_REQUEST_COLUMNS} FROM visitor_requests WHERE status = 'fulfilled' ORDER BY fulfilled_at DESC, id DESC LIMIT ?`,
    )
    .all(Math.max(0, Math.min(fulfilledLimit, limit - open.length))) as unknown as VisitorRequestRow[];
  return [...open, ...fulfilled].map(mapVisitorRequest);
}

/**
 * Server-only: open wishes paired with the requester's visitor key, for wake-time bond annotation.
 * The key must never reach a snapshot, broadcast or prompt.
 */
export function listOpenVisitorRequestsWithKeys(db: Db, limit = 8): { request: VisitorRequest; visitorKey: string }[] {
  const rows = db
    .prepare(`SELECT ${VISITOR_REQUEST_COLUMNS}, visitor_key FROM visitor_requests WHERE status = 'open' ORDER BY id DESC LIMIT ?`)
    .all(limit) as unknown as (VisitorRequestRow & { visitor_key: string })[];
  return rows.map((row) => ({ request: mapVisitorRequest(row), visitorKey: row.visitor_key }));
}

/** How many wishes one visitor key has made, and how many the resident has answered. */
export function countVisitorWishes(db: Db, visitorKey: string): VisitorWishCounts {
  const row = db
    .prepare(
      "SELECT COUNT(*) AS asked, COALESCE(SUM(CASE WHEN status = 'fulfilled' THEN 1 ELSE 0 END), 0) AS answered FROM visitor_requests WHERE visitor_key = ?",
    )
    .get(visitorKey) as { asked: number | bigint | null; answered: number | bigint | null } | undefined;
  return { asked: Number(row?.asked ?? 0), answered: Number(row?.answered ?? 0) };
}

/** Marks an open wish answered. Returns the updated wish, or null when it is missing or already closed. */
export function fulfillVisitorRequest(db: Db, id: number, reply: string, ts = new Date().toISOString()): VisitorRequest | null {
  const result = db
    .prepare("UPDATE visitor_requests SET status = 'fulfilled', reply = ?, fulfilled_at = ? WHERE id = ? AND status = 'open'")
    .run(reply, ts, id);
  return Number(result.changes) > 0 ? getVisitorRequest(db, id) : null;
}

/** Open wishes for one visitor key, or for the whole clearing when no key is given. */
export function countOpenVisitorRequests(db: Db, visitorKey?: string): number {
  const row = (
    visitorKey === undefined
      ? db.prepare("SELECT COUNT(*) AS n FROM visitor_requests WHERE status = 'open'").get()
      : db.prepare("SELECT COUNT(*) AS n FROM visitor_requests WHERE status = 'open' AND visitor_key = ?").get(visitorKey)
  ) as { n: number };
  return Number(row.n);
}

/** When this visitor key last left a wish (any status), for gentle rate limiting. */
export function lastVisitorRequestAt(db: Db, visitorKey: string): string | null {
  const row = db
    .prepare('SELECT created_at FROM visitor_requests WHERE visitor_key = ? ORDER BY id DESC LIMIT 1')
    .get(visitorKey) as { created_at: string } | undefined;
  return row?.created_at ?? null;
}
