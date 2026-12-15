import type { Db } from '../db';
import type { GrowthStage } from '../../shared/catalog';
import type {
  CreatureAppearance,
  NeighborRecord,
  NeighborRelationship,
  PostcardRecord,
  SketchSpec,
  VisitSession,
  VisitTurn,
} from '../../shared/types';
import { idOf } from './utils';

interface NeighborRow {
  id: number;
  handle: string;
  slug: string;
  server_url: string | null;
  display_name: string;
  species: string;
  accent: string;
  stage: GrowthStage;
  relationship: NeighborRelationship;
  visits_count: number;
  last_visited_at: string | null;
  public_key: string | null;
  blocked: number;
  introduced_by: string | null;
  created_at: string;
}

interface PostcardRow {
  id: number;
  ts: string;
  direction: 'inbound' | 'outbound';
  peer_handle: string;
  peer_name: string;
  message: string;
  sketch_json: string | null;
  seen_at: string | null;
}

interface VisitRow {
  id: number;
  session_id: string;
  direction: 'inbound' | 'outbound';
  peer_handle: string;
  peer_name: string;
  peer_appearance_json: string;
  peer_stage: GrowthStage;
  status: 'active' | 'ended';
  started_at: string;
  ended_at: string | null;
  turns_json: string;
  summary: string | null;
}

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function mapNeighborRow(row: NeighborRow): NeighborRecord {
  return {
    id: row.id,
    handle: row.handle,
    slug: row.slug,
    serverUrl: row.server_url,
    displayName: row.display_name,
    species: row.species,
    accent: row.accent,
    stage: row.stage,
    relationship: row.relationship,
    visitsCount: row.visits_count,
    lastVisitedAt: row.last_visited_at,
    publicKey: row.public_key,
    blocked: row.blocked === 1,
    introducedBy: row.introduced_by,
    createdAt: row.created_at,
  };
}

function mapPostcardRow(row: PostcardRow): PostcardRecord {
  return {
    id: row.id,
    ts: row.ts,
    direction: row.direction,
    peerHandle: row.peer_handle,
    peerName: row.peer_name,
    message: row.message,
    sketch: parseJson<SketchSpec | null>(row.sketch_json, null),
    seenAt: row.seen_at,
  };
}

function mapVisitRow(row: VisitRow): VisitSession {
  return {
    sessionId: row.session_id,
    direction: row.direction,
    peerHandle: row.peer_handle,
    peerName: row.peer_name,
    peerAppearance: parseJson<CreatureAppearance>(row.peer_appearance_json, {
      body: {
        body: 'round',
        ears: 'none',
        wings: 'none',
        tail: 'none',
        horns: 'none',
        legs: 'two',
        pattern: 'solid',
        size: 'small',
      },
      palette: ['#d9c39e', '#86a37f', '#f1c46b'],
    }),
    peerStage: row.peer_stage,
    status: row.status,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    turns: parseJson<VisitTurn[]>(row.turns_json, []),
    summary: row.summary,
  };
}

export function nextRelationshipForVisits(visitsCount: number): NeighborRelationship {
  if (visitsCount >= 5) return 'close_friend';
  if (visitsCount >= 2) return 'friend';
  return 'acquaintance';
}

export function upsertNeighbor(
  db: Db,
  input: {
    handle: string;
    slug: string;
    serverUrl?: string | null;
    displayName: string;
    species: string;
    accent: string;
    stage?: GrowthStage;
    publicKey?: string | null;
    introducedBy?: string | null;
    nowIso?: string;
  },
): NeighborRecord {
  const nowIso = input.nowIso ?? new Date().toISOString();
  const existing = getNeighbor(db, input.handle);
  if (existing) {
    db.prepare(
      `UPDATE neighbors
       SET slug = ?, server_url = COALESCE(?, server_url), display_name = ?, species = ?, accent = ?,
           stage = ?, public_key = COALESCE(?, public_key)
       WHERE handle = ?`,
    ).run(
      input.slug,
      input.serverUrl ?? null,
      input.displayName,
      input.species,
      input.accent,
      input.stage ?? existing.stage,
      input.publicKey ?? null,
      input.handle,
    );
    return getNeighbor(db, input.handle)!;
  }

  db.prepare(
    `INSERT INTO neighbors (
       handle, slug, server_url, display_name, species, accent, stage, relationship,
       visits_count, last_visited_at, public_key, blocked, introduced_by, created_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, 'acquaintance', 0, NULL, ?, 0, ?, ?)`,
  ).run(
    input.handle,
    input.slug,
    input.serverUrl ?? null,
    input.displayName,
    input.species,
    input.accent,
    input.stage ?? 'hatchling',
    input.publicKey ?? null,
    input.introducedBy ?? null,
    nowIso,
  );
  return getNeighbor(db, input.handle)!;
}

export function getNeighbor(db: Db, handle: string): NeighborRecord | null {
  const row = db.prepare('SELECT * FROM neighbors WHERE handle = ?').get(handle) as NeighborRow | undefined;
  return row ? mapNeighborRow(row) : null;
}

export function listNeighbors(db: Db, options: { includeBlocked?: boolean } = {}): NeighborRecord[] {
  const sql = options.includeBlocked
    ? 'SELECT * FROM neighbors ORDER BY blocked ASC, visits_count DESC, id ASC'
    : 'SELECT * FROM neighbors WHERE blocked = 0 ORDER BY visits_count DESC, id ASC';
  const rows = db.prepare(sql).all() as unknown as NeighborRow[];
  return rows.map(mapNeighborRow);
}

