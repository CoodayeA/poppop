/**
 * The clearing's landscape clock: seasons, sun and moon paths, and seeded weather fronts.
 *
 * Everything here is a pure function of (time, clearing seed, timezone, biome) so the server and
 * every viewer compute the same sky without per-viewer simulation. The server records consequences
 * (storm traces) once; clients only animate.
 */
import type { BiomeId } from './catalog';

/** Bump when a rule change would alter persisted outcomes for the same seed and time. */
export const WORLD_RULES_VERSION = 1;

export const SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;
export type Season = (typeof SEASONS)[number];

/** Playtest default from the blueprint: a 28-day landscape year, seven real days per season. */
export const SEASON_DAYS = 7;
export const YEAR_DAYS = SEASON_DAYS * 4;
/** A short lunar cycle so regular visitors see the moon change. */
export const LUNAR_DAYS = 8;
/** Weather is decided per two-hour slot; contiguous slots with the same condition form one front. */
export const FRONT_MS = 2 * 60 * 60 * 1000;
export const MAX_LANDSCAPE_CATCHUP_MS = 24 * 60 * 60 * 1000;

export const WEATHER_CONDITIONS = ['clear', 'cloudy', 'rain', 'storm', 'snow'] as const;
export type WeatherCondition = (typeof WEATHER_CONDITIONS)[number];

const DAY_MS = 86_400_000;

// ---------------------------------------------------------------------------
// deterministic noise

