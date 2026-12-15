/**
 * Server persistence and settlement for the clearing's expressive Pocket Kite pet.
 */
import type { Db } from './db';
import * as repo from './repo';
import type { PlaceId } from '../shared/catalog';
import { computeSky, legacyWeather, MAX_LANDSCAPE_CATCHUP_MS, type WeatherContext } from '../shared/world-clock';
import { MINUTE_MS } from '../shared/watershed';
import {
  describePetInterest,
  describePetStage,
  initialPet,
  stepPet,
  type PetInterest,
  type PetSpecies,
  type PetStage,
  type PetState,
} from '../shared/pet';

interface PetDbRow {
  id: number;
  species: string;
  name: string | null;
  stage: string;
  home_place: string;
  current_place: string;
  x: number;
  z: number;
  interest: string;
  trust_json: string;
  favorite_places_json: string;
  learned_routines_json: string;
  wind_squeak: number;
  last_step_minute: number;
  created_at: string;
}

function mapPet(r: PetDbRow): PetState {
  return {
    id: r.id,
    species: r.species as PetSpecies,
    name: r.name,
    stage: r.stage as PetStage,
    homePlace: r.home_place as PlaceId,
    currentPlace: r.current_place as PlaceId,
    x: r.x,
    z: r.z,
    interest: r.interest as PetInterest,
    trust: JSON.parse(r.trust_json) as Record<string, number>,
    favoritePlaces: JSON.parse(r.favorite_places_json) as PlaceId[],
    learnedRoutines: JSON.parse(r.learned_routines_json) as string[],
    windSqueak: r.wind_squeak === 1,
    lastStepMinute: r.last_step_minute,
    createdAt: r.created_at,
  };
}

