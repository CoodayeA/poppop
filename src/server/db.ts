import { DatabaseSync } from 'node:sqlite';
import { inferTraitsFromPrompt, syncStateWithTraits, type CreationTrait } from '../shared/interactive';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

export type Db = DatabaseSync;

export const MIGRATIONS: string[] = [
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
  `
  ALTER TABLE creature ADD COLUMN skills_json TEXT NOT NULL DEFAULT '{}';

  CREATE TABLE creations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    accent TEXT NOT NULL,
    anchor_place TEXT NOT NULL,
    anchor_x REAL NOT NULL DEFAULT 0,
    anchor_z REAL NOT NULL DEFAULT 0,
    data TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'active',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE INDEX idx_creations_status ON creations(status);
  CREATE INDEX idx_creations_updated ON creations(updated_at);

  CREATE TABLE creation_versions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    creation_id INTEGER NOT NULL,
    version INTEGER NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    accent TEXT NOT NULL,
    anchor_place TEXT NOT NULL,
    anchor_x REAL NOT NULL DEFAULT 0,
    anchor_z REAL NOT NULL DEFAULT 0,
    data TEXT NOT NULL,
    note TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX idx_creation_versions_creation ON creation_versions(creation_id);

  CREATE TABLE library_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts TEXT NOT NULL,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    url TEXT,
    summary TEXT NOT NULL,
    content TEXT NOT NULL DEFAULT '',
    query TEXT,
    source_path TEXT
  );
  CREATE INDEX idx_library_ts ON library_entries(ts);

  CREATE TABLE proposals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts TEXT NOT NULL,
    title TEXT NOT NULL,
    summary TEXT NOT NULL,
    diff TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'proposed',
    test_status TEXT NOT NULL DEFAULT 'not_run',
    test_output TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE gaze_frames (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts TEXT NOT NULL,
    angle TEXT NOT NULL,
    file_path TEXT NOT NULL,
    caption TEXT NOT NULL DEFAULT '',
    seen_at TEXT
  );
  CREATE INDEX idx_gaze_ts ON gaze_frames(ts);
  `,
  `
  ALTER TABLE proposals ADD COLUMN file_path TEXT NOT NULL DEFAULT '';
  ALTER TABLE proposals ADD COLUMN base_content TEXT NOT NULL DEFAULT '';
  ALTER TABLE proposals ADD COLUMN proposed_content TEXT NOT NULL DEFAULT '';
  ALTER TABLE proposals ADD COLUMN idea TEXT NOT NULL DEFAULT '';
  `,
  `
  ALTER TABLE notes ADD COLUMN sketch_json TEXT;

  CREATE TABLE reactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts TEXT NOT NULL,
    target_kind TEXT NOT NULL,
    target_id INTEGER NOT NULL,
    kind TEXT NOT NULL,
    actor_key TEXT NOT NULL,
    UNIQUE(target_kind, target_id, kind, actor_key)
  );
  CREATE INDEX idx_reactions_target ON reactions(target_kind, target_id);

  CREATE TABLE nudges (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts TEXT NOT NULL,
    kind TEXT NOT NULL,
    visitor_name TEXT,
    actor_key TEXT NOT NULL,
    seen_at TEXT
  );
  CREATE INDEX idx_nudges_ts ON nudges(ts);

  CREATE TABLE visitor_ties (
    actor_key TEXT PRIMARY KEY,
    display_name TEXT NOT NULL,
    is_caretaker INTEGER NOT NULL DEFAULT 0,
    interactions_count INTEGER NOT NULL DEFAULT 0,
    affinity_note TEXT NOT NULL DEFAULT '',
    last_seen_at TEXT NOT NULL
  );

  CREATE TABLE bench_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    started_at TEXT NOT NULL,
    ended_at TEXT,
    visitor_name TEXT,
    actor_key TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    turns_json TEXT NOT NULL DEFAULT '[]',
    summary TEXT
  );
  CREATE INDEX idx_bench_status ON bench_sessions(status);
  `,
  `
  CREATE TABLE neighbors (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    handle TEXT NOT NULL UNIQUE,
    slug TEXT NOT NULL,
    server_url TEXT,
    display_name TEXT NOT NULL,
    species TEXT NOT NULL,
    accent TEXT NOT NULL,
    stage TEXT NOT NULL DEFAULT 'hatchling',
    relationship TEXT NOT NULL DEFAULT 'acquaintance',
    visits_count INTEGER NOT NULL DEFAULT 0,
    last_visited_at TEXT,
    public_key TEXT,
    blocked INTEGER NOT NULL DEFAULT 0,
    introduced_by TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX idx_neighbors_handle ON neighbors(handle);

  CREATE TABLE postcards (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts TEXT NOT NULL,
    direction TEXT NOT NULL,
    peer_handle TEXT NOT NULL,
    peer_name TEXT NOT NULL,
    message TEXT NOT NULL,
    sketch_json TEXT,
    seen_at TEXT
  );
  CREATE INDEX idx_postcards_ts ON postcards(ts);

  CREATE TABLE visits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL UNIQUE,
    direction TEXT NOT NULL,
    peer_handle TEXT NOT NULL,
    peer_name TEXT NOT NULL,
    peer_appearance_json TEXT NOT NULL,
    peer_stage TEXT NOT NULL DEFAULT 'hatchling',
    status TEXT NOT NULL DEFAULT 'active',
    started_at TEXT NOT NULL,
    ended_at TEXT,
    turns_json TEXT NOT NULL DEFAULT '[]',
    summary TEXT
  );
  CREATE INDEX idx_visits_status ON visits(status);
  `,
  `
  ALTER TABLE creations ADD COLUMN anchor_y REAL NOT NULL DEFAULT 0;
  ALTER TABLE creations ADD COLUMN free_coords INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE creation_versions ADD COLUMN anchor_y REAL NOT NULL DEFAULT 0;
  ALTER TABLE creation_versions ADD COLUMN free_coords INTEGER NOT NULL DEFAULT 0;

  CREATE TABLE world_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    land_radius REAL NOT NULL DEFAULT 14,
    turf_color TEXT,
    earth_color TEXT,
    sky_tint TEXT,
    aurora_color TEXT,
    star_density REAL NOT NULL DEFAULT 1,
    planetary_ring INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE world_features (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    x REAL NOT NULL DEFAULT 0,
    y REAL NOT NULL DEFAULT 0,
    z REAL NOT NULL DEFAULT 0,
    spec_json TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'active',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX idx_world_features_status ON world_features(status, kind);

  CREATE TABLE expeditions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts TEXT NOT NULL,
    realm TEXT NOT NULL,
    destination TEXT NOT NULL,
    vessel TEXT NOT NULL,
    discovery TEXT NOT NULL,
    relic_title TEXT
  );
  CREATE INDEX idx_expeditions_ts ON expeditions(ts);
  `,
  `
  ALTER TABLE creature ADD COLUMN outfit_json TEXT;

  CREATE TABLE creature_abilities (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    description TEXT NOT NULL,
    visual TEXT NOT NULL DEFAULT 'none',
    created_at TEXT NOT NULL
  );

  CREATE TABLE wardrobe_outfits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    outfit_json TEXT NOT NULL,
    from_handle TEXT,
    from_name TEXT,
    note TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE companions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    species TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'friend',
    personality TEXT NOT NULL DEFAULT '',
    body_json TEXT NOT NULL,
    palette_json TEXT NOT NULL,
    outfit_json TEXT,
    home_x REAL NOT NULL DEFAULT 0,
    home_z REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'active',
    created_at TEXT NOT NULL
  );
  CREATE INDEX idx_companions_status ON companions(status);
  `,
  `
  CREATE TABLE landscape_traces (
    event_key TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    kind TEXT NOT NULL,
    summary TEXT NOT NULL
  );
  CREATE TABLE activity_outcomes (
    event_key TEXT PRIMARY KEY,
    completed_at TEXT NOT NULL,
    kind TEXT NOT NULL,
    summary TEXT NOT NULL
  );
  CREATE INDEX idx_landscape_traces_created_at ON landscape_traces(created_at);
  `,
  `
  CREATE TABLE landscape_finds (
    event_key TEXT PRIMARY KEY REFERENCES landscape_traces(event_key),
    created_at TEXT NOT NULL,
    owner_id INTEGER,
    place TEXT NOT NULL,
    discovered_at TEXT
  );
  INSERT INTO landscape_finds (event_key, created_at, place)
    SELECT event_key, created_at, 'old_tree' FROM landscape_traces WHERE kind = 'storm_glass';
  `,
  `
  CREATE TABLE landscape_pause_intervals (
    paused_at_ms INTEGER PRIMARY KEY,
    resumed_at_ms INTEGER NOT NULL
  );
  CREATE INDEX idx_unseen_ripples ON nudges(ts) WHERE kind = 'ripple' AND seen_at IS NULL;
  `,
  `
  CREATE TABLE world_parts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,
    patch TEXT NOT NULL,
    name TEXT NOT NULL,
    link_id INTEGER,
    contents INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    installed_at TEXT NOT NULL,
    removed_at TEXT
  );
  CREATE TABLE wonder_pages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at TEXT NOT NULL,
    question TEXT NOT NULL,
    guess TEXT NOT NULL,
    subject TEXT NOT NULL,
    expect TEXT NOT NULL,
    baseline INTEGER NOT NULL,
    check_after TEXT NOT NULL,
    result INTEGER,
    outcome TEXT,
    resolved_at TEXT
  );
  `,
  `
  ALTER TABLE world_parts ADD COLUMN shape TEXT;
  `,
  `
  CREATE TABLE home_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,
    source TEXT UNIQUE,
    label TEXT NOT NULL,
    maker TEXT NOT NULL,
    spot TEXT,
    created_at TEXT NOT NULL,
    placed_at TEXT,
    moves INTEGER NOT NULL DEFAULT 0
  );
  `,
  `
  ALTER TABLE memories ADD COLUMN source TEXT NOT NULL DEFAULT 'experience';
  ALTER TABLE memories ADD COLUMN cue TEXT;
  ALTER TABLE memories ADD COLUMN entity_ref TEXT;
  ALTER TABLE memories ADD COLUMN event_ref TEXT;

  CREATE TABLE memory_associations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    cue TEXT NOT NULL,
    memory_id INTEGER NOT NULL REFERENCES memories(id) ON DELETE CASCADE,
    strength REAL NOT NULL DEFAULT 0.6,
    updated_at TEXT NOT NULL,
    UNIQUE(cue, memory_id)
  );
  CREATE INDEX idx_memory_associations_cue ON memory_associations(cue);

  CREATE TABLE dreams (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    dream_key TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL,
    started_at TEXT NOT NULL,
    ends_at TEXT NOT NULL,
    seed INTEGER NOT NULL,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    motifs_json TEXT NOT NULL,
    broken_rule TEXT NOT NULL,
    transformation TEXT NOT NULL,
    waking_fragment TEXT,
    fragment_applied INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX idx_dreams_ends_at ON dreams(ends_at);
  `,
  `
  CREATE TABLE pets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    species TEXT NOT NULL DEFAULT 'pocket_kite',
    name TEXT,
    stage TEXT NOT NULL DEFAULT 'wild',
    home_place TEXT NOT NULL DEFAULT 'old_tree',
    current_place TEXT NOT NULL DEFAULT 'old_tree',
    x REAL NOT NULL DEFAULT 0,
    z REAL NOT NULL DEFAULT 0,
    interest TEXT NOT NULL DEFAULT 'wind_watch',
    trust_json TEXT NOT NULL DEFAULT '{}',
    favorite_places_json TEXT NOT NULL DEFAULT '["old_tree","hollow"]',
    learned_routines_json TEXT NOT NULL DEFAULT '[]',
    wind_squeak INTEGER NOT NULL DEFAULT 0,
    last_step_minute INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  `,
  `
  CREATE TABLE companion_state (
    companion_id INTEGER PRIMARY KEY REFERENCES companions(id) ON DELETE CASCADE,
    x REAL NOT NULL,
    z REAL NOT NULL,
    place TEXT NOT NULL DEFAULT 'hollow',
    mood TEXT NOT NULL DEFAULT 'settled',
    needs_json TEXT NOT NULL,
    preferences_json TEXT NOT NULL,
    knowledge_json TEXT NOT NULL DEFAULT '[]',
    errand_json TEXT NOT NULL,
    last_step_minute INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE resident_inventory (
    owner_key TEXT NOT NULL,
    item TEXT NOT NULL,
    qty INTEGER NOT NULL DEFAULT 0 CHECK (qty >= 0),
    reserved INTEGER NOT NULL DEFAULT 0 CHECK (reserved >= 0 AND reserved <= qty),
    updated_at TEXT NOT NULL,
    PRIMARY KEY (owner_key, item)
  );

  CREATE TABLE market_offers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    offer_key TEXT NOT NULL UNIQUE,
    seller_key TEXT NOT NULL,
    seller_name TEXT NOT NULL,
    buyer_key TEXT,
    give_item TEXT NOT NULL,
    give_qty INTEGER NOT NULL CHECK (give_qty > 0),
    want_item TEXT NOT NULL,
    want_qty INTEGER NOT NULL CHECK (want_qty > 0),
    status TEXT NOT NULL DEFAULT 'open',
    decline_reason TEXT,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    resolved_at TEXT
  );
  CREATE INDEX idx_market_offers_status ON market_offers(status);

  CREATE TABLE market_transfers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    transfer_key TEXT NOT NULL UNIQUE,
    kind TEXT NOT NULL,
    offer_id INTEGER REFERENCES market_offers(id),
    from_key TEXT NOT NULL,
    from_name TEXT NOT NULL,
    to_key TEXT NOT NULL,
    to_name TEXT NOT NULL,
    item TEXT NOT NULL,
    qty INTEGER NOT NULL CHECK (qty > 0),
    counter_item TEXT,
    counter_qty INTEGER,
    note TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX idx_market_transfers_created ON market_transfers(created_at);
  `,
  `
  CREATE TABLE chronicle_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    entry_key TEXT NOT NULL UNIQUE,
    ts TEXT NOT NULL,
    kind TEXT NOT NULL,
    place TEXT,
    participants_json TEXT NOT NULL DEFAULT '[]',
    cause TEXT NOT NULL,
    outcome TEXT NOT NULL,
    witness_scope TEXT NOT NULL DEFAULT 'witnessed',
    accounts_json TEXT NOT NULL DEFAULT '[]'
  );
  CREATE INDEX idx_chronicle_ts ON chronicle_entries(ts);

  CREATE TABLE flood_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_key TEXT NOT NULL UNIQUE,
    ts TEXT NOT NULL,
    slot_index INTEGER NOT NULL,
    hazard_intensity INTEGER NOT NULL,
    bank_height INTEGER NOT NULL DEFAULT 0,
    raised_shelves INTEGER NOT NULL DEFAULT 0,
    damaged_units INTEGER NOT NULL DEFAULT 0,
    path_closed INTEGER NOT NULL DEFAULT 0,
    repaired INTEGER NOT NULL DEFAULT 0,
    cause TEXT NOT NULL,
    outcome TEXT NOT NULL
  );

  CREATE TABLE bank_works (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,
    builder_key TEXT NOT NULL,
    builder_name TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE traditions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tradition_key TEXT NOT NULL UNIQUE,
    label TEXT NOT NULL,
    action_kind TEXT NOT NULL,
    place TEXT NOT NULL,
    founder_key TEXT NOT NULL,
    founder_name TEXT NOT NULL,
    stage TEXT NOT NULL DEFAULT 'habit',
    practitioners_json TEXT NOT NULL DEFAULT '[]',
    witnesses_json TEXT NOT NULL DEFAULT '[]',
    repetitions INTEGER NOT NULL DEFAULT 1,
    last_performed_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE apprenticeships (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    mentor_key TEXT NOT NULL,
    mentor_name TEXT NOT NULL,
    apprentice_key TEXT NOT NULL,
    apprentice_name TEXT NOT NULL,
    craft TEXT NOT NULL,
    sessions INTEGER NOT NULL DEFAULT 1,
    graduated INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE(apprentice_key, craft)
  );

  CREATE TABLE households (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    home_place TEXT NOT NULL DEFAULT 'hollow',
    members_json TEXT NOT NULL DEFAULT '[]',
    shared_pantry INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  `,
  `
  CREATE TABLE sky_contacts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    pair_ref TEXT NOT NULL UNIQUE,
    local_star_name TEXT NOT NULL,
    motif TEXT NOT NULL,
    stage TEXT NOT NULL DEFAULT 'odd',
    signal_count INTEGER NOT NULL DEFAULT 0,
    last_signal_at TEXT,
    peer_handle TEXT,
    peer_display_name TEXT,
    observations_json TEXT NOT NULL DEFAULT '[]',
    received_clues_json TEXT NOT NULL DEFAULT '[]',
    shared_clues_json TEXT NOT NULL DEFAULT '[]',
    quiet INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  `,
  `
  CREATE TABLE resident_lineages (
    resident_key TEXT PRIMARY KEY,
    display_name TEXT NOT NULL,
    birth_pattern_json TEXT NOT NULL,
    kin_parents_json TEXT NOT NULL DEFAULT '[]',
    care_parents_json TEXT NOT NULL DEFAULT '[]',
    influences_json TEXT NOT NULL DEFAULT '[]',
    generation INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );

  CREATE TABLE wishseeds (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    wishseed_key TEXT NOT NULL UNIQUE,
    parent_a_key TEXT NOT NULL,
    parent_b_key TEXT,
    parent_a_consent INTEGER NOT NULL DEFAULT 1,
    parent_b_consent INTEGER NOT NULL DEFAULT 0,
    child_name TEXT NOT NULL,
    birth_seed INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'growing',
    hatched_resident_key TEXT,
    created_at TEXT NOT NULL,
    hatched_at TEXT
  );

  CREATE TABLE resident_lifecycles (
    resident_key TEXT PRIMARY KEY,
    display_name TEXT NOT NULL,
    seasons_lived INTEGER NOT NULL DEFAULT 0,
    passage TEXT NOT NULL DEFAULT 'maturity',
    successor_key TEXT,
    departed_at TEXT,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE world_echoes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    echo_key TEXT NOT NULL UNIQUE,
    resident_key TEXT NOT NULL,
    resident_name TEXT NOT NULL,
    place TEXT NOT NULL,
    trigger_season TEXT NOT NULL DEFAULT 'autumn',
    gesture TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE law_eras (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    era_number INTEGER NOT NULL UNIQUE,
    law_key TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    author_name TEXT NOT NULL,
    previous_rule TEXT NOT NULL,
    new_rule TEXT NOT NULL,
    started_at TEXT NOT NULL,
    ended_at TEXT
  );

  CREATE TABLE discovered_mysteries (
    mystery_id TEXT PRIMARY KEY,
    discoverer TEXT NOT NULL,
    discovered_at TEXT NOT NULL
  );
  `,
  `
  CREATE TABLE pond_lanterns (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    visitor_name TEXT,
    color TEXT NOT NULL DEFAULT '#ffd584',
    message TEXT,
    x REAL NOT NULL,
    z REAL NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    seen_at TEXT
  );
  CREATE INDEX idx_pond_lanterns_expires ON pond_lanterns(expires_at);

  CREATE TABLE resident_feelings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    feeling TEXT NOT NULL,
    subject TEXT NOT NULL,
    cause TEXT NOT NULL,
    strength REAL NOT NULL DEFAULT 0.7,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX idx_resident_feelings_updated ON resident_feelings(updated_at);
  `,
  `
  ALTER TABLE offerings ADD COLUMN drop_x REAL;
  ALTER TABLE offerings ADD COLUMN drop_z REAL;
  ALTER TABLE offerings ADD COLUMN image_data TEXT;
  ALTER TABLE offerings ADD COLUMN verdict TEXT;
  ALTER TABLE offerings ADD COLUMN verdict_note TEXT;
  `,
  `
  ALTER TABLE memories ADD COLUMN tier TEXT NOT NULL DEFAULT 'short';
  ALTER TABLE memories ADD COLUMN category TEXT NOT NULL DEFAULT 'moment';
  ALTER TABLE memories ADD COLUMN recall_days_json TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE memories ADD COLUMN reinforcements INTEGER NOT NULL DEFAULT 0;
  UPDATE memories SET tier = 'long' WHERE importance >= 0.72;
  `,
  `
  ALTER TABLE creations ADD COLUMN created_by TEXT NOT NULL DEFAULT 'pop';
  ALTER TABLE creations ADD COLUMN source TEXT NOT NULL DEFAULT 'atelier';
  ALTER TABLE creations ADD COLUMN traits_json TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE creations ADD COLUMN parts_json TEXT NOT NULL DEFAULT '{}';
  ALTER TABLE creations ADD COLUMN collider_json TEXT;
  ALTER TABLE creations ADD COLUMN state_json TEXT NOT NULL DEFAULT '{}';
  ALTER TABLE creation_versions ADD COLUMN created_by TEXT;
  ALTER TABLE creation_versions ADD COLUMN traits_json TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE creation_versions ADD COLUMN parts_json TEXT NOT NULL DEFAULT '{}';
  ALTER TABLE creation_versions ADD COLUMN collider_json TEXT;
  `,
  `
  ALTER TABLE creations ADD COLUMN behavior_version INTEGER NOT NULL DEFAULT 0;
  `,
  `
  ALTER TABLE creations ADD COLUMN anchor_yaw REAL;
  `,
  `
  CREATE TABLE visitor_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at TEXT NOT NULL,
    visitor_name TEXT NOT NULL,
    visitor_key TEXT NOT NULL,
    kind TEXT NOT NULL,
    message TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'open',
    reply TEXT,
    fulfilled_at TEXT
  );
  CREATE INDEX idx_visitor_requests_status ON visitor_requests(status, id);
  CREATE INDEX idx_visitor_requests_key ON visitor_requests(visitor_key, status);
  `,
];

