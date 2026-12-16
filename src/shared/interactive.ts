/**
 * Shared, serialisable behaviour contracts for conjured creations.
 *
 * Appearance (primitive shapes, meshes, web windows, future asset tiers) is deliberately kept
 * separate from behaviour: any creation can carry a small set of validated traits, trigger→effect
 * rules and a collider. The server owns all state and physics; the client only renders and sends
 * intents. Everything in this file is pure and safe to share with the browser bundle.
 */

export const MAX_CREATION_TRAITS = 5;
export const MAX_RULE_EFFECTS = 4;
export const MAX_ACTIVE_ENTITIES = 40;
export const MAX_ENTITY_TTL_MS = 8_000;

export type InstrumentTimbre = 'chime' | 'bell' | 'drum' | 'harp' | 'horn' | 'gong';

export interface ProjectileSpec {
  shape: string;
  color: string;
  size: number;
  emissive?: string;
}

export interface LauncherTrait {
  type: 'launcher';
  projectile: ProjectileSpec;
  minSpeed: number;
  maxSpeed: number;
  cooldownMs: number;
  spread: number;
  gravityScale: number;
  /** `null` means infinite ammunition. */
  ammo: number | null;
  parts?: { pouch?: string; band?: string; muzzle?: string };
}

export interface TargetTrait {
  type: 'target';
  reaction: 'wobble' | 'topple' | 'ring' | 'burst';
  score: number;
  resetMs: number;
}

export interface InstrumentTrait {
  type: 'instrument';
  timbre: InstrumentTimbre;
  notes?: number[];
}

export interface ToggleTrait {
  type: 'toggle';
  initialOn: boolean;
  lightColor?: string;
  spinSpeed?: number;
}

export type RuleTrigger = 'hit' | 'fire' | 'use' | 'toggle' | 'reset';

export type RuleEffect =
  | { type: 'score'; amount: number }
  | { type: 'sound'; timbre: InstrumentTimbre }
  | { type: 'burst'; color: string; count: number; speed?: number }
  | {
      type: 'emit';
      projectile: ProjectileSpec;
      speed: number;
      pitch?: number;
      spread?: number;
      gravityScale?: number;
      ttlMs?: number;
    }
  | { type: 'light'; color: string; intensity: number; durationMs: number }
  | { type: 'message'; text: string };

export interface RuleTrait {
  type: 'rule';
  on: RuleTrigger;
  effects: RuleEffect[];
}

export type CreationTrait = LauncherTrait | TargetTrait | InstrumentTrait | ToggleTrait | RuleTrait;

export type CreationTraitType = CreationTrait['type'];

export interface CreationCollider {
  type: 'sphere' | 'box' | 'cylinder';
  radius?: number;
  height?: number;
  size?: [number, number, number];
}

export interface CreationPartDef {
  shape?: string;
  node?: string;
  socket?: [number, number, number];
}

export type CreationParts = Record<string, CreationPartDef>;

export interface WorldEntity {
  id: number;
  kind: 'projectile';
  ownerCreationId: number | null;
  visual: ProjectileSpec;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  radius: number;
  gravity: number;
  /** Remaining lifetime in milliseconds. */
  ttlMs: number;
}

export interface CreationVerb {
  id: string;
  label: string;
  hint: string;
  primary?: boolean;
  needsAim?: boolean;
}

export type CreationLiveEvent =
  | {
      kind: 'use';
      id: number;
      verb: string;
      actorName: string;
      label: string;
      sound?: string;
      timbre?: InstrumentTimbre;
      notes?: number[];
      text?: string;
      x: number;
      y: number;
      z: number;
    }
  | { kind: 'state'; id: number; state: Record<string, unknown> }
  | {
      kind: 'hit';
      id: number | null;
      targetKind: 'creation' | 'pop';
      entityId: number;
      x: number;
      y: number;
      z: number;
      color: string;
      reaction: 'wobble' | 'topple' | 'ring' | 'burst' | 'startle';
      points: number;
      score?: number;
      label: string;
    }
  | {
      kind: 'fx';
      id: number;
      fx: 'burst' | 'light' | 'sound' | 'message';
      x: number;
      y: number;
      z: number;
      color?: string;
      intensity?: number;
      count?: number;
      timbre?: InstrumentTimbre;
      text?: string;
    };

export function isLauncherTrait(t: CreationTrait): t is LauncherTrait {
  return t.type === 'launcher';
}
export function isTargetTrait(t: CreationTrait): t is TargetTrait {
  return t.type === 'target';
}
export function isRuleTrait(t: CreationTrait): t is RuleTrait {
  return t.type === 'rule';
}

