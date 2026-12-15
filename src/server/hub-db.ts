import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import type { BenchPolicy, BiomeId, ClearingVisibility, ProviderId } from '../shared/catalog';
import type { PublicUser } from '../shared/types';
import type { ThinkingEffort } from './config';

export type HubDb = DatabaseSync;

const HUB_MIGRATIONS: string[] = [
  `
  CREATE TABLE users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user',
    created_at TEXT NOT NULL
  );

  CREATE TABLE sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX idx_sessions_user ON sessions(user_id);
  CREATE INDEX idx_sessions_expires ON sessions(expires_at);

  CREATE TABLE clearings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT NOT NULL UNIQUE COLLATE NOCASE,
    owner_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    db_path TEXT NOT NULL,
    is_flagship INTEGER NOT NULL DEFAULT 0,
    visibility TEXT NOT NULL DEFAULT 'public',
    directory_listed INTEGER NOT NULL DEFAULT 1,
    world_tz TEXT NOT NULL DEFAULT 'America/Chicago',
    brain_mode TEXT NOT NULL DEFAULT 'mock',
    provider TEXT NOT NULL DEFAULT 'deepseek',
    provider_base_url TEXT NOT NULL DEFAULT 'https://api.deepseek.com',
    provider_model TEXT NOT NULL DEFAULT 'deepseek-flash',
    api_key_enc TEXT,
    api_key_last4 TEXT,
    thinking_effort TEXT NOT NULL DEFAULT 'high',
    max_calls_per_hour INTEGER NOT NULL DEFAULT 18,
    max_calls_per_day INTEGER NOT NULL DEFAULT 120,
    max_tokens_per_day INTEGER NOT NULL DEFAULT 1000000,
    bench_talk_policy TEXT NOT NULL DEFAULT 'everyone',
    paused INTEGER NOT NULL DEFAULT 0,
    ed25519_public_key TEXT NOT NULL,
    ed25519_private_key_enc TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX idx_clearings_owner ON clearings(owner_user_id);
  CREATE INDEX idx_clearings_visibility ON clearings(visibility, directory_listed);
  `,
  `
  CREATE TABLE federation_nonces (
    nonce TEXT PRIMARY KEY,
    seen_at TEXT NOT NULL
  );
  CREATE INDEX idx_federation_nonces_seen ON federation_nonces(seen_at);

  CREATE TABLE directory_entries (
    handle TEXT PRIMARY KEY,
    slug TEXT NOT NULL,
    server_url TEXT,
    via_relay INTEGER NOT NULL DEFAULT 0,
    display_name TEXT NOT NULL,
    species TEXT NOT NULL,
    palette_json TEXT NOT NULL,
    stage TEXT NOT NULL DEFAULT 'hatchling',
    mood TEXT,
    act_label TEXT,
    owner_display_name TEXT NOT NULL DEFAULT 'self-hosted',
    public_key_pem TEXT NOT NULL,
    online INTEGER NOT NULL DEFAULT 1,
    last_seen_at TEXT NOT NULL
  );
  CREATE INDEX idx_directory_online ON directory_entries(online, last_seen_at);
  `,
  `
  ALTER TABLE clearings ADD COLUMN biome TEXT NOT NULL DEFAULT 'meadow';
  `,
];

export function migrateHubDb(db: HubDb): void {
  const current = Number((db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version);
  if (current >= HUB_MIGRATIONS.length) return;
  db.exec('BEGIN');
  try {
    for (let i = current; i < HUB_MIGRATIONS.length; i += 1) {
      db.exec(HUB_MIGRATIONS[i]);
    }
    db.exec(`PRAGMA user_version = ${HUB_MIGRATIONS.length}`);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function setupHubDb(db: HubDb): HubDb {
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 5000');
  migrateHubDb(db);
  return db;
}

export function openHubDb(dataDir: string, filename = 'hub.db'): HubDb {
  mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, filename));
  try {
    db.exec('PRAGMA journal_mode = WAL');
  } catch {
    // ignore
  }
  return setupHubDb(db);
}

export function openMemoryHubDb(): HubDb {
  return setupHubDb(new DatabaseSync(':memory:'));
}

// ---------------------------------------------------------------------------
// users & sessions

export interface UserRecord {
  id: number;
  username: string;
  email: string;
  displayName: string;
  passwordHash: string;
  role: 'admin' | 'user';
  createdAt: string;
}

type UserDbRow = {
  id: number;
  username: string;
  email: string;
  display_name: string;
  password_hash: string;
  role: string;
  created_at: string;
};

function mapUser(row: UserDbRow): UserRecord {
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    displayName: row.display_name,
    passwordHash: row.password_hash,
    role: row.role === 'admin' ? 'admin' : 'user',
    createdAt: row.created_at,
  };
}

