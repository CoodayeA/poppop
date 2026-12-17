import type { Db } from '../db';
import type { CreationKind, PlaceId } from '../../shared/catalog';
import type {
  Creation,
  CreationAnchor,
  LibraryEntry,
  ObjectCreationSpec,
} from '../../shared/types';
import type { CreationCollider, CreationParts, CreationTrait } from '../../shared/interactive';
import { idOf } from './utils';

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
  createdBy: string;
  source: string;
  traits: CreationTrait[];
  parts: CreationParts;
  collider: CreationCollider | null;
  state: Record<string, unknown>;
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
  anchor_y?: number;
  anchor_z: number;
  free_coords?: number;
  anchor_yaw?: number | null;
  data: string;
  version: number;
  status: string;
  created_by?: string;
  source?: string;
  traits_json?: string;
  parts_json?: string;
  collider_json?: string | null;
  state_json?: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
};

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function mapCreationRecord(row: CreationDbRow): CreationRecord {
  const traits = parseJson<CreationTrait[]>(row.traits_json, []);
  return {
    id: row.id,
    kind: row.kind as CreationKind,
    title: row.title,
    description: row.description,
    accent: row.accent,
    anchor: {
      place: row.anchor_place as PlaceId,
      offsetX: row.anchor_x,
      offsetY: row.anchor_y ?? 0,
      offsetZ: row.anchor_z,
      freeCoords: row.free_coords === 1,
      ...(typeof row.anchor_yaw === 'number' ? { yaw: row.anchor_yaw } : {}),
    },
    data: row.data,
    version: row.version,
    status: row.status === 'deleted' ? 'deleted' : 'active',
    createdBy: row.created_by || 'pop',
    source: row.source || 'atelier',
    traits,
    parts: parseJson<CreationParts>(row.parts_json, {}),
    collider: parseJson<CreationCollider | null>(row.collider_json, null),
    state: parseJson<Record<string, unknown>>(row.state_json, {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
  };
}

/** NULL in the anchor_yaw column means "no stored facing". */
function anchorYawColumn(anchor: CreationAnchor): number | null {
  return typeof anchor.yaw === 'number' && Number.isFinite(anchor.yaw) ? anchor.yaw : null;
}

export interface CreationWriteInput {
  kind: CreationKind;
  title: string;
  description: string;
  accent: string;
  anchor: CreationAnchor;
  data: string;
  createdBy?: string;
  source?: string;
  traits?: CreationTrait[];
  parts?: CreationParts;
  collider?: CreationCollider | null;
  state?: Record<string, unknown>;
  note?: string | null;
  ts?: string;
}

export function createCreationRecord(db: Db, input: CreationWriteInput): CreationRecord {
  const ts = input.ts ?? new Date().toISOString();
  const offsetY = input.anchor.offsetY ?? 0;
  const freeCoords = input.anchor.freeCoords ? 1 : 0;
  const anchorYaw = anchorYawColumn(input.anchor);
  const createdBy = input.createdBy ?? 'pop';
  const source = input.source ?? 'atelier';
  const traitsJson = JSON.stringify(input.traits ?? []);
  const partsJson = JSON.stringify(input.parts ?? {});
  const colliderJson = input.collider ? JSON.stringify(input.collider) : null;
  const stateJson = JSON.stringify(input.state ?? {});
  const result = db.prepare(
    `INSERT INTO creations (kind, title, description, accent, anchor_place, anchor_x, anchor_y, anchor_z, free_coords, anchor_yaw, data, version, status, created_by, source, traits_json, parts_json, collider_json, state_json, behavior_version, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'active', ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
  ).run(
    input.kind,
    input.title,
    input.description,
    input.accent,
    input.anchor.place,
    input.anchor.offsetX,
    offsetY,
    input.anchor.offsetZ,
    freeCoords,
    anchorYaw,
    input.data,
    createdBy,
    source,
    traitsJson,
    partsJson,
    colliderJson,
    stateJson,
    ts,
    ts,
  );
  const id = idOf(result);
  db.prepare(
    `INSERT INTO creation_versions (creation_id, version, title, description, accent, anchor_place, anchor_x, anchor_y, anchor_z, free_coords, data, note, created_by, traits_json, parts_json, collider_json, created_at)
     VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.title,
    input.description,
    input.accent,
    input.anchor.place,
    input.anchor.offsetX,
    offsetY,
    input.anchor.offsetZ,
    freeCoords,
    input.data,
    input.note ?? null,
    createdBy,
    traitsJson,
    partsJson,
    colliderJson,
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
  createdBy?: string;
  source?: string;
  traits?: CreationTrait[];
  parts?: CreationParts;
  collider?: CreationCollider | null;
  state?: Record<string, unknown>;
  note?: string | null;
  ts?: string;
  /** Drop the stored facing instead of keeping it when the anchor carries no yaw. */
  clearYaw?: boolean;
}): CreationRecord | null {
  const existing = getCreationRecord(db, id);
  if (!existing || existing.status !== 'active') return null;
  const ts = input.ts ?? new Date().toISOString();
  const version = existing.version + 1;
  const offsetY = input.anchor.offsetY ?? 0;
  const freeCoords = input.anchor.freeCoords ? 1 : 0;
  // A yaw-less anchor (e.g. PopPop reworking a creation) keeps the stored facing unless told to clear it.
  const anchorYaw = anchorYawColumn(input.anchor) ?? (input.clearYaw ? null : anchorYawColumn(existing.anchor));
  const traits = input.traits ?? existing.traits;
  const parts = input.parts ?? existing.parts;
  const collider = input.collider !== undefined ? input.collider : existing.collider;
  const state = input.state ?? existing.state;
  const traitsJson = JSON.stringify(traits);
  const partsJson = JSON.stringify(parts);
  const colliderJson = collider ? JSON.stringify(collider) : null;
  db.prepare(
    `UPDATE creations SET title = ?, description = ?, accent = ?, anchor_place = ?, anchor_x = ?, anchor_y = ?, anchor_z = ?, free_coords = ?, anchor_yaw = ?, data = ?, version = ?, traits_json = ?, parts_json = ?, collider_json = ?, state_json = ?, updated_at = ? WHERE id = ?`,
  ).run(
    input.title,
    input.description,
    input.accent,
    input.anchor.place,
    input.anchor.offsetX,
    offsetY,
    input.anchor.offsetZ,
    freeCoords,
    anchorYaw,
    input.data,
    version,
    traitsJson,
    partsJson,
    colliderJson,
    JSON.stringify(state),
    ts,
    id,
  );
  db.prepare(
    `INSERT INTO creation_versions (creation_id, version, title, description, accent, anchor_place, anchor_x, anchor_y, anchor_z, free_coords, data, note, created_by, traits_json, parts_json, collider_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    version,
    input.title,
    input.description,
    input.accent,
    input.anchor.place,
    input.anchor.offsetX,
    offsetY,
    input.anchor.offsetZ,
    freeCoords,
    input.data,
    input.note ?? null,
    input.createdBy ?? existing.createdBy,
    traitsJson,
    partsJson,
    colliderJson,
    ts,
  );
  return getCreationRecord(db, id);
}

/** Nudge an anchored creation within its landmark frame without creating a content version. */
export function updateCreationAnchorOffsets(db: Db, id: number, offsetX: number, offsetZ: number): void {
  db.prepare("UPDATE creations SET anchor_x = ?, anchor_z = ? WHERE id = ? AND status = 'active'").run(offsetX, offsetZ, id);
}

/** Persist runtime state (scores, on/off, ammo, cooldown) without creating a content version. */
export function updateCreationStateRecord(db: Db, id: number, state: Record<string, unknown>): void {
  db.prepare('UPDATE creations SET state_json = ? WHERE id = ?').run(JSON.stringify(state), id);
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
    meshUrl: record.kind === 'mesh' ? `/api/creations/${record.id}/mesh` : null,
    createdBy: record.createdBy,
    source: record.source,
    traits: record.traits,
    parts: record.parts,
    collider: record.collider ?? undefined,
    state: record.state,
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