/** Default persistent state for a creation's traits. Unknown old shapes are tolerated. */
export function defaultStateForTraits(traits: CreationTrait[]): Record<string, unknown> {
  const state: Record<string, unknown> = { score: 0 };
  for (const trait of traits) {
    if (trait.type === 'launcher') {
      state.ammoRemaining = trait.ammo;
      state.cooldownUntil = 0;
      state.shots = 0;
    } else if (trait.type === 'target') {
      state.hits = 0;
      state.score = Number(state.score ?? 0);
      state.toppledUntil = 0;
    } else if (trait.type === 'instrument') {
      state.plays = 0;
    } else if (trait.type === 'toggle') {
      state.on = trait.initialOn;
    }
  }
  return state;
}

/** Fill in newly added trait defaults without discarding persisted values. */
export function syncStateWithTraits(
  traits: CreationTrait[],
  persisted: Record<string, unknown> | null | undefined,
): Record<string, unknown> {
  const next: Record<string, unknown> = { score: 0, ...(persisted ?? {}) };
  for (const trait of traits) {
    if (trait.type === 'launcher') {
      if (!(typeof next.ammoRemaining === 'number' || next.ammoRemaining === null)) next.ammoRemaining = trait.ammo;
      if (typeof next.cooldownUntil !== 'number') next.cooldownUntil = 0;
      if (typeof next.shots !== 'number') next.shots = 0;
    } else if (trait.type === 'target') {
      if (typeof next.hits !== 'number') next.hits = 0;
      if (typeof next.score !== 'number') next.score = 0;
      if (typeof next.toppledUntil !== 'number') next.toppledUntil = 0;
    } else if (trait.type === 'instrument') {
      if (typeof next.plays !== 'number') next.plays = 0;
    } else if (trait.type === 'toggle') {
      if (typeof next.on !== 'boolean') next.on = trait.initialOn;
    }
  }
  return next;
}

export function creationVerbs(traits: CreationTrait[], state?: Record<string, unknown> | null): CreationVerb[] {
  const verbs: CreationVerb[] = [];
  const seen = new Set<string>();
  const add = (verb: CreationVerb) => {
    if (seen.has(verb.id)) return;
    seen.add(verb.id);
    verbs.push(verb);
  };
  for (const trait of traits) {
    if (trait.type === 'launcher') {
      add({
        id: 'fire',
        label: 'Pull & fire',
        hint: `Aim and release to launch a ${trait.projectile.shape}.`,
        primary: true,
        needsAim: true,
      });
    } else if (trait.type === 'instrument') {
      add({ id: 'play', label: 'Play', hint: `Make the ${trait.timbre} sound.`, primary: true });
    } else if (trait.type === 'toggle') {
      const on = state && typeof state.on === 'boolean' ? state.on : trait.initialOn;
      add({ id: 'toggle', label: on ? 'Turn off' : 'Turn on', hint: 'Switch this between on and off.', primary: true });
    } else if (trait.type === 'target') {
      add({ id: 'reset', label: 'Reset', hint: 'Clear its score and knock it back upright.' });
    } else if (trait.type === 'rule' && trait.on === 'use') {
      add({ id: 'use', label: 'Use', hint: 'Trigger its effect.', primary: verbs.length === 0 });
    }
  }
  return verbs;
}

export function primaryVerbFor(traits: CreationTrait[], state?: Record<string, unknown> | null): CreationVerb | null {
  return creationVerbs(traits, state).find((verb) => verb.primary) ?? null;
}

export function nextInstrumentNote(timbre: InstrumentTimbre, seed: number): number {
  const scales: Record<InstrumentTimbre, number[]> = {
    chime: [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5],
    bell: [392.0, 523.25, 659.25, 783.99],
    drum: [110.0, 146.83, 196.0],
    harp: [261.63, 329.63, 392.0, 523.25, 659.25, 783.99],
    horn: [196.0, 246.94, 293.66, 392.0],
    gong: [130.81, 196.0, 261.63],
  };
  const notes = scales[timbre] ?? scales.chime;
  return notes[Math.abs(Math.floor(seed)) % notes.length];
}

export interface InferredBehavior {
  traits: CreationTrait[];
  parts: CreationParts;
  collider: CreationCollider;
}

