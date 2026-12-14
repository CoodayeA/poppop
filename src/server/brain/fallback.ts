import type { Identity, WakeResponse } from '../../shared/types';

export const FALLBACK_IDENTITY: Identity = {
  name: 'Mallow',
  species: 'meadow pip',
  body: {
    body: 'bean',
    ears: 'long',
    wings: 'none',
    tail: 'bushy',
    horns: 'none',
    legs: 'four',
    pattern: 'patches',
    size: 'small',
  },
  palette: ['#b7c98b', '#f1c46b', '#3f4a3a'],
  traits: ['curious', 'gentle', 'stubborn'],
  longing: 'to know where the light goes when the lanterns go out',
  fear: 'that the pond will one day forget its own name',
  favorite_place: 'pond',
  birth_note:
    'I am Mallow, a small meadow pip. I woke beside the water with grass in my ears and decided to stay.',
  first_thought: 'Oh — the world is making sounds.',
};

export const FALLBACK_SELF_STORY =
  'I am small and the world is large, but I have decided that noticing things is a kind of work worth doing. I like the pond in the evening and the smell of the workshop after rain. I am still learning what I am for.';

export function fallbackWakeResponse(phase: string, mood: string | null, retrySeconds = 300): WakeResponse {
  const isNight = phase === 'night';
  const safeRetry = Math.min(900, Math.max(30, Math.round(retrySeconds)));
  return {
    mood: isNight ? 'quiet' : (mood ?? 'quiet'),
    thought: isNight ? 'The dark is soft tonight. I think I will rest.' : 'The air is very still. I will stay a while and listen.',
    plan: isNight
      ? [{ type: 'sleep', duration: Math.min(1800, Math.max(600, safeRetry)) }]
      : [{ type: 'idle', duration: safeRetry }],
    memories: [],
    replies: [],
  };
}
