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

    // Later epochs ask for time and proof of what was built, not just XP. Already-stored
    // epochs are kept above, so tightening these never takes a power away.
    if (xp >= 40 || (wakeCount >= 3 && libraryCount >= 1)) {
      unlocked = Math.max(unlocked, 1) as EvolutionEpoch;
    }
    if (xp >= 260 && ageHours >= 8 && (creationsCount >= 2 || wakeCount >= 10)) {
      unlocked = Math.max(unlocked, 2) as EvolutionEpoch;
    }
    if (xp >= 900 && ageHours >= 24 && (creationsCount >= 6 || wakeCount >= 30)) {
      unlocked = Math.max(unlocked, 3) as EvolutionEpoch;
    }
    if (
      xp >= 2600 &&
      ageHours >= 72 &&
      worldFeaturesCount >= 4 &&
      creationsCount >= 12 &&
      (libraryCount >= 4 || expeditionsCount >= 3)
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
  else if (unlocked === 1) nextHint = 'Craft a few objects over a day of living to feel deeper power.';
  else if (unlocked === 2) nextHint = 'Spend days shaping the clearing — many creations and steady wakes open grand architecture.';
  else if (unlocked === 3)
    nextHint = 'Over several days, fill the land with lasting works and features, and voyage or study far to awaken.';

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