export function toPublicUser(user: UserRecord): PublicUser {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    createdAt: user.createdAt,
  };
}

export function createUser(
  db: HubDb,
  input: {
    username: string;
    email: string;
    displayName: string;
    passwordHash: string;
    role?: 'admin' | 'user';
    ts?: string;
  },
): UserRecord {
  const ts = input.ts ?? new Date().toISOString();
  const result = db
    .prepare(
      `INSERT INTO users (username, email, display_name, password_hash, role, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.username,
      input.email.toLowerCase(),
      input.displayName,
      input.passwordHash,
      input.role ?? 'user',
      ts,
    );
  return getUserById(db, Number(result.lastInsertRowid))!;
}

export function getUserById(db: HubDb, id: number): UserRecord | null {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserDbRow | undefined;
  return row ? mapUser(row) : null;
}

export function getUserByUsername(db: HubDb, username: string): UserRecord | null {
  const row = db.prepare('SELECT * FROM users WHERE username = ?').get(username) as UserDbRow | undefined;
  return row ? mapUser(row) : null;
}

export function getUserByEmail(db: HubDb, email: string): UserRecord | null {
  const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email.toLowerCase()) as UserDbRow | undefined;
  return row ? mapUser(row) : null;
}

export function countUsers(db: HubDb): number {
  const row = db.prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number };
  return Number(row.count);
}

export function findUserByIdentifier(db: HubDb, identifier: string): UserRecord | null {
  const trimmed = identifier.trim();
  if (!trimmed) return null;
  if (trimmed.includes('@')) return getUserByEmail(db, trimmed);
  return getUserByUsername(db, trimmed);
}

export function createSession(
  db: HubDb,
  input: { userId: number; tokenHash: string; expiresAt: string; ts?: string },
): void {
  const ts = input.ts ?? new Date().toISOString();
  db.prepare(
    'INSERT INTO sessions (user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?)',
  ).run(input.userId, input.tokenHash, input.expiresAt, ts);
}

export function getSessionUser(db: HubDb, tokenHash: string, nowIso = new Date().toISOString()): UserRecord | null {
  const row = db
    .prepare(
      `SELECT u.* FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ?`,
    )
    .get(tokenHash, nowIso) as UserDbRow | undefined;
  return row ? mapUser(row) : null;
}

export function deleteSession(db: HubDb, tokenHash: string): void {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
}

export function pruneExpiredSessions(db: HubDb, nowIso = new Date().toISOString()): void {
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(nowIso);
}

// ---------------------------------------------------------------------------
// clearings

export interface ClearingRecord {
  id: number;
  slug: string;
  ownerUserId: number | null;
  dbPath: string;
  isFlagship: boolean;
  visibility: ClearingVisibility;
  biome: BiomeId;
  directoryListed: boolean;
  worldTz: string;
  brainMode: 'live' | 'mock';
  provider: ProviderId;
  providerBaseUrl: string;
  providerModel: string;
  apiKeyEnc: string | null;
  apiKeyLast4: string | null;
  thinkingEffort: ThinkingEffort;
  maxCallsPerHour: number;
  maxCallsPerDay: number;
  maxTokensPerDay: number;
  benchTalkPolicy: BenchPolicy;
  paused: boolean;
  ed25519PublicKey: string;
  ed25519PrivateKeyEnc: string;
  createdAt: string;
  updatedAt: string;
}

type ClearingDbRow = {
  id: number;
  slug: string;
  owner_user_id: number | null;
  db_path: string;
  is_flagship: number;
  visibility: string;
  biome?: string;
  directory_listed: number;
  world_tz: string;
  brain_mode: string;
  provider: string;
  provider_base_url: string;
  provider_model: string;
  api_key_enc: string | null;
  api_key_last4: string | null;
  thinking_effort: string;
  max_calls_per_hour: number;
  max_calls_per_day: number;
  max_tokens_per_day: number;
  bench_talk_policy: string;
  paused: number;
  ed25519_public_key: string;
  ed25519_private_key_enc: string;
  created_at: string;
  updated_at: string;
};

function mapClearing(row: ClearingDbRow): ClearingRecord {
  const visibility: ClearingVisibility =
    row.visibility === 'private' || row.visibility === 'unlisted' ? row.visibility : 'public';
  const provider: ProviderId =
    row.provider === 'openai' || row.provider === 'openrouter' || row.provider === 'custom'
      ? row.provider
      : 'deepseek';
  const thinkingEffort: ThinkingEffort =
    row.thinking_effort === 'low' || row.thinking_effort === 'max' ? row.thinking_effort : 'high';
  const benchTalkPolicy: BenchPolicy =
    row.bench_talk_policy === 'caretaker_only' || row.bench_talk_policy === 'off'
      ? row.bench_talk_policy
      : 'everyone';
  const validBiomes: BiomeId[] = ['meadow', 'autumn_grove', 'moonlit_fen', 'cherry_blossom', 'coastal_cove', 'alpine_glade'];
  const biome: BiomeId = validBiomes.includes(row.biome as BiomeId) ? (row.biome as BiomeId) : 'meadow';
  return {
    id: row.id,
    slug: row.slug,
    ownerUserId: row.owner_user_id,
    dbPath: row.db_path,
    isFlagship: row.is_flagship === 1,
    visibility,
    biome,
    directoryListed: row.directory_listed === 1,
    worldTz: row.world_tz,
    brainMode: row.brain_mode === 'live' ? 'live' : 'mock',
    provider,
    providerBaseUrl: row.provider_base_url,
    providerModel: row.provider_model,
    apiKeyEnc: row.api_key_enc,
    apiKeyLast4: row.api_key_last4,
    thinkingEffort,
    maxCallsPerHour: row.max_calls_per_hour,
    maxCallsPerDay: row.max_calls_per_day,
    maxTokensPerDay: row.max_tokens_per_day,
    benchTalkPolicy,
    paused: row.paused === 1,
    ed25519PublicKey: row.ed25519_public_key,
    ed25519PrivateKeyEnc: row.ed25519_private_key_enc,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function createClearingRecord(
  db: HubDb,
  input: {
    slug: string;
    ownerUserId: number | null;
    dbPath: string;
    isFlagship?: boolean;
    visibility?: ClearingVisibility;
    biome?: BiomeId;
    directoryListed?: boolean;
    worldTz: string;
    brainMode: 'live' | 'mock';
    provider: ProviderId;
    providerBaseUrl: string;
    providerModel: string;
    apiKeyEnc: string | null;
    apiKeyLast4: string | null;
    thinkingEffort: ThinkingEffort;
    maxCallsPerHour: number;
    maxCallsPerDay: number;
    maxTokensPerDay: number;
    benchTalkPolicy?: BenchPolicy;
    paused?: boolean;
    ed25519PublicKey: string;
    ed25519PrivateKeyEnc: string;
    ts?: string;
  },
): ClearingRecord {
  const ts = input.ts ?? new Date().toISOString();
  const result = db
    .prepare(
      `INSERT INTO clearings (
        slug, owner_user_id, db_path, is_flagship, visibility, biome, directory_listed, world_tz,
        brain_mode, provider, provider_base_url, provider_model, api_key_enc, api_key_last4,
        thinking_effort, max_calls_per_hour, max_calls_per_day, max_tokens_per_day,
        bench_talk_policy, paused, ed25519_public_key, ed25519_private_key_enc,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      input.slug.toLowerCase(),
      input.ownerUserId,
      input.dbPath,
      input.isFlagship ? 1 : 0,
      input.visibility ?? 'public',
      input.biome ?? 'meadow',
      input.directoryListed === false ? 0 : 1,
      input.worldTz,
      input.brainMode,
      input.provider,
      input.providerBaseUrl,
      input.providerModel,
      input.apiKeyEnc,
      input.apiKeyLast4,
      input.thinkingEffort,
      input.maxCallsPerHour,
      input.maxCallsPerDay,
      input.maxTokensPerDay,
      input.benchTalkPolicy ?? 'everyone',
      input.paused ? 1 : 0,
      input.ed25519PublicKey,
      input.ed25519PrivateKeyEnc,
      ts,
      ts,
    );
  return getClearingById(db, Number(result.lastInsertRowid))!;
}

export function getClearingById(db: HubDb, id: number): ClearingRecord | null {
  const row = db.prepare('SELECT * FROM clearings WHERE id = ?').get(id) as ClearingDbRow | undefined;
  return row ? mapClearing(row) : null;
}

export function getClearingBySlug(db: HubDb, slug: string): ClearingRecord | null {
  const row = db.prepare('SELECT * FROM clearings WHERE slug = ?').get(slug.toLowerCase()) as ClearingDbRow | undefined;
  return row ? mapClearing(row) : null;
}

export function getFlagshipClearing(db: HubDb): ClearingRecord | null {
  const row = db.prepare('SELECT * FROM clearings WHERE is_flagship = 1 ORDER BY id ASC LIMIT 1').get() as
    | ClearingDbRow
    | undefined;
  return row ? mapClearing(row) : null;
}

export function listClearingRecords(db: HubDb): ClearingRecord[] {
  const rows = db.prepare('SELECT * FROM clearings ORDER BY is_flagship DESC, id ASC').all() as unknown as ClearingDbRow[];
  return rows.map(mapClearing);
}

export function listClearingsByOwner(db: HubDb, ownerUserId: number): ClearingRecord[] {
  const rows = db
    .prepare('SELECT * FROM clearings WHERE owner_user_id = ? ORDER BY is_flagship DESC, id ASC')
    .all(ownerUserId) as unknown as ClearingDbRow[];
  return rows.map(mapClearing);
}

export function countClearingsByOwner(db: HubDb, ownerUserId: number): number {
  const row = db
    .prepare('SELECT COUNT(*) AS count FROM clearings WHERE owner_user_id = ?')
    .get(ownerUserId) as { count: number };
  return Number(row.count);
}

export function countAllClearings(db: HubDb): number {
  const row = db.prepare('SELECT COUNT(*) AS count FROM clearings').get() as { count: number };
  return Number(row.count);
}

export function updateClearingRecord(
  db: HubDb,
  slug: string,
  patch: Partial<{
    visibility: ClearingVisibility;
    biome: BiomeId;
    directoryListed: boolean;
    worldTz: string;
    brainMode: 'live' | 'mock';
    provider: ProviderId;
    providerBaseUrl: string;
    providerModel: string;
    apiKeyEnc: string | null;
    apiKeyLast4: string | null;
    thinkingEffort: ThinkingEffort;
    maxCallsPerHour: number;
    maxCallsPerDay: number;
    maxTokensPerDay: number;
    benchTalkPolicy: BenchPolicy;
    paused: boolean;
    ownerUserId: number | null;
  }>,
  ts = new Date().toISOString(),
): ClearingRecord | null {
  const existing = getClearingBySlug(db, slug);
  if (!existing) return null;
  const next = {
    visibility: patch.visibility ?? existing.visibility,
    biome: patch.biome ?? existing.biome,
    directoryListed: patch.directoryListed ?? existing.directoryListed,
    worldTz: patch.worldTz ?? existing.worldTz,
    brainMode: patch.brainMode ?? existing.brainMode,
    provider: patch.provider ?? existing.provider,
    providerBaseUrl: patch.providerBaseUrl ?? existing.providerBaseUrl,
    providerModel: patch.providerModel ?? existing.providerModel,
    apiKeyEnc: patch.apiKeyEnc !== undefined ? patch.apiKeyEnc : existing.apiKeyEnc,
    apiKeyLast4: patch.apiKeyLast4 !== undefined ? patch.apiKeyLast4 : existing.apiKeyLast4,
    thinkingEffort: patch.thinkingEffort ?? existing.thinkingEffort,
    maxCallsPerHour: patch.maxCallsPerHour ?? existing.maxCallsPerHour,
    maxCallsPerDay: patch.maxCallsPerDay ?? existing.maxCallsPerDay,
    maxTokensPerDay: patch.maxTokensPerDay ?? existing.maxTokensPerDay,
    benchTalkPolicy: patch.benchTalkPolicy ?? existing.benchTalkPolicy,
    paused: patch.paused ?? existing.paused,
    ownerUserId: patch.ownerUserId !== undefined ? patch.ownerUserId : existing.ownerUserId,
  };
  db.prepare(
    `UPDATE clearings SET
      visibility = ?, biome = ?, directory_listed = ?, world_tz = ?, brain_mode = ?,
      provider = ?, provider_base_url = ?, provider_model = ?,
      api_key_enc = ?, api_key_last4 = ?, thinking_effort = ?,
      max_calls_per_hour = ?, max_calls_per_day = ?, max_tokens_per_day = ?,
      bench_talk_policy = ?, paused = ?, owner_user_id = ?, updated_at = ?
     WHERE id = ?`,
  ).run(
    next.visibility,
    next.biome,
    next.directoryListed ? 1 : 0,
    next.worldTz,
    next.brainMode,
    next.provider,
    next.providerBaseUrl,
    next.providerModel,
    next.apiKeyEnc,
    next.apiKeyLast4,
    next.thinkingEffort,
    next.maxCallsPerHour,
    next.maxCallsPerDay,
    next.maxTokensPerDay,
    next.benchTalkPolicy,
    next.paused ? 1 : 0,
    next.ownerUserId,
    ts,
    existing.id,
  );
  return getClearingById(db, existing.id);
}

export function deleteClearingRecord(db: HubDb, slug: string): boolean {
  const result = db.prepare('DELETE FROM clearings WHERE slug = ?').run(slug.toLowerCase());
  return Number(result.changes) > 0;
}

// ---------------------------------------------------------------------------
// federation nonces & directory

export function recordFederationNonce(db: HubDb, nonce: string, nowIso = new Date().toISOString()): boolean {
  const cutoffIso = new Date(Date.parse(nowIso) - 15 * 60_000).toISOString();
  db.prepare('DELETE FROM federation_nonces WHERE seen_at < ?').run(cutoffIso);
  try {
    db.prepare('INSERT INTO federation_nonces (nonce, seen_at) VALUES (?, ?)').run(nonce, nowIso);
    return true;
  } catch {
    return false;
  }
}

export interface DirectoryEntryRecord {
  handle: string;
  slug: string;
  serverUrl: string | null;
  viaRelay: boolean;
  displayName: string;
  species: string;
  palette: string[];
  stage: import('../shared/catalog').GrowthStage;
  mood: string | null;
  actLabel: string | null;
  ownerDisplayName: string;
  publicKeyPem: string;
  online: boolean;
  lastSeenAt: string;
}

export function upsertDirectoryEntry(
  db: HubDb,
  entry: {
    handle: string;
    slug: string;
    serverUrl?: string | null;
    viaRelay?: boolean;
    displayName: string;
    species: string;
    palette: string[];
    stage?: import('../shared/catalog').GrowthStage;
    mood?: string | null;
    actLabel?: string | null;
    ownerDisplayName?: string;
    publicKeyPem: string;
    online?: boolean;
    lastSeenAt?: string;
  },
): void {
  const nowIso = entry.lastSeenAt ?? new Date().toISOString();
  db.prepare(
    `INSERT INTO directory_entries (
       handle, slug, server_url, via_relay, display_name, species, palette_json,
       stage, mood, act_label, owner_display_name, public_key_pem, online, last_seen_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(handle) DO UPDATE SET
       slug = excluded.slug,
       server_url = excluded.server_url,
       via_relay = excluded.via_relay,
       display_name = excluded.display_name,
       species = excluded.species,
       palette_json = excluded.palette_json,
       stage = excluded.stage,
       mood = excluded.mood,
       act_label = excluded.act_label,
       owner_display_name = excluded.owner_display_name,
       public_key_pem = excluded.public_key_pem,
       online = excluded.online,
       last_seen_at = excluded.last_seen_at`,
  ).run(
    entry.handle,
    entry.slug,
    entry.serverUrl ?? null,
    entry.viaRelay ? 1 : 0,
    entry.displayName,
    entry.species,
    JSON.stringify(entry.palette),
    entry.stage ?? 'hatchling',
    entry.mood ?? null,
    entry.actLabel ?? null,
    entry.ownerDisplayName ?? 'self-hosted',
    entry.publicKeyPem,
    entry.online === false ? 0 : 1,
    nowIso,
  );
}

export function setDirectoryEntryOnline(db: HubDb, handle: string, online: boolean): void {
  db.prepare('UPDATE directory_entries SET online = ?, last_seen_at = ? WHERE handle = ?').run(
    online ? 1 : 0,
    new Date().toISOString(),
    handle,
  );
}

export function getDirectoryEntry(db: HubDb, handle: string): DirectoryEntryRecord | null {
  const r = db.prepare('SELECT * FROM directory_entries WHERE handle = ?').get(handle) as
    | {
        handle: string;
        slug: string;
        server_url: string | null;
        via_relay: number;
        display_name: string;
        species: string;
        palette_json: string;
        stage: import('../shared/catalog').GrowthStage;
        mood: string | null;
        act_label: string | null;
        owner_display_name: string;
        public_key_pem: string;
        online: number;
        last_seen_at: string;
      }
    | undefined;
  if (!r) return null;
  let palette: string[] = [];
  try {
    palette = JSON.parse(r.palette_json) as string[];
  } catch {
    palette = [];
  }
  return {
    handle: r.handle,
    slug: r.slug,
    serverUrl: r.server_url,
    viaRelay: r.via_relay === 1,
    displayName: r.display_name,
    species: r.species,
    palette,
    stage: r.stage,
    mood: r.mood,
    actLabel: r.act_label,
    ownerDisplayName: r.owner_display_name,
    publicKeyPem: r.public_key_pem,
    online: r.online === 1,
    lastSeenAt: r.last_seen_at,
  };
}

export function listOnlineDirectoryEntries(db: HubDb, limit = 100): DirectoryEntryRecord[] {
  const rows = db
    .prepare('SELECT * FROM directory_entries WHERE online = 1 ORDER BY last_seen_at DESC LIMIT ?')
    .all(limit) as {
      handle: string;
      slug: string;
      server_url: string | null;
      via_relay: number;
      display_name: string;
      species: string;
      palette_json: string;
      stage: import('../shared/catalog').GrowthStage;
      mood: string | null;
      act_label: string | null;
      owner_display_name: string;
      public_key_pem: string;
      online: number;
      last_seen_at: string;
    }[];
  return rows.map((r) => {
    let palette: string[] = [];
    try {
      palette = JSON.parse(r.palette_json) as string[];
    } catch {
      palette = [];
    }
    return {
      handle: r.handle,
      slug: r.slug,
      serverUrl: r.server_url,
      viaRelay: r.via_relay === 1,
      displayName: r.display_name,
      species: r.species,
      palette,
      stage: r.stage,
      mood: r.mood,
      actLabel: r.act_label,
      ownerDisplayName: r.owner_display_name,
      publicKeyPem: r.public_key_pem,
      online: r.online === 1,
      lastSeenAt: r.last_seen_at,
    };
  });
}