const PROJECTILE_KEYWORDS: Array<[RegExp, string, string]> = [
  [/\b(acorn|corn|nut)\b/i, 'acorn', '#8f6544'],
  [/\b(snowball|snow ball|ice ball)\b/i, 'sphere', '#eef6ff'],
  [/\b(fireball|fire ball|flame|firework|firecracker|rocket|comet|star)\b/i, 'star', '#ff9b45'],
  [/\b(water|bubble|bubblegum)\b/i, 'sphere', '#7fd4ee'],
  [/\b(arrow|bolt|dart)\b/i, 'arrow', '#c9a36b'],
  [/\b(pea|marble|gem|jewel)\b/i, 'sphere', '#78c88c'],
  [/\b(ball|stone|pebble|rock|meteor)\b/i, 'sphere', '#9b8f80'],
];

function inferProjectile(prompt: string): ProjectileSpec {
  for (const [re, shape, color] of PROJECTILE_KEYWORDS) {
    if (re.test(prompt)) return { shape, color, size: 0.22 };
  }
  return { shape: 'pebble', color: '#8f6544', size: 0.22 };
}

/**
 * Deterministic prompt → behaviour inference used by the free tier, visitor conjuring and fallback.
 * The LLM atelier can emit richer traits explicitly; this guarantees common toys still work offline.
 */
