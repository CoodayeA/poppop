/**
 * Server persistence for coexisting resident feelings with subject & cause.
 */
import type { Db } from './db';
import { decayFeelingStrength, describeFeelingsForWake, type ActiveFeeling } from '../shared/emotions';

interface FeelingRow {
  id: number;
  feeling: string;
  subject: string;
  cause: string;
  strength: number;
  created_at: string;
  updated_at: string;
}

function mapFeeling(r: FeelingRow): ActiveFeeling {
  return {
    id: r.id,
    feeling: r.feeling,
    subject: r.subject,
    cause: r.cause,
    strength: r.strength,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function recordFeeling(
  db: Db,
  input: { feeling: string; subject: string; cause: string; strength?: number; nowMs?: number },
): ActiveFeeling {
  const ts = new Date(input.nowMs ?? Date.now()).toISOString();
  const feeling = input.feeling.trim().toLowerCase().slice(0, 24);
  const subject = input.subject.trim().slice(0, 48);
  const cause = input.cause.trim().slice(0, 140);
  const strength = Math.max(0.1, Math.min(1, input.strength ?? 0.7));

  const existing = db
    .prepare('SELECT * FROM resident_feelings WHERE feeling = ? AND subject = ? LIMIT 1')
    .get(feeling, subject) as unknown as FeelingRow | undefined;

  if (existing) {
    db.prepare('UPDATE resident_feelings SET cause = ?, strength = ?, updated_at = ? WHERE id = ?').run(
      cause,
      Math.min(1, Math.max(existing.strength, strength)),
      ts,
      existing.id,
    );
    const updated = db.prepare('SELECT * FROM resident_feelings WHERE id = ?').get(existing.id) as unknown as FeelingRow;
    return mapFeeling(updated);
  }

  const res = db
    .prepare(
      'INSERT INTO resident_feelings (feeling, subject, cause, strength, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .run(feeling, subject, cause, strength, ts, ts);
  const row = db.prepare('SELECT * FROM resident_feelings WHERE id = ?').get(Number(res.lastInsertRowid)) as unknown as FeelingRow;
  return mapFeeling(row);
}

/** Returns currently active feelings after natural time decay, pruning faded feelings (< 0.12). */
export function listActiveFeelings(db: Db, nowMs = Date.now()): ActiveFeeling[] {
  const rows = db
    .prepare('SELECT * FROM resident_feelings ORDER BY strength DESC, id DESC LIMIT 12')
    .all() as unknown as FeelingRow[];
  const active: ActiveFeeling[] = [];
  for (const r of rows) {
    const elapsedHours = Math.max(0, (nowMs - Date.parse(r.updated_at)) / 3600_000);
    const strength = decayFeelingStrength(r.strength, elapsedHours);
    if (strength < 0.12) {
      db.prepare('DELETE FROM resident_feelings WHERE id = ?').run(r.id);
      continue;
    }
    active.push({ ...mapFeeling(r), strength });
  }
  return active.slice(0, 4);
}

export function describeActiveFeelingsForWake(db: Db, nowMs = Date.now()): string {
  return describeFeelingsForWake(listActiveFeelings(db, nowMs));
}