/**
 * One-time upgrade for creations conjured before behaviour traits existed: infer playable traits
 * from their title/description (and named shape parts) so old pieces like a "Bazooka" or
 * "Floating crystal chime" become playable too. New creations record behaviour_version = 1 so a
 * deliberately static object is never inferred later.
 */
export function backfillLegacyCreationBehaviors(db: Db): void {
  const rows = db
    .prepare('SELECT id, kind, title, description, data, traits_json FROM creations WHERE behavior_version = 0')
    .all() as { id: number; kind: string; title: string; description: string; data: string; traits_json: string }[];
  if (rows.length === 0) return;
  const update = db.prepare(
    'UPDATE creations SET traits_json = ?, parts_json = ?, state_json = ?, behavior_version = 1 WHERE id = ?',
  );
  for (const row of rows) {
    let existing: CreationTrait[] = [];
    try {
      const parsed = JSON.parse(row.traits_json || '[]');
      if (Array.isArray(parsed)) existing = parsed as CreationTrait[];
    } catch {
      existing = [];
    }
    const inferred = row.kind === 'web' ? { traits: [], parts: {}, collider: { type: 'sphere' as const, radius: 0.6 } } : inferTraitsFromPrompt(`${row.title} ${row.description}`);
    const traits = existing.length > 0 ? existing : inferred.traits;
    const parts: Record<string, { shape?: string }> = { ...inferred.parts };
    if (row.kind === 'object') {
      try {
        const spec = JSON.parse(row.data) as { shapes?: { part?: string }[] };
        for (const shape of spec.shapes ?? []) {
          if (shape.part && !parts[shape.part]) parts[shape.part] = { shape: shape.part };
        }
      } catch {
        // malformed old spec: ignore named parts
      }
    }
    update.run(JSON.stringify(traits), JSON.stringify(parts), JSON.stringify(syncStateWithTraits(traits, {})), row.id);
  }
}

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
  backfillLegacyCreationBehaviors(db);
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
