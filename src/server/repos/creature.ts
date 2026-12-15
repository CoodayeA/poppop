import type { Db } from '../db';
import type { PlaceId, SkillId } from '../../shared/catalog';
import type { Belief, BodySpec, CreatureRecord, Identity, ReflectionResponse } from '../../shared/types';

// ---------------------------------------------------------------------------
// meta & mood

export function getMeta(db: Db, key: string): string | null {
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as
    | { value: string }
    | undefined;
  return row ? row.value : null;
}

export function setMeta(db: Db, key: string, value: string): void {
  db.prepare(
    'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  ).run(key, value);
}

export function getMood(db: Db): string | null {
  return getMeta(db, 'mood');
}

export function setMood(db: Db, mood: string | null): void {
  if (mood === null) {
    db.prepare('DELETE FROM meta WHERE key = ?').run('mood');
  } else {
    setMeta(db, 'mood', mood);
  }
}

// ---------------------------------------------------------------------------
// creature, profile, beliefs & skills

type CreatureRow = {
  id: number;
  name: string;
  species: string;
  body_json: string;
  palette_json: string;
  traits_json: string;
  longing: string;
  fear: string;
  favorite_place: string;
  birth_note: string;
  created_at: string;
};

function mapCreature(row: CreatureRow): CreatureRecord {
  return {
    id: row.id,
    name: row.name,
    species: row.species,
    body: JSON.parse(row.body_json) as BodySpec,
    palette: JSON.parse(row.palette_json) as string[],
    traits: JSON.parse(row.traits_json) as string[],
    longing: row.longing,
    fear: row.fear,
    favoritePlace: row.favorite_place as PlaceId,
    birthNote: row.birth_note,
    createdAt: row.created_at,
  };
}

export function getCreature(db: Db): CreatureRecord | null {
  const row = db.prepare('SELECT * FROM creature WHERE id = 1').get() as CreatureRow | undefined;
  return row ? mapCreature(row) : null;
}

export function saveCreature(db: Db, identity: Identity, ts = new Date().toISOString()): CreatureRecord {
  db.prepare(
    `INSERT INTO creature (id, name, species, body_json, palette_json, traits_json, longing, fear, favorite_place, birth_note, created_at)
     VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       species = excluded.species,
       body_json = excluded.body_json,
       palette_json = excluded.palette_json,
       traits_json = excluded.traits_json,
       longing = excluded.longing,
       fear = excluded.fear,
       favorite_place = excluded.favorite_place,
       birth_note = excluded.birth_note`,
  ).run(
    identity.name,
    identity.species,
    JSON.stringify(identity.body),
    JSON.stringify(identity.palette),
    JSON.stringify(identity.traits),
    identity.longing,
    identity.fear,
    identity.favorite_place,
    identity.birth_note,
    ts,
  );
  const creature = getCreature(db);
  if (!creature) throw new Error('Failed to save creature');
  return creature;
}

export function getProfile(db: Db): { selfStory: string; updatedAt: string } | null {
  const row = db.prepare('SELECT self_story, updated_at FROM creature_profile WHERE id = 1').get() as
    | { self_story: string; updated_at: string }
    | undefined;
  return row ? { selfStory: row.self_story, updatedAt: row.updated_at } : null;
}

export function saveProfile(db: Db, selfStory: string, ts = new Date().toISOString()): void {
  db.prepare(
    `INSERT INTO creature_profile (id, self_story, updated_at) VALUES (1, ?, ?)
     ON CONFLICT(id) DO UPDATE SET self_story = excluded.self_story, updated_at = excluded.updated_at`,
  ).run(selfStory, ts);
}

export function getBeliefs(db: Db): Belief[] {
  const rows = db.prepare('SELECT id, text, confidence FROM beliefs ORDER BY confidence DESC, id ASC').all() as unknown as {
    id: number;
    text: string;
    confidence: number;
  }[];
  return rows.map((r) => ({ id: r.id, text: r.text, confidence: r.confidence }));
}

export function replaceBeliefs(
  db: Db,
  beliefs: { text: string; confidence: number }[],
  ts = new Date().toISOString(),
): void {
  db.prepare('DELETE FROM beliefs').run();
  const insert = db.prepare('INSERT INTO beliefs (text, confidence, updated_at) VALUES (?, ?, ?)');
  for (const belief of beliefs.slice(0, 16)) {
    insert.run(belief.text.slice(0, 240), Math.min(1, Math.max(0, belief.confidence)), ts);
  }
}

export function applyReflection(db: Db, reflection: ReflectionResponse, ts = new Date().toISOString()): void {
  replaceBeliefs(db, reflection.beliefs, ts);
  saveProfile(db, reflection.self_story.slice(0, 2000), ts);
}

export function getCreatureSkills(db: Db): Partial<Record<SkillId, number>> {
  const row = db.prepare('SELECT skills_json FROM creature WHERE id = 1').get() as { skills_json: string } | undefined;
  if (!row) return {};
  try {
    const parsed = JSON.parse(row.skills_json) as Record<string, unknown>;
    const result: Partial<Record<SkillId, number>> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === 'number' && Number.isFinite(value)) result[key as SkillId] = Math.max(0, value);
    }
    return result;
  } catch {
    return {};
  }
}

export function saveCreatureSkills(db: Db, skills: Partial<Record<SkillId, number>>): void {
  db.prepare('UPDATE creature SET skills_json = ? WHERE id = 1').run(JSON.stringify(skills));
}

export const _typeGuard = {
  creatures: getCreature,
};
