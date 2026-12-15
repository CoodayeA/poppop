import { computeSky, type SkyState, type WeatherContext } from './world-clock';

export const POND_SPECIES = {
  moonfin: { name: 'Moonfin', color: '#b7dce4', description: 'A silver Moonfin leapt, then slipped beneath the moonlit ripples.' },
  amberkip: { name: 'Amberkip', color: '#e2ac59', description: 'An Amberkip flicked its golden tail above the pond.' },
  rainwhisk: { name: 'Rainwhisk', color: '#b29ad4', description: 'A violet Rainwhisk skipped between the falling drops.' },
} as const;
export type PondSpecies = keyof typeof POND_SPECIES;

export function pondSpeciesAt(context: WeatherContext, nowMs: number): PondSpecies | null {
  return pondSpeciesForSky(computeSky(context, nowMs));
}

export function pondSpeciesForSky(sky: SkyState): PondSpecies | null {
  if (sky.pondFrozen) return null;
  if (sky.weather.condition === 'rain' || sky.weather.condition === 'storm') return 'rainwhisk';
  return sky.localHour < 6 || sky.localHour >= 19 ? 'moonfin' : 'amberkip';
}
