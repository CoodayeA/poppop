import { EVOLUTION_EPOCHS, type EvolutionEpoch } from '../shared/catalog';
import type { EvolutionInfo } from '../shared/types';
import type { Db } from './db';
import { getGrowthInfo } from './growth';
import * as repo from './repo';

export type EvolutionCapability =
  | 'atelier'
  | 'atelier_free_coords'
  | 'self_evolve'
  | 'gift_outfit'
  | 'earth_shaping'
  | 'cities_and_companions'
  | 'expedition'
  | 'cosmos_godhood';

export function canUseAction(epoch: EvolutionEpoch, capability: EvolutionCapability): boolean {
  switch (capability) {
    case 'atelier':
    case 'self_evolve':
      return epoch >= 1;
    case 'atelier_free_coords':
    case 'earth_shaping':
    case 'gift_outfit':
      return epoch >= 2;
    case 'cities_and_companions':
    case 'expedition':
      return epoch >= 3;
    case 'cosmos_godhood':
      return epoch >= 4;
  }
}

/**
 * Works out the creature's epoch: the stored epoch, raised by anything it has since earned.
 * Read-only, so a page load never silently uses up the moment the creature notices it has grown;
 * `recordEvolution` saves the rise during a wake.
 */
export function computeEvolutionInfo(
  db: Db,
  now = new Date(),
  minEpochFloor?: EvolutionEpoch,
): EvolutionInfo & { storedEpoch: EvolutionEpoch } {
  const creature = repo.getCreature(db);
  const storedRaw = Number(repo.getMeta(db, 'evolution_epoch') ?? '0');
  const storedEpoch = Math.max(0, Math.min(4, Number.isFinite(storedRaw) ? Math.floor(storedRaw) : 0)) as EvolutionEpoch;

  let unlocked: EvolutionEpoch = storedEpoch;
  if (creature) {
    const growth = getGrowthInfo(db, now);
    const xp = growth?.xp ?? 0;
    const ageHours = growth?.ageHours ?? 0;
    const wakeCount = repo.countRealWakes(db);
    const libraryCount = repo.countRows(db, 'library_entries');
    const creationsCount = repo.countRows(db, 'creations', "status = 'active'");
    const worldFeaturesCount = repo.listWorldFeatures(db, 64).length;
    const expeditionsCount = repo.countRows(db, 'expeditions');

    if (xp >= 25 || (wakeCount >= 3 && libraryCount >= 1)) {
      unlocked = Math.max(unlocked, 1) as EvolutionEpoch;
    }
    if (xp >= 90 && (wakeCount >= 6 || creationsCount >= 2)) {
      unlocked = Math.max(unlocked, 2) as EvolutionEpoch;
    }
    if (xp >= 220 && (ageHours >= 6 || wakeCount >= 12)) {
      unlocked = Math.max(unlocked, 3) as EvolutionEpoch;
    }
    if (
      xp >= 450 &&
      ageHours >= 24 &&
      worldFeaturesCount >= 3 &&
      (libraryCount >= 3 || expeditionsCount >= 2)
    ) {
      unlocked = Math.max(unlocked, 4) as EvolutionEpoch;
    }
  }

  if (typeof minEpochFloor === 'number') {
    unlocked = Math.max(unlocked, minEpochFloor) as EvolutionEpoch;
  }

  const awakenedAt = repo.getMeta(db, 'evolution_awakened_at');

  const def = EVOLUTION_EPOCHS[unlocked] ?? EVOLUTION_EPOCHS[0];
  let nextHint: string | null = null;
  if (unlocked === 0) nextHint = 'Notice the clearing, research curiosities, and gather experience.';
  else if (unlocked === 1) nextHint = 'Craft objects and keep exploring to feel deeper power.';
  else if (unlocked === 2) nextHint = 'Shape the land and grow toward grand architecture.';
  else if (unlocked === 3) nextHint = 'Raise settlements, voyage afar, and uncover deeper truths.';

  return {
    epoch: def.epoch,
    storedEpoch,
    id: def.id,
    label: def.label,
    summary: def.summary,
    awakenedAt,
    nextHint,
  };
}

/** Saves a newly reached epoch. Returns the epoch it rose from, or null when nothing changed. */
export function recordEvolution(db: Db, info: EvolutionInfo & { storedEpoch: EvolutionEpoch }, now: Date): EvolutionEpoch | null {
  if (info.epoch <= info.storedEpoch) return null;
  repo.setMeta(db, 'evolution_epoch', String(info.epoch));
  if (info.epoch >= 4 && !repo.getMeta(db, 'evolution_awakened_at')) {
    repo.setMeta(db, 'evolution_awakened_at', now.toISOString());
  }
  return info.storedEpoch;
}
