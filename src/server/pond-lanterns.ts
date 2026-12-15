/**
 * Floating paper lanterns visitors can launch onto the pond while the PopPop sleeps.
 * Up to 6 lanterns drift across the water until dawn, when the resident discovers them on waking.
 */
import type { Db } from './db';
import { PLACES } from '../shared/catalog';

export interface PondLantern {
  id: number;
  visitorName: string | null;
  color: string;
  message: string | null;
  x: number;
  z: number;
  createdAt: string;
  expiresAt: string;
}

interface LanternRow {
  id: number;
  visitor_name: string | null;
  color: string;
  message: string | null;
  x: number;
  z: number;
  created_at: string;
  expires_at: string;
}

const LANTERN_PALETTE = ['#ffd584', '#ffb899', '#a8e6cf', '#b5d8ff', '#f7c6e0'];
const MAX_ACTIVE_LANTERNS = 6;
const LANTERN_TTL_MS = 10 * 3600_000; // lingers until dawn / morning wake

function mapLantern(r: LanternRow): PondLantern {
  return {
    id: r.id,
    visitorName: r.visitor_name,
    color: r.color,
    message: r.message,
    x: r.x,
    z: r.z,
    createdAt: r.created_at,
    expiresAt: r.expires_at,
  };
}

export function listActivePondLanterns(db: Db, nowMs = Date.now()): PondLantern[] {
  const nowIso = new Date(nowMs).toISOString();
  const rows = db
    .prepare('SELECT * FROM pond_lanterns WHERE expires_at > ? ORDER BY id DESC LIMIT ?')
    .all(nowIso, MAX_ACTIVE_LANTERNS) as unknown as LanternRow[];
  return rows.map(mapLantern);
}

export function launchPondLantern(
  db: Db,
  input: { visitorName?: string | null; color?: string | null; message?: string | null; nowMs?: number },
): PondLantern {
  const nowMs = input.nowMs ?? Date.now();
  const ts = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + LANTERN_TTL_MS).toISOString();
  const pond = PLACES.pond.feature;
  const active = listActivePondLanterns(db, nowMs);
  const angle = ((active.length * 1.37 + (nowMs % 360) * 0.01) % (Math.PI * 2));
  const dist = 0.55 + ((active.length % 3) * 0.35);
  const x = Number((pond.x + Math.cos(angle) * dist).toFixed(2));
  const z = Number((pond.z + Math.sin(angle) * dist).toFixed(2));
  const color =
    input.color && /^#[0-9a-fA-F]{6}$/.test(input.color)
      ? input.color
      : LANTERN_PALETTE[active.length % LANTERN_PALETTE.length];
  const visitorName = input.visitorName?.trim().slice(0, 32) || null;
  const message = input.message?.trim().slice(0, 120) || null;

  const res = db
    .prepare(
      `INSERT INTO pond_lanterns (visitor_name, color, message, x, z, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(visitorName, color, message, x, z, ts, expiresAt);
  const row = db
    .prepare('SELECT * FROM pond_lanterns WHERE id = ?')
    .get(Number(res.lastInsertRowid)) as unknown as LanternRow;
  return mapLantern(row);
}

export function listUnseenPondLanterns(db: Db): PondLantern[] {
  const rows = db
    .prepare('SELECT * FROM pond_lanterns WHERE seen_at IS NULL ORDER BY id DESC LIMIT 6')
    .all() as unknown as LanternRow[];
  return rows.map(mapLantern);
}

export function markPondLanternsSeen(db: Db, ids: number[], ts = new Date().toISOString()): void {
  const stmt = db.prepare('UPDATE pond_lanterns SET seen_at = ? WHERE id = ? AND seen_at IS NULL');
  for (const id of ids) stmt.run(ts, id);
}