export function recordNeighborVisit(db: Db, handle: string, nowIso = new Date().toISOString()): NeighborRecord | null {
  const existing = getNeighbor(db, handle);
  if (!existing) return null;
  const nextCount = existing.visitsCount + 1;
  const nextRel = nextRelationshipForVisits(nextCount);
  db.prepare(
    `UPDATE neighbors
     SET visits_count = ?, relationship = ?, last_visited_at = ?
     WHERE handle = ?`,
  ).run(nextCount, nextRel, nowIso, handle);
  return getNeighbor(db, handle);
}

export function setNeighborBlocked(db: Db, handle: string, blocked: boolean): NeighborRecord | null {
  const existing = getNeighbor(db, handle);
  if (!existing) return null;
  db.prepare('UPDATE neighbors SET blocked = ? WHERE handle = ?').run(blocked ? 1 : 0, handle);
  return getNeighbor(db, handle);
}

export function addPostcard(
  db: Db,
  input: {
    direction: 'inbound' | 'outbound';
    peerHandle: string;
    peerName: string;
    message: string;
    sketch?: SketchSpec | null;
    ts?: string;
    seenAt?: string | null;
  },
): PostcardRecord {
  const ts = input.ts ?? new Date().toISOString();
  const seenAt = input.seenAt !== undefined ? input.seenAt : input.direction === 'outbound' ? ts : null;
  const result = db
    .prepare(
      `INSERT INTO postcards (ts, direction, peer_handle, peer_name, message, sketch_json, seen_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      ts,
      input.direction,
      input.peerHandle,
      input.peerName,
      input.message,
      input.sketch ? JSON.stringify(input.sketch) : null,
      seenAt,
    );
  const id = idOf(result);
  const row = db.prepare('SELECT * FROM postcards WHERE id = ?').get(id) as unknown as PostcardRow;
  return mapPostcardRow(row);
}

export function listPostcards(db: Db, limit = 24): PostcardRecord[] {
  const rows = db
    .prepare('SELECT * FROM postcards ORDER BY id DESC LIMIT ?')
    .all(limit) as unknown as PostcardRow[];
  return rows.map(mapPostcardRow);
}

export function listUnseenPostcards(db: Db, limit = 8): PostcardRecord[] {
  const rows = db
    .prepare(
      `SELECT * FROM postcards
       WHERE direction = 'inbound' AND seen_at IS NULL
       ORDER BY id ASC
       LIMIT ?`,
    )
    .all(limit) as unknown as PostcardRow[];
  return rows.map(mapPostcardRow);
}

export function markPostcardsSeen(db: Db, ids: number[], seenAt = new Date().toISOString()): void {
  if (ids.length === 0) return;
  const stmt = db.prepare('UPDATE postcards SET seen_at = ? WHERE id = ? AND seen_at IS NULL');
  for (const id of ids) {
    stmt.run(seenAt, id);
  }
}

export function createVisitRecord(
  db: Db,
  input: {
    sessionId: string;
    direction: 'inbound' | 'outbound';
    peerHandle: string;
    peerName: string;
    peerAppearance: CreatureAppearance;
    peerStage: GrowthStage;
    startedAt?: string;
    turns?: VisitTurn[];
  },
): VisitSession {
  const startedAt = input.startedAt ?? new Date().toISOString();
  db.prepare(
    `INSERT INTO visits (
       session_id, direction, peer_handle, peer_name, peer_appearance_json,
       peer_stage, status, started_at, ended_at, turns_json, summary
     ) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, NULL, ?, NULL)`,
  ).run(
    input.sessionId,
    input.direction,
    input.peerHandle,
    input.peerName,
    JSON.stringify(input.peerAppearance),
    input.peerStage,
    startedAt,
    JSON.stringify(input.turns ?? []),
  );
  return getVisitBySessionId(db, input.sessionId)!;
}

export function getVisitBySessionId(db: Db, sessionId: string): VisitSession | null {
  const row = db
    .prepare('SELECT * FROM visits WHERE session_id = ?')
    .get(sessionId) as VisitRow | undefined;
  return row ? mapVisitRow(row) : null;
}

export function getActiveVisit(db: Db): VisitSession | null {
  const row = db
    .prepare("SELECT * FROM visits WHERE status = 'active' ORDER BY id DESC LIMIT 1")
    .get() as VisitRow | undefined;
  return row ? mapVisitRow(row) : null;
}

export function getLastEndedVisit(db: Db): VisitSession | null {
  const row = db
    .prepare("SELECT * FROM visits WHERE status = 'ended' ORDER BY id DESC LIMIT 1")
    .get() as VisitRow | undefined;
  return row ? mapVisitRow(row) : null;
}

export function saveVisitTurns(db: Db, sessionId: string, turns: VisitTurn[]): VisitSession | null {
  db.prepare('UPDATE visits SET turns_json = ? WHERE session_id = ?').run(
    JSON.stringify(turns),
    sessionId,
  );
  return getVisitBySessionId(db, sessionId);
}

export function endVisitRecord(
  db: Db,
  sessionId: string,
  summary: string | null,
  endedAt = new Date().toISOString(),
): VisitSession | null {
  db.prepare("UPDATE visits SET status = 'ended', ended_at = ?, summary = ? WHERE session_id = ?").run(
    endedAt,
    summary,
    sessionId,
  );
  return getVisitBySessionId(db, sessionId);
}

export function listRecentVisits(db: Db, limit = 12): VisitSession[] {
  const rows = db
    .prepare('SELECT * FROM visits ORDER BY id DESC LIMIT ?')
    .all(limit) as unknown as VisitRow[];
  return rows.map(mapVisitRow);
}

export function toPublicVisitSession(visit: VisitSession | null): VisitSession | null {
  return visit;
}
