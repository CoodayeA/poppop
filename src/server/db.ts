import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

export type Db = DatabaseSync;

const MIGRATIONS: string[] = [
  `
  CREATE TABLE meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE creature (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    name TEXT NOT NULL,
    species TEXT NOT NULL,
    body_json TEXT NOT NULL,
    palette_json TEXT NOT NULL,
    traits_json TEXT NOT NULL,
    longing TEXT NOT NULL,
    fear TEXT NOT NULL,
    favorite_place TEXT NOT NULL,
    birth_note TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts TEXT NOT NULL,
    kind TEXT NOT NULL,
    summary TEXT NOT NULL,
    data_json TEXT NOT NULL DEFAULT '{}',
    source TEXT NOT NULL DEFAULT 'world'
  );
  CREATE INDEX idx_events_ts ON events(ts);

  CREATE TABLE memories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts TEXT NOT NULL,
    text TEXT NOT NULL,
    importance REAL NOT NULL,
    kind TEXT NOT NULL DEFAULT 'experience',
    source_event_id INTEGER,
    last_recalled_at TEXT
  );
  CREATE INDEX idx_memories_ts ON memories(ts);

  CREATE TABLE beliefs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    text TEXT NOT NULL,
    confidence REAL NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE creature_profile (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    self_story TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE journal_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    mood TEXT,
    note_id INTEGER,
    offering_id INTEGER
  );
  CREATE INDEX idx_journal_ts ON journal_entries(ts);

  CREATE TABLE notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts TEXT NOT NULL,
    visitor_name TEXT,
    body TEXT NOT NULL,
    ip_hash TEXT NOT NULL,
    seen_at TEXT
  );
  CREATE INDEX idx_notes_ts ON notes(ts);

  CREATE TABLE offerings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts TEXT NOT NULL,
    visitor_name TEXT,
    item TEXT NOT NULL,
    body TEXT,
    ip_hash TEXT NOT NULL,
    seen_at TEXT
  );
  CREATE INDEX idx_offerings_ts ON offerings(ts);

  CREATE TABLE responses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts TEXT NOT NULL,
    note_id INTEGER,
    offering_id INTEGER,
    body TEXT NOT NULL
  );
  CREATE INDEX idx_responses_note ON responses(note_id);
  CREATE INDEX idx_responses_offering ON responses(offering_id);

  CREATE TABLE projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    intention TEXT NOT NULL,
    kind TEXT NOT NULL,
    stages_json TEXT NOT NULL,
    current_stage INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'active',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    completed_at TEXT
  );
  CREATE INDEX idx_projects_status ON projects(status);

  CREATE TABLE artifacts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    caption TEXT NOT NULL,
    spec_json TEXT NOT NULL,
    created_at TEXT NOT NULL,
    project_id INTEGER
  );
  CREATE INDEX idx_artifacts_ts ON artifacts(created_at);

  CREATE TABLE plans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts TEXT NOT NULL,
    trigger TEXT NOT NULL,
    model TEXT NOT NULL,
    thinking_effort TEXT,
    input_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    output_json TEXT,
    resolved_json TEXT,
    validation TEXT,
    started_at TEXT,
    ends_at TEXT
  );
  CREATE INDEX idx_plans_started ON plans(started_at);

  CREATE TABLE thoughts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts TEXT NOT NULL,
    plan_id INTEGER,
    body TEXT NOT NULL
  );
  CREATE INDEX idx_thoughts_ts ON thoughts(ts);

  CREATE TABLE usage (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts TEXT NOT NULL,
    kind TEXT NOT NULL,
    model TEXT NOT NULL,
    input_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX idx_usage_ts ON usage(ts);
  `,
];

export function migrate(db: Db): void {
  const current = Number((db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version);
  if (current >= MIGRATIONS.length) return;
  db.exec('BEGIN');
  try {
    for (let i = current; i < MIGRATIONS.length; i += 1) {
      db.exec(MIGRATIONS[i]);
    }
    db.exec(`PRAGMA user_version = ${MIGRATIONS.length}`);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function setupDb(db: Db): Db {
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 5000');
  migrate(db);
  return db;
}

export function openDb(dataDir: string, filename = 'poppop.db'): Db {
  mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, filename));
  try {
    db.exec('PRAGMA journal_mode = WAL');
  } catch {
    // In-memory databases do not support WAL; that is fine.
  }
  return setupDb(db);
}

export function openMemoryDb(): Db {
  return setupDb(new DatabaseSync(':memory:'));
}

export function transactional<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
