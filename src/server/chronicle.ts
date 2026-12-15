/**
 * Server persistence for the durable Village Chronicle.
 * Idempotent on `entry_key` so restarts never duplicate history, and never pruned
 * when raw `events` are trimmed.
 */
import type { Db } from './db';
import type { PlaceId } from '../shared/catalog';
import type { ChronicleEntry, ChronicleKind, ResidentAccount, WitnessScope } from '../shared/chronicle';

interface ChronicleDbRow {
  id: number;
  entry_key: string;
  ts: string;
  kind: string;
  place: string | null;
  participants_json: string;
  cause: string;
  outcome: string;
  witness_scope: string;
  accounts_json: string;
}

function mapRow(r: ChronicleDbRow): ChronicleEntry {
  const parse = <T>(raw: string, fallback: T): T => {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  };
  return {
    id: r.id,
    entryKey: r.entry_key,
    ts: r.ts,
    kind: r.kind as ChronicleKind,
    place: (r.place as PlaceId | null) ?? null,
    participants: parse<string[]>(r.participants_json, []),
    cause: r.cause,
    outcome: r.outcome,
    witnessScope: r.witness_scope as WitnessScope,
    accounts: parse<ResidentAccount[]>(r.accounts_json, []),
  };
}

export function recordChronicle(
  db: Db,
  input: {
    entryKey: string;
    ts: string;
    kind: ChronicleKind;
    place?: PlaceId | null;
    participants?: string[];
    cause: string;
    outcome: string;
    witnessScope?: WitnessScope;
  },
): ChronicleEntry {
  const existing = db
    .prepare('SELECT * FROM chronicle_entries WHERE entry_key = ?')
    .get(input.entryKey) as unknown as ChronicleDbRow | undefined;
  if (existing) return mapRow(existing);

  db.prepare(
    `INSERT OR IGNORE INTO chronicle_entries (
      entry_key, ts, kind, place, participants_json, cause, outcome, witness_scope, accounts_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '[]')`,
  ).run(
    input.entryKey,
    input.ts,
    input.kind,
    input.place ?? null,
    JSON.stringify((input.participants ?? []).slice(0, 8)),
    input.cause.slice(0, 240),
    input.outcome.slice(0, 320),
    input.witnessScope ?? 'witnessed',
  );
  const row = db
    .prepare('SELECT * FROM chronicle_entries WHERE entry_key = ?')
    .get(input.entryKey) as unknown as ChronicleDbRow;
  return mapRow(row);
}

/** Adds or updates one resident's subjective account of a Chronicle event without altering the factual outcome. */
export function addChronicleAccount(
  db: Db,
  entryKey: string,
  account: ResidentAccount,
): ChronicleEntry | null {
  const row = db
    .prepare('SELECT * FROM chronicle_entries WHERE entry_key = ?')
    .get(entryKey) as unknown as ChronicleDbRow | undefined;
  if (!row) return null;
  const entry = mapRow(row);
  const filtered = entry.accounts.filter((a) => a.residentKey !== account.residentKey);
  filtered.push({
    ...account,
    account: account.account.slice(0, 220),
  });
  db.prepare('UPDATE chronicle_entries SET accounts_json = ? WHERE id = ?').run(
    JSON.stringify(filtered.slice(-8)),
    entry.id,
  );
  const updated = db
    .prepare('SELECT * FROM chronicle_entries WHERE id = ?')
    .get(entry.id) as unknown as ChronicleDbRow;
  return mapRow(updated);
}

export function listChronicle(db: Db, limit = 24): ChronicleEntry[] {
  const rows = db
    .prepare('SELECT * FROM chronicle_entries ORDER BY id DESC LIMIT ?')
    .all(Math.max(1, Math.min(100, limit))) as unknown as ChronicleDbRow[];
  return rows.map(mapRow);
}