export function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Stable uniform value in [0, 1) for a seed and integer coordinates. */
export function rand01(seed: number, a: number, b = 0): number {
  let h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ Math.imul(a | 0, 0xc2b2ae35), 0x27d4eb2f) >>> 0;
  h = Math.imul(h ^ Math.imul(b | 0, 0x165667b1), 0x9e3779b1) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d) >>> 0;
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39) >>> 0;
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/** Smooth 1D value noise in [0, 1]. */
function valueNoise(seed: number, x: number, channel: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const a = rand01(seed, i, channel);
  const b = rand01(seed, i + 1, channel);
  const t = f * f * (3 - 2 * f);
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function mod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

// ---------------------------------------------------------------------------
// local calendar

export interface LocalParts {
  /** Days since 1970-01-01 of the local calendar date. */
  dayIndex: number;
  /** Fractional local hour 0..24. */
  hour: number;
}

const partsFormatterCache = new Map<string, Intl.DateTimeFormat>();

export function localParts(nowMs: number, timezone: string): LocalParts {
  let fmt = partsFormatterCache.get(timezone);
  if (!fmt) {
    try {
      fmt = new Intl.DateTimeFormat('en-US', {
        timeZone: timezone,
        hourCycle: 'h23',
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        hour: 'numeric',
        minute: 'numeric',
        second: 'numeric',
      });
    } catch {
      fmt = new Intl.DateTimeFormat('en-US', {
        timeZone: 'UTC',
        hourCycle: 'h23',
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        hour: 'numeric',
        minute: 'numeric',
        second: 'numeric',
      });
    }
    partsFormatterCache.set(timezone, fmt);
  }
  const values: Record<string, number> = {};
  for (const part of fmt.formatToParts(new Date(nowMs))) {
    if (part.type !== 'literal') values[part.type] = Number(part.value);
  }
  const dayIndex = Math.floor(Date.UTC(values.year, values.month - 1, values.day) / DAY_MS);
  const hour = (values.hour % 24) + values.minute / 60 + (values.second ?? 0) / 3600;
  return { dayIndex, hour };
}

// ---------------------------------------------------------------------------
// seasons

export interface SeasonInfo {
  season: Season;
  seasonIndex: number;
  /** 0..1 progress through the current season. */
  progress: number;
  /** Day within the current season, 1-based. */
  dayOfSeason: number;
  /** 0..1 position in the landscape year; 0 = first day of spring. */
  yearPhase: number;
  year: number;
  /** Next season and how far we have blended toward it (last day of a season blends over). */
  next: Season;
  blend: number;
}

export function seasonInfo(dayIndex: number, hour: number, seed: number): SeasonInfo {
  // Each clearing starts its year on a different day, so neighbors are not all in the same season.
  const offset = seed % YEAR_DAYS;
  const dayFloat = dayIndex + hour / 24 + offset;
  const yearDay = mod(dayFloat, YEAR_DAYS);
  const seasonIndex = Math.floor(yearDay / SEASON_DAYS) % 4;
  const within = yearDay - seasonIndex * SEASON_DAYS;
  const progress = within / SEASON_DAYS;
  const next = SEASONS[(seasonIndex + 1) % 4];
  return {
    season: SEASONS[seasonIndex],
    seasonIndex,
    progress,
    dayOfSeason: Math.floor(within) + 1,
    yearPhase: yearDay / YEAR_DAYS,
    year: Math.floor(dayFloat / YEAR_DAYS),
    next,
    blend: smoothstep(SEASON_DAYS - 1, SEASON_DAYS, within),
  };
}

/** Hours of daylight: 12 at the spring equinox, about 15 at midsummer, about 9 at midwinter. */
export function daylightHours(yearPhase: number): number {
  return 12 + 3 * Math.sin(yearPhase * Math.PI * 2);
}

// ---------------------------------------------------------------------------
// sun and moon

export interface CelestialBody {
  /** Unit direction from the clearing toward the body (y is up). */
  dir: { x: number; y: number; z: number };
  /** Sine of the elevation angle; negative means below the horizon. */
  altitude: number;
}

export interface SkyBodies {
  sun: CelestialBody;
  moon: CelestialBody;
  /** 0 = new, 0.5 = full. */
  moonPhase: number;
  /** 0..1 lit fraction of the moon. */
  moonIllumination: number;
  sunrise: number;
  sunset: number;
  daylight: number;
  /** A palette hour that maps sunrise to 6 and sunset to 18 so day length changes the sky style. */
  solarHour: number;
}

function bodyDirection(t: number, maxElevation: number): CelestialBody {
  // t in [0, 1] across the body's arc from east to west, passing behind the island (-z).
  const elevation = Math.sin(t * Math.PI) * maxElevation;
  const azimuth = -Math.PI / 2 + t * Math.PI;
  const cosE = Math.cos(elevation);
  return {
    dir: {
      x: Math.sin(azimuth) * cosE,
      y: Math.sin(elevation),
      z: -Math.cos(azimuth) * cosE,
    },
    altitude: Math.sin(elevation),
  };
}

function belowHorizon(t: number): CelestialBody {
  const depth = Math.sin(Math.min(1, Math.max(0, t)) * Math.PI) * 0.6;
  const y = -Math.max(0.05, depth);
  const length = Math.hypot(y, 1);
  return { dir: { x: 0, y: y / length, z: -1 / length }, altitude: y / length };
}

export function skyBodies(dayIndex: number, hour: number, seed: number): SkyBodies {
  const season = seasonInfo(dayIndex, hour, seed);
  const daylight = daylightHours(season.yearPhase);
  const sunrise = 12 - daylight / 2;
  const sunset = 12 + daylight / 2;
  // Summer sun climbs higher than winter sun.
  const maxSun = (48 + 16 * Math.sin(season.yearPhase * Math.PI * 2)) * (Math.PI / 180);

  let sun: CelestialBody;
  let solarHour: number;
  if (hour >= sunrise && hour <= sunset) {
    const t = (hour - sunrise) / daylight;
    sun = bodyDirection(t, maxSun);
    solarHour = 6 + t * 12;
  } else {
    const nightLength = 24 - daylight;
    const sinceSunset = mod(hour - sunset, 24);
    const t = sinceSunset / nightLength;
    sun = belowHorizon(t);
    solarHour = 18 + t * 12;
    if (solarHour >= 24) solarHour -= 24;
  }

  const lunarDay = mod(dayIndex + hour / 24 + (seed % LUNAR_DAYS), LUNAR_DAYS);
  const moonPhase = lunarDay / LUNAR_DAYS;
  const moonIllumination = (1 - Math.cos(moonPhase * Math.PI * 2)) / 2;
  // A full moon rises at sunset; a new moon travels with the sun.
  const moonHour = mod(hour - moonPhase * 24, 24);
  const moonRise = 6;
  const moonT = (moonHour - moonRise) / 12;
  const moon = moonT >= 0 && moonT <= 1 ? bodyDirection(moonT, 52 * (Math.PI / 180)) : belowHorizon(mod(moonT, 2) - 1);

  return { sun, moon, moonPhase, moonIllumination, sunrise, sunset, daylight, solarHour };
}

export function moonPhaseName(phase: number): string {
  const names = [
    'new moon',
    'waxing crescent',
    'first quarter',
    'waxing gibbous',
    'full moon',
    'waning gibbous',
    'last quarter',
    'waning crescent',
  ];
  return names[Math.round(phase * 8) % 8];
}

// ---------------------------------------------------------------------------
// weather fronts

const SEASON_TEMP: Record<Season, number> = { spring: 12, summer: 23, autumn: 11, winter: -1 };
const SEASON_MOISTURE: Record<Season, number> = { spring: 0.04, summer: -0.02, autumn: 0.03, winter: 0.02 };
const SEASON_CONVECTION: Record<Season, number> = { spring: 0.05, summer: 0.18, autumn: 0, winter: -0.4 };

interface BiomeClimate {
  moisture: number;
  temp: number;
  mist: number;
}

const BIOME_CLIMATE: Record<BiomeId, BiomeClimate> = {
  meadow: { moisture: 0, temp: 0, mist: 0.1 },
  autumn_grove: { moisture: 0.02, temp: -1, mist: 0.15 },
  moonlit_fen: { moisture: 0.06, temp: -1, mist: 0.35 },
  cherry_blossom: { moisture: 0, temp: 1, mist: 0.1 },
  coastal_cove: { moisture: 0.03, temp: 3, mist: 0.3 },
  alpine_glade: { moisture: 0.01, temp: -7, mist: 0.2 },
};

export interface WeatherSlot {
  slot: number;
  condition: WeatherCondition;
  /** 0..1 precipitation or cloud strength. */
  intensity: number;
  /** 0..1 cloud cover. */
  cloudCover: number;
  /** Degrees Celsius-like stylized temperature. */
  temperature: number;
  /** 0..1 relative humidity used for mist. */
  humidity: number;
  /** Radians, direction the wind blows toward. */
  windAngle: number;
  /** 0..1 */
  windStrength: number;
}

export interface WeatherContext {
  seed: number;
  biome: BiomeId;
  timezone: string;
}

function slotClimate(ctx: WeatherContext, slot: number): { season: Season; hour: number } {
  const mid = slot * FRONT_MS + FRONT_MS / 2;
  const parts = localParts(mid, ctx.timezone);
  return { season: seasonInfo(parts.dayIndex, parts.hour, ctx.seed).season, hour: parts.hour };
}

/** The deterministic weather for one two-hour slot. Neighboring slots change gradually. */
export function weatherForSlot(ctx: WeatherContext, slot: number): WeatherSlot {
  const { season, hour } = slotClimate(ctx, slot);
  const climate = BIOME_CLIMATE[ctx.biome] ?? BIOME_CLIMATE.meadow;
  const seed = ctx.seed;
  const moisture =
    0.62 * valueNoise(seed, slot / 5, 1) +
    0.38 * valueNoise(seed, slot / 1.7, 2) +
    SEASON_MOISTURE[season] +
    climate.moisture;
  const convection = valueNoise(seed, slot / 2.3, 3) + SEASON_CONVECTION[season];
  const diurnal = -Math.cos(((hour - 3) / 24) * Math.PI * 2) * 4;
  const temperature = SEASON_TEMP[season] + climate.temp + diurnal + (valueNoise(seed, slot / 6, 4) - 0.5) * 6;
  const windAngle = valueNoise(seed, slot / 8, 5) * Math.PI * 4;

  let condition: WeatherCondition = 'clear';
  let intensity = 0;
  if (moisture >= 0.71) {
    intensity = Math.min(1, (moisture - 0.71) / 0.18 + 0.35);
    if (temperature <= 1) condition = 'snow';
    else if (convection > 0.72 && moisture >= 0.76) condition = 'storm';
    else condition = 'rain';
  } else if (moisture >= 0.58) {
    condition = 'cloudy';
    intensity = (moisture - 0.58) / 0.13;
  }
  const cloudCover = Math.min(1, Math.max(0, (moisture - 0.35) / 0.45));
  const humidity = Math.min(1, Math.max(0, moisture + climate.mist - 0.1));
  const windBase = 0.15 + valueNoise(seed, slot / 3, 6) * 0.35;
  const windStrength = Math.min(1, condition === 'storm' ? windBase + 0.5 : condition === 'rain' ? windBase + 0.15 : windBase);
  return { slot, condition, intensity, cloudCover, temperature, humidity, windAngle, windStrength };
}

export function slotAt(nowMs: number): number {
  return Math.floor(nowMs / FRONT_MS);
}

export function isPrecipitating(condition: WeatherCondition): boolean {
  return condition === 'rain' || condition === 'storm' || condition === 'snow';
}

export interface WeatherFront {
  condition: WeatherCondition;
  startSlot: number;
  endSlot: number;
  /** Stable identity of a front, e.g. "storm:123456". */
  eventKey: string;
  startMs: number;
  endMs: number;
}

/** Fronts split at fixed UTC-day boundaries to keep both lookup cost and IDs stable. */
export function frontAt(ctx: WeatherContext, slot: number, cache?: Map<number, WeatherSlot>): WeatherFront {
  const get = (s: number): WeatherSlot => {
    const hit = cache?.get(s);
    if (hit) return hit;
    const value = weatherForSlot(ctx, s);
    cache?.set(s, value);
    return value;
  };
  const condition = get(slot).condition;
  const blockStart = Math.floor(slot / 12) * 12;
  let start = slot;
  while (start > blockStart && get(start - 1).condition === condition) start -= 1;
  let end = slot;
  while (end < blockStart + 11 && get(end + 1).condition === condition) end += 1;
  return {
    condition,
    startSlot: start,
    endSlot: end,
    eventKey: `${condition}:${start}`,
    startMs: start * FRONT_MS,
    endMs: (end + 1) * FRONT_MS,
  };
}

export interface SkyState {
  rulesVersion: number;
  season: SeasonInfo;
  bodies: SkyBodies;
  weather: WeatherSlot;
  front: WeatherFront;
  /** 0..1 how wet the ground is from recent rain. */
  wetness: number;
  /** 0..1 lying snow. */
  snowCover: number;
  /** 0..1 strength of a post-rain rainbow, when the sun is low enough. */
  rainbow: number;
  /** 0..1 ground mist (dawn hollows, humid fens). */
  mist: number;
  /** Whether the pond surface is frozen. */
  pondFrozen: boolean;
  localHour: number;
}

export function computeSky(ctx: WeatherContext, nowMs: number): SkyState {
  const parts = localParts(nowMs, ctx.timezone);
  const season = seasonInfo(parts.dayIndex, parts.hour, ctx.seed);
  const bodies = skyBodies(parts.dayIndex, parts.hour, ctx.seed);
  const slot = slotAt(nowMs);
  const cache = new Map<number, WeatherSlot>();
  const weather = weatherForSlot(ctx, slot);
  cache.set(slot, weather);
  const front = frontAt(ctx, slot, cache);

  // Ground wetness and snow look back over recent slots so late arrivals see consequences.
  let wetness = 0;
  let snow = 0;
  for (let back = 0; back <= 12; back += 1) {
    const s = cache.get(slot - back) ?? weatherForSlot(ctx, slot - back);
    cache.set(slot - back, s);
    const age = back === 0 ? (nowMs - slot * FRONT_MS) / FRONT_MS : back;
    if (back <= 4 && (s.condition === 'rain' || s.condition === 'storm')) {
      wetness = Math.max(wetness, s.intensity * Math.exp(-Math.max(0, back - 1) * 0.55));
    }
    if (s.condition === 'snow') {
      snow = Math.max(snow, Math.min(1, s.intensity + 0.2) * Math.exp(-Math.max(0, age - 1) * 0.12));
    }
  }
  if (weather.temperature > 3) snow *= Math.max(0, 1 - (weather.temperature - 3) / 6);
  if (weather.condition === 'snow') snow = Math.max(snow, 0.25 + weather.intensity * 0.6);

  let rainbow = 0;
  const previous = cache.get(slot - 1) ?? weatherForSlot(ctx, slot - 1);
  const intoSlot = (nowMs - slot * FRONT_MS) / FRONT_MS;
  if (
    (weather.condition === 'clear' || weather.condition === 'cloudy') &&
    (previous.condition === 'rain' || previous.condition === 'storm') &&
    intoSlot < 0.4 &&
    bodies.sun.altitude > 0.05 &&
    bodies.sun.altitude < 0.7
  ) {
    rainbow = (1 - intoSlot / 0.4) * Math.min(1, previous.intensity + 0.3);
  }

  const dawnMist = smoothstep(bodies.sunrise - 1.5, bodies.sunrise, parts.hour) * (1 - smoothstep(bodies.sunrise + 1.5, bodies.sunrise + 3, parts.hour));
  const mist = Math.min(1, Math.max(0, weather.humidity - 0.45) * 2.2 * (0.35 + dawnMist * 0.65) + (weather.condition === 'rain' ? 0.15 : 0));

  return {
    rulesVersion: WORLD_RULES_VERSION,
    season,
    bodies,
    weather,
    front,
    wetness: Math.min(1, wetness),
    snowCover: Math.min(1, snow),
    rainbow,
    mist,
    pondFrozen: weather.temperature < -3 && season.season === 'winter',
    localHour: parts.hour,
  };
}

/** Legacy two-state weather kept for older clients, prompts, and peers. */
export function legacyWeather(condition: WeatherCondition): 'clear' | 'rain' {
  return condition === 'rain' || condition === 'storm' ? 'rain' : 'clear';
}

/**
 * Lightning flashes are scheduled from the seed so every viewer sees the same strike.
 * Returns 0..1 flash brightness at `nowMs` (soft single pulses, at least ~9s apart).
 */
export function lightningAt(seed: number, nowMs: number, stormIntensity: number): number {
  const windowMs = 9_000;
  const k = Math.floor(nowMs / windowMs);
  if (rand01(seed, k, 77) > 0.25 + stormIntensity * 0.3) return 0;
  const offset = rand01(seed, k, 78) * (windowMs - 1500);
  const local = nowMs - k * windowMs - offset;
  if (local < 0 || local > 700) return 0;
  // A soft rise and fall with a small secondary flicker, never a rapid strobe.
  const main = Math.exp(-((local - 120) ** 2) / (2 * 90 ** 2));
  const after = 0.35 * Math.exp(-((local - 420) ** 2) / (2 * 80 ** 2));
  return Math.min(1, main + after);
}

/** Describes the sky in plain words for wake context and Field Notes. */
export function describeSky(sky: SkyState): string {
  const season = `${sky.season.progress < 0.34 ? 'early' : sky.season.progress < 0.67 ? 'mid' : 'late'} ${sky.season.season}`;
  const conditionWords: Record<WeatherCondition, string> = {
    clear: sky.weather.cloudCover > 0.3 ? 'a few clouds drifting' : 'clear sky',
    cloudy: 'grey cloud overhead',
    rain: sky.weather.intensity > 0.7 ? 'steady rain' : 'soft rain',
    storm: 'a thunderstorm rolling over',
    snow: 'snow falling',
  };
  const extras: string[] = [];
  if (sky.wetness > 0.3 && !isPrecipitating(sky.weather.condition)) extras.push('the ground is still wet');
  if (sky.snowCover > 0.3 && sky.weather.condition !== 'snow') extras.push('snow lies on the ground');
  if (sky.mist > 0.4) extras.push('mist sits in the hollows');
  if (sky.rainbow > 0.3) extras.push('a rainbow hangs in the spray');
  if (sky.pondFrozen) extras.push('the pond is frozen');
  if (sky.bodies.sun.altitude < 0 && sky.bodies.moon.altitude > 0.05) extras.push(`a ${moonPhaseName(sky.bodies.moonPhase)} is up`);
  if (sky.weather.windStrength > 0.6) extras.push('the wind is strong');
  return [season, conditionWords[sky.weather.condition], ...extras].join('; ');
}
