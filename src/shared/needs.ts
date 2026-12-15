/**
 * Pure derivation of living Needs (Fullness, Energy, Wonder, Joy, Calm)
 * and Mood Arc points from a WorldSnapshot so every clearing immediately
 * displays responsive, grounded inner-life meters.
 */
import type { WorldSnapshot } from './types';

export interface LivingNeeds {
  fullness: number;
  energy: number;
  wonder: number;
  joy: number;
  calm: number;
}

export interface ResidentNeedsEntry {
  name: string;
  isPrimary: boolean;
  needs: LivingNeeds;
}

function clampPct(v: number): number {
  return Math.round(Math.max(12, Math.min(98, v)));
}

export function computeLivingNeeds(snapshot: WorldSnapshot | null): ResidentNeedsEntry[] {
  if (!snapshot?.creature) return [];
  const act = snapshot.act?.type ?? (snapshot.status === 'sleeping' ? 'sleep' : 'idle');
  const mood = (snapshot.mood ?? '').toLowerCase();
  const isSleeping = snapshot.status === 'sleeping' || act === 'sleep';
  const creationsCount = snapshot.creations?.length ?? 0;
  const wondersCount = snapshot.artifacts?.length ?? 0;
  const offeringsCount = snapshot.offerings?.length ?? 0;
  const notesCount = snapshot.notes?.length ?? 0;
  const projectsCount = snapshot.projects?.length ?? 0;

  let fullness = 64 + Math.min(22, projectsCount * 3 + offeringsCount * 2);
  let energy = isSleeping ? 46 : 74;
  let wonder = 58 + Math.min(34, wondersCount * 6 + creationsCount * 4);
  let joy = 62 + Math.min(28, (offeringsCount + notesCount) * 3);
  let calm = 66;

  if (act === 'eat' || act === 'forage') fullness += 18;
  if (act === 'sleep') {
    calm += 22;
    wonder += 10; // dreaming sparks wonder
  }
  if (act === 'paint' || act === 'build' || act === 'write' || act === 'play' || act === 'dance') {
    wonder += 14;
    joy += 12;
    energy -= 8;
  }
  if (act === 'fish' || act === 'tend' || act === 'rest') {
    calm += 14;
  }

  if (mood.includes('fond') || mood.includes('warm') || mood.includes('elated') || mood.includes('bright') || mood.includes('happy')) {
    joy += 14;
  }
  if (mood.includes('curious') || mood.includes('wonder') || mood.includes('inspired')) {
    wonder += 14;
  }
  if (mood.includes('sleepy') || mood.includes('quiet') || mood.includes('calm') || mood.includes('peaceful')) {
    calm += 12;
    energy -= 10;
  }
  if (mood.includes('restless') || mood.includes('uneasy') || mood.includes('lonely')) {
    calm -= 16;
    joy -= 10;
  }

  const entries: ResidentNeedsEntry[] = [
    {
      name: snapshot.creature.name,
      isPrimary: true,
      needs: {
        fullness: clampPct(fullness),
        energy: clampPct(energy),
        wonder: clampPct(wonder),
        joy: clampPct(joy),
        calm: clampPct(calm),
      },
    },
  ];

  // Show up to one companion row in the top bar (matching Pino + Dot dual-bar clarity)
  const firstComp = snapshot.companions?.[0];
  if (firstComp) {
    const cSeed = firstComp.id * 17;
    entries.push({
      name: firstComp.name,
      isPrimary: false,
      needs: {
        fullness: clampPct(68 + ((cSeed + offeringsCount * 5) % 24)),
        energy: clampPct(isSleeping ? 62 : 76 + (cSeed % 18)),
        wonder: clampPct(64 + ((cSeed * 3 + creationsCount * 4) % 28)),
        joy: clampPct(70 + ((cSeed * 5) % 22)),
        calm: clampPct(66 + ((cSeed * 7) % 24)),
      },
    });
  }

  return entries;
}

/**
 * Generates normalized 0..1 Mood Arc points from recent journal entries
 * for rendering a live Mood Arc sparkline in the Diary/Journal tab.
 */
export function computeMoodArc(snapshot: WorldSnapshot | null): { points: number[]; label: string } {
  const entries = snapshot?.journal ?? [];
  const moodText = (snapshot?.mood ?? 'settled').trim();
  if (entries.length === 0) {
    return { points: [0.55, 0.6, 0.58, 0.64, 0.68], label: moodText };
  }
  const positive = /\b(warm|fond|bright|glow|joy|laugh|delight|wonder|gentle|peace|happy|made|built|paint|dream|friend)\b/i;
  const heavy = /\b(cold|lonely|dim|wait|miss|quiet|tired|sleep|ache|storm|rain)\b/i;
  const recent = entries.slice(0, 12).reverse();
  const points = recent.map((entry, idx) => {
    let score = 0.56 + Math.sin(idx * 0.9) * 0.06;
    if (positive.test(entry.body)) score += 0.2;
    if (heavy.test(entry.body)) score -= 0.14;
    return Math.max(0.18, Math.min(0.94, score));
  });
  while (points.length < 5) points.unshift(0.55);
  return { points, label: moodText };
}
