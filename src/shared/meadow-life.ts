/**
 * Meadow pollination, settled hourly: Honey Puffs work the day blooms, Wickmoths the nightbells.
 * Every visit carries pollen between flowering patches; the pollen gathered over one day sets the
 * berries on the meadow shrubs at the next day boundary, so fruit always reflects yesterday's
 * pollination, not today's. Lit lamps pull moths off the flowers. Populations are fractional with
 * floors above zero so a handful can recover.
 *
 * All coefficients below are playtest values, tuned so a typical meadow (cover 60, ridge 70,
 * mild weather) holds steady populations and fruit sits well below the cap.
 */

export interface MeadowLife {
  /** First hour not yet settled (epoch hours). */
  hour: number;
  honeyPuffs: number;
  wickmoths: number;
  /** Pollen carried during the current day so far. */
  pollenToday: number;
  /** Pollen carried during the previous full day; it set the current fruit. */
  pollenYesterday: number;
  /** Berries on the meadow shrubs. */
  fruit: number;
  /** Day index (floor(hour / 24)) of the last fruit set. */
  fruitDay: number;
}

export interface MeadowHour {
  /** 0..1 sunlight. */
  light: number;
  night: boolean;
  /** 0..100 plant cover on the meadow; nectar scales with it. */
  meadowCover: number;
  /** 0..100 plant cover on the ridge, the pollinators' refuge. */
  ridgeCover: number;
  /** Degrees Celsius. */
  temperature: number;
  /** Lamps lit near the meadow this hour. */
  lampsLit: number;
}

/** Playtest: pollinators are inactive at or below COLD_STOP and fully active from WARM_FULL. */
export const COLD_STOP = 5;
export const WARM_FULL = 15;
/** Playtest: moths left on the flowers = 1 / (1 + LAMP_PULL * lamps); each extra lamp pulls fewer. */
export const LAMP_PULL = 0.5;
/** Playtest: pollen carried per pollinator-hour of full foraging on a fully covered meadow. */
export const POLLEN_PER_VISIT = 1;
/** Playtest: a day's pollen at which ~63% of the flowers are set; more pollen saturates. */
export const POLLEN_SCALE = 100;
/** Playtest: berries on a fully covered, fully pollinated meadow. */
export const FRUIT_CAP = 40;
/** Playtest: hourly growth per unit of nectar fed, and hourly baseline decline. */
export const GROWTH = 0.03;
export const DECLINE = 0.003;
/** Playtest: population ceiling with full refuge; bare ridge supports a quarter of it. */
export const POLLINATOR_CAP = 40;
/** Populations never fall below this, so a few can return. */
export const POLLINATOR_FLOOR = 0.3;

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

export function dayOf(hour: number): number {
  return Math.floor(hour / 24);
}

export function initialMeadowLife(hour: number): MeadowLife {
  return { hour, honeyPuffs: 12, wickmoths: 10, pollenToday: 0, pollenYesterday: 0, fruit: 0, fruitDay: dayOf(hour) };
}

/** Berries set by one day's pollen on a meadow of the given cover; saturates and caps at FRUIT_CAP. */
export function fruitSet(pollen: number, meadowCover: number): number {
  return FRUIT_CAP * clamp01(meadowCover / 100) * (1 - Math.exp(-Math.max(0, pollen) / POLLEN_SCALE));
}

export function stepMeadowLife(prev: MeadowLife, env: MeadowHour): MeadowLife {
  let { pollenToday, pollenYesterday, fruit, fruitDay } = prev;
  // Day boundary: yesterday's pollen sets today's fruit before this hour's foraging counts.
  const day = dayOf(prev.hour);
  if (day > fruitDay) {
    pollenYesterday = day === fruitDay + 1 ? pollenToday : 0;
    pollenToday = 0;
    fruit = fruitSet(pollenYesterday, env.meadowCover);
    fruitDay = day;
  }

  const nectar = clamp01(env.meadowCover / 100);
  const refuge = clamp01(env.ridgeCover / 100);
  const active = clamp01((env.temperature - COLD_STOP) / (WARM_FULL - COLD_STOP));
  const onFlowers = 1 / (1 + LAMP_PULL * Math.max(0, env.lampsLit));
  // Fraction of an hour each group spends feeding on the blooms.
  const puffFeed = env.night ? 0 : clamp01(env.light) * nectar * active;
  const mothFeed = env.night ? nectar * active * onFlowers : 0;
  pollenToday += POLLEN_PER_VISIT * (prev.honeyPuffs * puffFeed + prev.wickmoths * mothFeed);

  const cap = POLLINATOR_CAP * (0.25 + 0.75 * refuge);
  const shelter = 0.5 + 0.5 * refuge;
  const grow = (n: number, fed: number) =>
    Math.max(POLLINATOR_FLOOR, n + n * (GROWTH * fed * shelter * (1 - n / cap) - DECLINE));

  return {
    hour: prev.hour + 1,
    honeyPuffs: grow(prev.honeyPuffs, puffFeed),
    wickmoths: grow(prev.wickmoths, mothFeed),
    pollenToday,
    pollenYesterday,
    fruit,
    fruitDay,
  };
}

/** Pollinators a viewer sees: puffs by day, moths by night; the visible flock samples the population. */
export function visiblePollinators(life: MeadowLife, night: boolean): number {
  const n = night ? life.wickmoths : life.honeyPuffs;
  return Math.max(0, Math.min(6, Math.round(n / 4)));
}
