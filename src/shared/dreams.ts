/**
 * Pure dream composition and labeling.
 * Every dream preserves up to two recognizable details from the resident's life
 * and breaks one rule of reality. Dreams are always labeled imagination and never
 * mutate the live world, inventory or trust.
 */
import type { PlaceId } from './catalog';

export type DreamKind = 'play' | 'rehearsal' | 'invention' | 'unease' | 'recurrence' | 'lucidity';

export type DreamTransformation =
  | 'turn_door'
  | 'float'
  | 'water_climb'
  | 'long_path'
  | 'two_moons'
  | 'mirror_room';

export interface DreamScene {
  id: number;
  dreamKey: string;
  startedAt: string;
  endsAt: string;
  seed: number;
  kind: DreamKind;
  title: string;
  motifs: string[];
  brokenRule: string;
  transformation: DreamTransformation;
  wakingFragment: string | null;
  fragmentApplied: boolean;
  label: 'imagination';
}

export interface ComposeDreamInput {
  seed: number;
  planId: number;
  actStartMs: number;
  actEndMs: number;
  motifs: string[];
  place: PlaceId | null;
  mood: string | null;
  creaturePalette?: string[];
  recentCue?: string | null;
}

interface DreamTemplate {
  kind: DreamKind;
  transformation: DreamTransformation;
  title: (m0: string) => string;
  brokenRule: string;
  fragment: (m0: string, m1: string) => string;
}

const TEMPLATES: DreamTemplate[] = [
  {
    kind: 'recurrence',
    transformation: 'turn_door',
    title: (m0) => `The room that turned toward ${m0}`,
    brokenRule: 'A small house walks along the rim of a cup, turning its door to keep a distant light in view.',
    fragment: (m0) => `Only a hinge that could turn smoothly toward ${m0} stayed in mind.`,
  },
  {
    kind: 'play',
    transformation: 'float',
    title: (m0) => `Laughing above ${m0}`,
    brokenRule: 'Each time the sleeper laughs, gravity grows lighter until pebbles drift beside the eaves.',
    fragment: (m0) => `A buoyant feeling lingered, as if ${m0} might lift off the ground.`,
  },
  {
    kind: 'invention',
    transformation: 'water_climb',
    title: (m0) => `Water climbing ${m0}`,
    brokenRule: 'Drops climb uphill along the shape of a three-note melody and pause at the crest.',
    fragment: (m0, m1) => `An untested notion: what if ${m0} could guide a trickle toward ${m1}?`,
  },
  {
    kind: 'unease',
    transformation: 'long_path',
    title: (m0) => `The path past ${m0}`,
    brokenRule: 'Every step hurried makes the lane stretch longer, until standing still brings the bench back.',
    fragment: () => `A quiet wish to rest before setting out next time.`,
  },
  {
    kind: 'rehearsal',
    transformation: 'mirror_room',
    title: (m0) => `Two cups beside ${m0}`,
    brokenRule: 'Every doorway opens onto the same porch with a different greeting waiting on the sill.',
    fragment: (m0) => `A gentle phrase came to mind for the next time ${m0} comes up.`,
  },
  {
    kind: 'lucidity',
    transformation: 'two_moons',
    title: () => `The sky with two moons`,
    brokenRule: 'Two pale moons hang over the pond; nudging one makes the water tilt without spilling.',
    fragment: () => `A curious question about how the moon and the pond move together.`,
  },
];

function hash32(a: number, b: number, c: number): number {
  let h = (a ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (b >>> 0), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (c >>> 0), 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

function cleanMotif(raw: string): string {
  const s = raw.replace(/\s+/g, ' ').replace(/[.!?]+$/, '').trim().slice(0, 44);
  if (!s) return '';
  // Lowercase leading articles like "The lantern..." when interpolated mid-sentence
  return s.replace(/^(The|A|An)\s+/i, (m) => m.toLowerCase());
}

/**
 * Deterministically composes one compact dream scene from a sleep act and personal motifs.
 * A brand-new resident with no history dreams from a color, a sound, and its own shape.
 */
export function composeDream(input: ComposeDreamInput): Omit<DreamScene, 'id' | 'fragmentApplied'> {
  const dreamKey = `${input.planId}:${Math.floor(input.actStartMs)}`;
  const seed = hash32(input.seed, input.planId, Math.floor(input.actStartMs / 1000));
  const uniqueMotifs: string[] = [];
  for (const raw of input.motifs) {
    const cleaned = cleanMotif(raw);
    if (cleaned && !uniqueMotifs.includes(cleaned)) uniqueMotifs.push(cleaned);
    if (uniqueMotifs.length >= 2) break;
  }
  if (uniqueMotifs.length === 0) {
    const color = input.creaturePalette?.[0] ? `a warm ${input.creaturePalette[0]} glow` : 'a warm lantern glow';
    uniqueMotifs.push(color);
  }
  if (uniqueMotifs.length === 1) {
    uniqueMotifs.push(input.recentCue ? cleanMotif(input.recentCue) : 'a soft chime in the grass');
  }

  const template = TEMPLATES[seed % TEMPLATES.length];
  // Roughly 1 in 6 dreams fades completely upon waking (no waking fragment).
  const remembers = (seed >>> 8) % 6 !== 0;
  const wakingFragment = remembers ? template.fragment(uniqueMotifs[0], uniqueMotifs[1]) : null;

  return {
    dreamKey,
    startedAt: new Date(input.actStartMs).toISOString(),
    endsAt: new Date(input.actEndMs).toISOString(),
    seed,
    kind: template.kind,
    title: template.title(uniqueMotifs[0]).slice(0, 80),
    motifs: uniqueMotifs,
    brokenRule: template.brokenRule,
    transformation: template.transformation,
    wakingFragment,
    label: 'imagination',
  };
}

/** Progress 0..1 through a dream chapter at a given timestamp. */
export function dreamProgress(dream: Pick<DreamScene, 'startedAt' | 'endsAt'>, nowMs: number): number {
  const start = Date.parse(dream.startedAt);
  const end = Date.parse(dream.endsAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 1;
  return Math.max(0, Math.min(1, (nowMs - start) / (end - start)));
}