export function ensureClearingPet(db: Db, seed: number, nowMs: number): PetState {
  const existing = db.prepare('SELECT * FROM pets ORDER BY id ASC LIMIT 1').get() as PetDbRow | undefined;
  if (existing) return mapPet(existing);
  const minute = Math.floor(nowMs / MINUTE_MS);
  const init = initialPet(seed, minute, new Date(nowMs).toISOString());
  const res = db
    .prepare(
      `INSERT INTO pets (
        species, name, stage, home_place, current_place, x, z, interest,
        trust_json, favorite_places_json, learned_routines_json, wind_squeak,
        last_step_minute, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      init.species,
      init.name,
      init.stage,
      init.homePlace,
      init.currentPlace,
      init.x,
      init.z,
      init.interest,
      JSON.stringify(init.trust),
      JSON.stringify(init.favoritePlaces),
      JSON.stringify(init.learnedRoutines),
      init.windSqueak ? 1 : 0,
      init.lastStepMinute,
      init.createdAt,
    );
  const row = db.prepare('SELECT * FROM pets WHERE id = ?').get(Number(res.lastInsertRowid)) as unknown as PetDbRow;
  return mapPet(row);
}

export function getClearingPet(db: Db): PetState | null {
  const row = db.prepare('SELECT * FROM pets ORDER BY id ASC LIMIT 1').get() as PetDbRow | undefined;
  return row ? mapPet(row) : null;
}

export function namePet(db: Db, petId: number, name: string): PetState | null {
  const clean = name.trim().slice(0, 32);
  if (!clean) return null;
  db.prepare('UPDATE pets SET name = ? WHERE id = ?').run(clean, petId);
  const row = db.prepare('SELECT * FROM pets WHERE id = ?').get(petId) as PetDbRow | undefined;
  return row ? mapPet(row) : null;
}

export function savePet(db: Db, pet: PetState): void {
  db.prepare(
    `UPDATE pets SET
       name = ?, stage = ?, home_place = ?, current_place = ?, x = ?, z = ?,
       interest = ?, trust_json = ?, favorite_places_json = ?, learned_routines_json = ?,
       wind_squeak = ?, last_step_minute = ?
     WHERE id = ?`,
  ).run(
    pet.name,
    pet.stage,
    pet.homePlace,
    pet.currentPlace,
    pet.x,
    pet.z,
    pet.interest,
    JSON.stringify(pet.trust),
    JSON.stringify(pet.favoritePlaces),
    JSON.stringify(pet.learnedRoutines),
    pet.windSqueak ? 1 : 0,
    pet.lastStepMinute,
    pet.id,
  );
}

/**
 * Advances the clearing's Pocket Kite up to `nowMs`, skipping administrative pauses
 * and capping catch-up to 24 hours.
 */
export function settlePet(
  db: Db,
  ctx: WeatherContext,
  nowMs: number,
  nearbyResidents: Array<{ key: string; place: PlaceId; calm: boolean }>,
): PetState {
  let pet = ensureClearingPet(db, ctx.seed, nowMs);
  const endMinute = Math.floor(nowMs / MINUTE_MS);
  const floorMinute = Math.floor((nowMs - MAX_LANDSCAPE_CATCHUP_MS) / MINUTE_MS);
  if (pet.lastStepMinute < floorMinute) {
    pet = { ...pet, lastStepMinute: floorMinute };
  }
  if (pet.lastStepMinute >= endMinute) return pet;

  const softScrapsOut =
    (db.prepare('SELECT COUNT(*) AS n FROM offerings WHERE seen_at IS NOT NULL').get() as { n: number }).n > 0;
  const pauseStmt = db.prepare(
    'SELECT resumed_at_ms AS r FROM landscape_pause_intervals WHERE paused_at_ms <= ? AND resumed_at_ms > ? ORDER BY resumed_at_ms DESC LIMIT 1',
  );

  // Evaluate in 5-minute strides during catch-up so long catch-ups stay fast while still responsive.
  let minute = pet.lastStepMinute;
  while (minute < endMinute) {
    minute = Math.min(endMinute, minute + 1);
    const ms = minute * MINUTE_MS;
    const paused = pauseStmt.get(ms, ms) as { r: number } | undefined;
    if (paused) {
      minute = Math.min(endMinute, Math.ceil(paused.r / MINUTE_MS));
      pet = { ...pet, lastStepMinute: minute };
      continue;
    }
    const sky = computeSky(ctx, ms);
    const nextSky = computeSky(ctx, ms + 30 * MINUTE_MS);
    const windChanging = sky.weather.condition !== nextSky.weather.condition;
    const isDusk = sky.bodies.sun.altitude > -0.15 && sky.bodies.sun.altitude < 0.18;
    const isRainy = legacyWeather(sky.weather.condition) === 'rain';
    const isSunny = sky.bodies.sun.altitude > 0.15 && sky.weather.cloudCover < 0.45 && !isRainy;

    const result = stepPet(pet, {
      seed: ctx.seed,
      minute,
      windChanging,
      isDusk,
      isSunny,
      isRainy,
      nearbyResidents,
      softScrapsOut,
    });
    pet = result.state;

    if (result.ribbonGiftTo) {
      const ts = new Date(ms).toISOString();
      const label = pet.name ?? 'the pocket kite';
      repo.addEvent(db, {
        ts,
        kind: 'pet_bond',
        summary: `${label} dropped a bright ribbon beside ${result.ribbonGiftTo === 'founder' ? 'the Hollow doorstep' : 'a neighbor'} and stayed nearby.`,
        data: { petId: pet.id, resident: result.ribbonGiftTo },
        source: 'world',
      });
      if (result.ribbonGiftTo === 'founder') {
        repo.addMemoriesWithMeta(
          db,
          [{ text: `A pocket kite brought a ribbon to the doorstep and chose to stay nearby.`, importance: 0.7, cue: 'ribbon', entityRef: `pet:${pet.id}` }],
          ts,
        );
      }
    }
  }

  savePet(db, pet);
  return pet;
}

export function describePetForWake(db: Db): string | null {
  const pet = getClearingPet(db);
  if (!pet) return null;
  const label = pet.name ? `${pet.name} the pocket kite` : 'a wild pocket kite with ribbon ears';
  const trust = pet.trust.founder ?? 0;
  return `${label} (${describePetStage(pet.stage)}, trust ${trust}/100) is near ${pet.currentPlace.replace(/_/g, ' ')}, ${describePetInterest(pet.interest)}${pet.windSqueak ? ' — squeaking softly as the wind shifts' : ''}.`;
}
