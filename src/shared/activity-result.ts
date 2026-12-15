import { computeSky, hashString, rand01, type WeatherContext } from './world-clock';
import type { ResolvedAct } from './types';

export function activityEventKey(type: ResolvedAct['type'], planId: number, index: number): string | undefined {
  if (type === 'fish' || type === 'forage' || type === 'dance') return `activity:${planId}:${index}`;
}

export function fishingResult(context: WeatherContext, endMs: number, eventKey: string) {
  const frozen = computeSky(context, endMs).pondFrozen;
  return { frozen, caught: !frozen && rand01(context.seed, hashString(eventKey), 201) < 0.45 };
}
