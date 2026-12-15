import type { Db } from '../db';
import {
  MAX_ABILITIES,
  MAX_WARDROBE,
  type AbilityVisual,
  type PlaceId,
  type SkillId,
} from '../../shared/catalog';
import type {
  Belief,
  BodySpec,
  CreatureAbility,
  CreatureRecord,
  Identity,
  OutfitSpec,
  ReflectionResponse,
  WardrobeItem,
} from '../../shared/types';
import { idOf } from './utils';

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
  outfit_json?: string | null;
  created_at: string;
};

function mapCreature(row: CreatureRow): CreatureRecord {
  let outfit: OutfitSpec | null = null;
  if (row.outfit_json) {
    try {
      outfit = JSON.parse(row.outfit_json) as OutfitSpec;
    } catch {
      outfit = null;
    }
  }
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
    outfit,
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

export function updateCreatureAppearance(
  db: Db,
  patch: { species?: string; body?: BodySpec; palette?: string[]; traits?: string[] },
): CreatureRecord | null {
  const current = getCreature(db);
  if (!current) return null;
  const nextSpecies = patch.species?.trim() ? patch.species.trim().slice(0, 40) : current.species;
  const nextBody = patch.body ?? current.body;
  const nextPalette = patch.palette && patch.palette.length >= 1 ? patch.palette : current.palette;
  const nextTraits = patch.traits && patch.traits.length >= 1 ? patch.traits.slice(0, 4) : current.traits;
  db.prepare(
    'UPDATE creature SET species = ?, body_json = ?, palette_json = ?, traits_json = ? WHERE id = 1',
  ).run(nextSpecies, JSON.stringify(nextBody), JSON.stringify(nextPalette), JSON.stringify(nextTraits));
  return getCreature(db);
}

export function setCreatureOutfit(db: Db, outfit: OutfitSpec | null): CreatureRecord | null {
  db.prepare('UPDATE creature SET outfit_json = ? WHERE id = 1').run(outfit ? JSON.stringify(outfit) : null);
  return getCreature(db);
}

export function addCreatureAbility(
  db: Db,
  input: { name: string; description: string; visual?: AbilityVisual; ts?: string },
): CreatureAbility {
  const ts = input.ts ?? new Date().toISOString();
  const cleanName = input.name.trim().slice(0, 60);
  const cleanDesc = input.description.trim().slice(0, 240);
  const visual = input.visual ?? 'none';

  const countRow = db.prepare('SELECT COUNT(*) AS count FROM creature_abilities').get() as { count: number };
  const existing = db.prepare('SELECT id FROM creature_abilities WHERE name = ?').get(cleanName) as
    | { id: number }
    | undefined;
  if (!existing && Number(countRow.count) >= MAX_ABILITIES) {
    db.prepare('DELETE FROM creature_abilities WHERE id = (SELECT id FROM creature_abilities ORDER BY id ASC LIMIT 1)').run();
  }

  db.prepare(
    `INSERT INTO creature_abilities (name, description, visual, created_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(name) DO UPDATE SET description = excluded.description, visual = excluded.visual`,
  ).run(cleanName, cleanDesc, visual, ts);
  const row = db.prepare('SELECT * FROM creature_abilities WHERE name = ?').get(cleanName) as {
    id: number;
    name: string;
    description: string;
    visual: string;
    created_at: string;
  };
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    visual: row.visual as AbilityVisual,
    createdAt: row.created_at,
  };
}

export function listCreatureAbilities(db: Db): CreatureAbility[] {
  const rows = db.prepare('SELECT * FROM creature_abilities ORDER BY id ASC').all() as unknown as {
    id: number;
    name: string;
    description: string;
    visual: string;
    created_at: string;
  }[];
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    visual: r.visual as AbilityVisual,
    createdAt: r.created_at,
  }));
}

export function addWardrobeOutfit(
  db: Db,
  input: {
    outfit: OutfitSpec;
    fromHandle?: string | null;
    fromName?: string | null;
    note?: string | null;
    ts?: string;
  },
): WardrobeItem {
  const ts = input.ts ?? new Date().toISOString();
  const result = db
    .prepare(
      `INSERT INTO wardrobe_outfits (outfit_json, from_handle, from_name, note, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .run(
      JSON.stringify(input.outfit),
      input.fromHandle ?? null,
      input.fromName ?? null,
      input.note ? input.note.slice(0, 240) : null,
      ts,
    );
  const total = db.prepare('SELECT COUNT(*) AS count FROM wardrobe_outfits').get() as { count: number };
  if (Number(total.count) > MAX_WARDROBE) {
    db.prepare(
      `DELETE FROM wardrobe_outfits WHERE id IN (SELECT id FROM wardrobe_outfits ORDER BY id ASC LIMIT ?)`,
    ).run(Number(total.count) - MAX_WARDROBE);
  }
  const row = db.prepare('SELECT * FROM wardrobe_outfits WHERE id = ?').get(idOf(result)) as {
    id: number;
    outfit_json: string;
    from_handle: string | null;
    from_name: string | null;
    note: string | null;
    created_at: string;
  };
  return {
    id: row.id,
    outfit: JSON.parse(row.outfit_json) as OutfitSpec,
    fromHandle: row.from_handle,
    fromName: row.from_name,
    note: row.note,
    createdAt: row.created_at,
  };
}

export function listWardrobeOutfits(db: Db, limit = 24): WardrobeItem[] {
  const rows = db
    .prepare('SELECT * FROM wardrobe_outfits ORDER BY id DESC LIMIT ?')
    .all(Math.max(1, Math.min(40, limit))) as unknown as {
      id: number;
      outfit_json: string;
      from_handle: string | null;
      from_name: string | null;
      note: string | null;
      created_at: string;
    }[];
  return rows.map((r) => ({
    id: r.id,
    outfit: JSON.parse(r.outfit_json) as OutfitSpec,
    fromHandle: r.from_handle,
    fromName: r.from_name,
    note: r.note,
    createdAt: r.created_at,
  }));
}

export const _typeGuard = {
  creatures: getCreature,
};