export function inferTraitsFromPrompt(rawPrompt: string): InferredBehavior {
  const prompt = rawPrompt.trim();
  const lower = prompt.toLowerCase();
  const traits: CreationTrait[] = [];
  const parts: CreationParts = {};

  if (/\b(slingshot|catapult|ballista|bow|cannon|bazooka|zooka|blaster|launcher|pea ?shooter|bubble ?wand|confetti cannon|mortar|trebuchet)\b/i.test(lower)) {
    const projectile = inferProjectile(prompt);
    const isCannon = /\b(cannon|mortar|bazooka|zooka|blaster)\b/i.test(lower);
    const isCatapult = /\b(catapult|trebuchet)\b/i.test(lower);
    const isBow = /\bbow\b/i.test(lower);
    const isWand = /\b(bubble|confetti) ?wand\b/i.test(lower);
    if (!isCannon && !isCatapult && !isBow && !isWand) {
      parts.fork = { shape: 'fork' };
      parts.bandL = { shape: 'bandL' };
      parts.bandR = { shape: 'bandR' };
      parts.pouch = { shape: 'pouch' };
    } else if (isBow) {
      parts.bow = { shape: 'bow' };
      parts.string = { shape: 'string' };
    } else {
      parts.barrel = { shape: 'barrel' };
      parts.base = { shape: 'base' };
    }
    if (/\bfire\b/i.test(lower) && !/\b(fireball|firework)\b/i.test(lower)) {
      // "a slingshot that shoots fireballs" is handled below; a bare "fire" still upgrades the projectile.
      projectile.shape = 'star';
      projectile.color = '#ff9b45';
      projectile.emissive = '#ff6a1a';
    }
    if (/\bfireballs?\b/i.test(lower)) {
      projectile.shape = 'star';
      projectile.color = '#ff9b45';
      projectile.emissive = '#ff6a1a';
    }
    traits.push({
      type: 'launcher',
      projectile,
      minSpeed: isCannon ? 8 : isCatapult ? 6 : 4.5,
      maxSpeed: isCannon ? 22 : isCatapult ? 15 : isWand ? 10 : 15,
      cooldownMs: isCannon ? 800 : isCatapult ? 700 : 420,
      spread: isCannon ? 7 : 4,
      gravityScale: isWand ? 0.15 : isCatapult ? 1.05 : 0.85,
      ammo: null,
      parts: isWand || isCannon || isCatapult || isBow ? { muzzle: isBow ? 'bow' : 'barrel' } : { pouch: 'pouch', band: 'bandL', muzzle: 'pouch' },
    });
    // A slingshot can be picked up and used by PopPop even when no target exists yet.
  }

  if (/\b(target|bullseye|bull's-eye|tin cans?|can stack|can pyramid|pi[nñ]ata|gong|scoreboard|knockdown|dunk tank)\b/i.test(lower)) {
    const topple = /\b(tin cans?|cans?|pi[nñ]ata|stack|pyramid|bottles?)\b/i.test(lower);
    const ring = /\b(gong|bell|chime)\b/i.test(lower);
    const bullseye = /\b(bullseye|bull's-eye|target)\b/i.test(lower);
    traits.push({
      type: 'target',
      reaction: topple ? 'topple' : ring ? 'ring' : bullseye ? 'ring' : 'wobble',
      score: bullseye ? 10 : 5,
      resetMs: 1500,
    });
  }

  if (/\b(chime|bell|gong|drum|harp|lyre|horn|trumpet|flute|piano|music box|instrument|xylophone|marimba|kalimba)\b/i.test(lower)) {
    const timbre: InstrumentTimbre = /\bgong\b/.test(lower)
      ? 'gong'
      : /\b(bell|carillon)\b/.test(lower)
        ? 'bell'
        : /\bdrum\b/.test(lower)
          ? 'drum'
          : /\bharp\b/.test(lower)
            ? 'harp'
            : /\b(horn|trumpet|flute)\b/.test(lower)
              ? 'horn'
              : 'chime';
    traits.push({ type: 'instrument', timbre });
    parts.chime = { shape: 'chime' };
  }

  if (/\b(lamp|lantern|campfire|fire ?pit|bonfire|hearth|stove|windmill|fountain|radio|fan|lightbox|bulb|beacon)\b/i.test(lower)) {
    const color = /\b(fire|campfire|bonfire|hearth|flame)\b/i.test(lower) ? '#ff9b45' : '#ffd584';
    traits.push({ type: 'toggle', initialOn: true, lightColor: color, spinSpeed: /\b(windmill|fan|turbine)\b/i.test(lower) ? 1.4 : 0.4 });
  }

  if (/\b(when hit|on hit|bursts? into|explodes? into|pops? into)\b/i.test(lower) && !traits.some((t) => t.type === 'target')) {
    const color = /\b(red|crimson)\b/.test(lower)
      ? '#d9534f'
      : /\b(blue|cyan)\b/.test(lower)
        ? '#5a9be0'
        : /\b(green|moss)\b/.test(lower)
          ? '#5ea36a'
          : /\b(gold|yellow|sun)\b/.test(lower)
            ? '#e8be56'
            : '#f1c46b';
    traits.push({
      type: 'rule',
      on: 'hit',
      effects: [
        { type: 'burst', color, count: 10, speed: 2.6 },
        { type: 'sound', timbre: 'chime' },
      ],
    });
  }

  if (traits.length === 0) return { traits, parts, collider: { type: 'sphere', radius: 0.6 } };
  if (traits.some((t) => t.type === 'target')) return { traits, parts, collider: { type: 'sphere', radius: 0.75 } };
  if (traits.some((t) => t.type === 'launcher')) return { traits, parts, collider: { type: 'sphere', radius: 0.6 } };
  return { traits, parts, collider: { type: 'sphere', radius: 0.8 } };
}

/** Whether a trait set contains a verb that requires active simulation. */
export function hasPlayableTraits(traits: CreationTrait[]): boolean {
  return traits.some((trait) => trait.type === 'launcher' || trait.type === 'target' || trait.type === 'instrument' || trait.type === 'toggle' || (trait.type === 'rule' && trait.on === 'use'));
}

export function traitSummary(traits: CreationTrait[]): string {
  return traits
    .map((trait) => {
      if (trait.type === 'launcher') return `fires ${trait.projectile.shape}s`;
      if (trait.type === 'target') return `${trait.reaction} target worth ${trait.score}`;
      if (trait.type === 'instrument') return `${trait.timbre} you can play`;
      if (trait.type === 'toggle') return 'can be switched on/off';
      return `reacts when ${trait.on}`;
    })
    .join('; ');
}

/** State sentence for wake context / modal. */
export function describeCreationState(traits: CreationTrait[], state: Record<string, unknown> | null | undefined): string {
  if (!state) return '';
  const pieces: string[] = [];
  const score = typeof state.score === 'number' ? state.score : 0;
  if (traits.some((t) => t.type === 'target')) pieces.push(`score ${score}`);
  for (const trait of traits) {
    if (trait.type === 'launcher') {
      const ammo = state.ammoRemaining;
      pieces.push(typeof ammo === 'number' ? `${ammo} shot${ammo === 1 ? '' : 's'} left` : 'infinite ammo');
      if (typeof state.shots === 'number' && state.shots > 0) pieces.push(`${state.shots} fired`);
    } else if (trait.type === 'toggle') {
      pieces.push(state.on === false ? 'off' : 'on');
    } else if (trait.type === 'instrument' && typeof state.plays === 'number' && state.plays > 0) {
      pieces.push(`played ${state.plays}×`);
    }
  }
  return pieces.join(', ');
}
