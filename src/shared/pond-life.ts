/**
 * The pond's food web, settled hourly: light grows pond film, shell grazers eat film, moonfin eat
 * grazers, reed herons take moonfin when the shallows are open. Every consumer reads the previous
 * hour's stocks, so effects arrive with a lag. Populations are fractional so a few can recover.
 */
import { rand01 } from './world-clock';

export interface PondLife {
  /** First hour not yet settled (epoch hours). */
  hour: number;
  film: number;
  grazers: number;
  moonfin: number;
  /** Herons that visited during the last settled hour. */
  herons: number;
}

export interface PondHour {
  /** 0..1 sunlight on the water. */
  light: number;
  /** Drops stored in the pond patch; low water exposes the shallows. */
  water: number;
  frozen: boolean;
  /** 0..100 reed cover on the bank; dense reeds hide moonfin from herons. */
  reedCover?: number;
}

export const HOUR_MS = 3_600_000;

export function initialPondLife(hour: number): PondLife {
  return { hour, film: 60, grazers: 40, moonfin: 8, herons: 0 };
}

/** Heron visits per hour: rare in deep water, common when the pond shrinks. */
export function heronVisits(seed: number, hour: number, water: number, pressure = 1): number {
  const exposure = water < 160 ? 0.45 : water < 260 ? 0.2 : 0.08;
  return rand01(seed, hour, 401) < exposure * pressure ? 1 : 0;
}

export function stepPondLife(prev: PondLife, env: PondHour, herons: number): PondLife {
  const { film, grazers, moonfin } = prev;
  const filmCap = Math.max(10, env.water * 0.5);
  const growth = env.frozen ? 0 : 0.2 * env.light * film * (1 - film / filmCap);
  const grazed = Math.min(film * 0.3, grazers * 0.03 * film / (film + 20));
  // Grazers hiding among the stones are out of reach, so a few always remain.
  const exposed = Math.max(0, grazers - 4);
  const eaten = env.frozen ? 0 : Math.min(exposed * 0.25, moonfin * 0.035 * exposed / (exposed + 15));
  const shelter = 1 - 0.7 * Math.min(100, env.reedCover ?? 0) / 100;
  const caught = Math.min(moonfin * 0.05, herons * 0.12) * shelter;
  return {
    hour: prev.hour + 1,
    film: Math.max(0.5, film + growth - grazed),
    grazers: Math.max(0.2, grazers + grazed * 0.35 - eaten - grazers * 0.004),
    moonfin: Math.max(0.2, moonfin + eaten * 0.22 - moonfin * 0.001 - caught),
    herons,
  };
}

/** How many moonfin shadows a viewer sees; the visible flock samples the population. */
export function visibleMoonfin(life: PondLife): number {
  return Math.max(0, Math.min(6, Math.round(life.moonfin / 3)));
}
