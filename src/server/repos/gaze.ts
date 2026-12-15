import type { Db } from '../db';
import type { GazeFrame } from '../../shared/types';
import { idOf } from './utils';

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

export function listUnseenGazeRecords(db: Db, limit = 4): GazeRecord[] {
  const rows = db
    .prepare('SELECT * FROM gaze_frames WHERE seen_at IS NULL ORDER BY id DESC LIMIT ?')
    .all(Math.min(20, Math.max(1, limit))) as unknown as GazeDbRow[];
  return rows.map(mapGazeRecord);
}

export function markGazeFramesSeen(db: Db, ids: number[], ts = new Date().toISOString()): void {
  const update = db.prepare('UPDATE gaze_frames SET seen_at = ? WHERE id = ? AND seen_at IS NULL');
  for (const id of ids) update.run(ts, id);
}

export function deleteGazeRecord(db: Db, id: number): void {
  db.prepare('DELETE FROM gaze_frames WHERE id = ?').run(id);
}

export function listPublicGazeFrames(db: Db, limit = 8): GazeFrame[] {
  return listGazeRecords(db, limit).map((record) => ({
    id: record.id,
    createdAt: record.createdAt,
    angle: record.angle,
    caption: record.caption,
    imageUrl: `/api/gaze/${record.id}/image`,
  }));
}
