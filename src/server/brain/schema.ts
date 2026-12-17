import { COLLECTOR_SHAPES, PART_KINDS } from '../../shared/watershed';
import { FURNISHING_KINDS, HOME_SPOTS } from '../../shared/home';
import { MARKET_GOODS } from '../../shared/residents';
import { PHYSICAL_LAWS } from '../../shared/world-laws';
import { z } from 'zod';
import {
  ABILITY_VISUALS,
  BODY_TYPES,
  COSMOS_BODY_KINDS,
  CREATION_ACTIONS,
  CREATION_KINDS,
  EAR_TYPES,
  EXPEDITION_REALMS,
  HORN_TYPES,
  LEG_TYPES,
  MAX_CREATION_OFFSET,
  MAX_PLAN_ACTS,
  MAX_WISH_REPLY,
  MAX_SKETCH_POINTS,
  MAX_SKETCH_STROKES,
  MAX_WORLD_COORD,
  MAX_WORLD_Y,
  MIN_WORLD_Y,
  OUTFIT_ACCESSORIES,
  OUTFIT_CLOAKS,
  OUTFIT_HATS,
  PAINTING_MOTIFS,
  PAINTING_STYLES,
  PATTERN_TYPES,
  PLACE_IDS,
  PROJECT_KIND_IDS,
  SCULPT_SUBKINDS,
  SETTLEMENT_STYLES,
  ROAD_STYLES,
  SIZE_TYPES,
  SKETCH_COLORS,
  TAIL_TYPES,
  WING_TYPES,
} from '../../shared/catalog';

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const DEFAULT_PALETTE = ['#8fae6b', '#f1c46b', '#3c4b3a'];

export function normalizePalette(colors: string[]): string[] {
  const clean = colors
    .filter((c) => /^#[0-9a-fA-F]{6}$/.test(c))
    .slice(0, 3)
    .map((c) => c.toLowerCase());
  while (clean.length < 3) clean.push(DEFAULT_PALETTE[clean.length]);
  return clean;
}

const paletteSchema = z
  .array(hexColor)
  .min(1)
  .max(6)
  .transform((colors) => normalizePalette(colors));

const placeSchema = z.enum(PLACE_IDS);

// Model-written text is clamped rather than rejected: one overlong field must never fail a
// whole wake / reflection / atelier reply. User-facing API schemas keep strict .max() checks.
const clamped = (max: number, min = 1) =>
  z.preprocess((value) => (typeof value === 'string' ? value.trim().slice(0, max) : value), z.string().min(min));

/** Clamped free text that may be empty (optional/defaulted fields). */
const clampedText = (max: number) =>
  z.preprocess((value) => (typeof value === 'string' ? value.trim().slice(0, max) : value), z.string());

export const bodySpecSchema = z.object({
  body: z.enum(BODY_TYPES),
  ears: z.enum(EAR_TYPES),
  wings: z.enum(WING_TYPES),
  tail: z.enum(TAIL_TYPES),
  horns: z.enum(HORN_TYPES),
  legs: z.enum(LEG_TYPES),
  pattern: z.enum(PATTERN_TYPES),
  size: z.enum(SIZE_TYPES),
});

export const identitySchema = z.object({
  name: clamped(24),
  species: clamped(40, 2),
  body: bodySpecSchema,
  palette: paletteSchema,
  traits: z.array(clamped(30)).length(3),
  longing: clamped(240),
  fear: clamped(240),
  favorite_place: placeSchema,
  birth_note: clamped(600),
  first_thought: clamped(240),
});

const durationSchema = z.number().finite().optional();

const baseAct = {
  duration: durationSchema,
  at: placeSchema.optional(),
  thought: clampedText(300).optional(),
};

export const rawActSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('go_to'), place: placeSchema }),
  z.object({ type: z.literal('idle'), ...baseAct }),
  z.object({
    type: z.literal('think'),
    ...baseAct,
    text: clampedText(400).optional(),
  }),
  z.object({ type: z.literal('sleep'), ...baseAct }),
  z.object({ type: z.literal('eat'), ...baseAct }),
  z.object({ type: z.literal('play'), ...baseAct }),
  z.object({ type: z.literal('fish'), ...baseAct }),
  z.object({ type: z.literal('forage'), ...baseAct }),
  z.object({ type: z.literal('dance'), ...baseAct }),
  z.object({ type: z.literal('tend'), ...baseAct }),
  z.object({
    type: z.literal('paint'),
    title: clamped(100),
    caption: clampedText(400).optional().default(''),
    palette: paletteSchema,
    style: z.enum(PAINTING_STYLES),
    motif: z.enum(PAINTING_MOTIFS),
    seed: z.number().finite().default(1),
    duration: durationSchema,
  }),
  z.object({
    type: z.literal('write'),
    title: clamped(120),
    body: clamped(1400),
    duration: durationSchema,
    at: placeSchema.optional(),
  }),
  z.object({
    type: z.literal('build'),
    project_id: z.coerce.number().int().positive(),
    stage_note: clampedText(300).optional(),
    duration: durationSchema,
  }),
  z.object({
    type: z.literal('wander_to'),
    x: z.number().finite().min(-40).max(40),
    z: z.number().finite().min(-40).max(40),
  }),
  z.object({
    type: z.literal('use_creation'),
    creation_id: z.coerce.number().int().positive(),
    verb: clamped(32).optional(),
    uses: z.coerce.number().int().min(1).max(3).optional(),
    duration: durationSchema,
    thought: clampedText(300).optional(),
    at: placeSchema.optional(),
  }),
]);

const memoryDraftSchema = z.object({
  text: clamped(400),
  importance: z.number().min(0).max(1).default(0.6),
});

const projectDraftSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('start'),
    title: clamped(80),
    intention: clamped(300),
    kind: z.enum(PROJECT_KIND_IDS),
    stages: z.array(clamped(120)).min(1).max(6),
  }),
  z.object({ action: z.literal('abandon'), project_id: z.coerce.number().int().positive() }),
]);

const replySchema = z.object({
  to: z.string().regex(/^(note|offering):\d+$/, 'to must be "note:<id>" or "offering:<id>"'),
  text: clamped(600),
});

const atelierRequestSchema = z.object({
  action: z.enum(CREATION_ACTIONS),
  kind: z.enum(CREATION_KINDS).optional(),
  title: clamped(80).optional(),
  idea: clamped(2400).optional(),
  creation_id: z.coerce.number().int().positive().optional(),
  place: placeSchema.optional(),
  offset_x: z.number().min(-MAX_CREATION_OFFSET).max(MAX_CREATION_OFFSET).optional(),
  offset_y: z.number().min(MIN_WORLD_Y).max(MAX_WORLD_Y).optional(),
  offset_z: z.number().min(-MAX_CREATION_OFFSET).max(MAX_CREATION_OFFSET).optional(),
  world_x: z.number().min(-MAX_WORLD_COORD).max(MAX_WORLD_COORD).optional(),
  world_y: z.number().min(MIN_WORLD_Y).max(MAX_WORLD_Y).optional(),
  world_z: z.number().min(-MAX_WORLD_COORD).max(MAX_WORLD_COORD).optional(),
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
});

const cosmosBodyDraftSchema = z.object({
  name: clamped(80),
  body_kind: z.enum(COSMOS_BODY_KINDS),
  description: clampedText(300).optional(),
  color: hexColor.optional(),
  secondary_color: hexColor.optional(),
  size: z.number().min(1).max(12).optional(),
  orbit_radius: z.number().min(28).max(88).optional(),
  elevation: z.number().min(8).max(65).optional(),
  angle: z.number().min(0).max(6.3).optional(),
  speed: z.number().min(0).max(1.5).optional(),
});

export const worldEditRequestSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('expand_land'),
    radius_delta: z.number().min(0.5).max(10).optional(),
    turf_color: hexColor.optional(),
    earth_color: hexColor.optional(),
    reason: clampedText(240).optional(),
  }),
  z.object({
    action: z.literal('add_island'),
    name: clamped(80),
    description: clampedText(300).optional(),
    x: z.number().min(-50).max(50),
    y: z.number().min(-14).max(32),
    z: z.number().min(-50).max(50),
    radius: z.number().min(2).max(14),
    height: z.number().min(1).max(10).optional(),
    turf_color: hexColor.optional(),
    rock_color: hexColor.optional(),
    bridge_to_center: z.boolean().optional(),
  }),
  z.object({
    action: z.literal('dig'),
    name: clamped(80),
    description: clampedText(300).optional(),
    x: z.number().min(-30).max(30),
    z: z.number().min(-30).max(30),
    depth: z.number().min(2).max(20),
    radius: z.number().min(1.8).max(9),
    wall_color: hexColor.optional(),
    floor_color: hexColor.optional(),
    glow_color: hexColor.optional(),
    has_stairs: z.boolean().optional(),
    has_crystal: z.boolean().optional(),
  }),
  z.object({
    action: z.literal('sculpt'),
    subkind: z.enum(SCULPT_SUBKINDS),
    name: clamped(80),
    description: clampedText(300).optional(),
    x: z.number().min(-35).max(35),
    y: z.number().min(-4).max(14).optional(),
    z: z.number().min(-35).max(35),
    radius: z.number().min(1.5).max(10),
    height: z.number().min(0.4).max(12),
    color: hexColor.optional(),
    secondary_color: hexColor.optional(),
  }),
  z.object({
    action: z.literal('shape_cosmos'),
    sky_tint: hexColor.nullable().optional(),
    aurora_color: hexColor.nullable().optional(),
    star_density: z.number().min(0.4).max(3).optional(),
    planetary_ring: z.boolean().optional(),
    add_body: cosmosBodyDraftSchema.optional(),
  }),
  z.object({
    action: z.literal('expedition'),
    realm: z.enum(EXPEDITION_REALMS),
    destination: clamped(120),
    vessel: clampedText(80).optional(),
    discovery: clamped(400),
    relic_title: clampedText(80).optional(),
    sky_body: cosmosBodyDraftSchema.pick({
      name: true,
      body_kind: true,
      color: true,
      secondary_color: true,
      size: true,
    }).optional(),
  }),
  z.object({
    action: z.literal('build_settlement'),
    name: clamped(80),
    style: z.enum(SETTLEMENT_STYLES),
    description: clampedText(300).optional(),
    x: z.number().min(-48).max(48),
    y: z.number().min(-10).max(28).optional(),
    z: z.number().min(-48).max(48),
    radius: z.number().min(3).max(16),
    density: z.number().int().min(3).max(24).optional(),
    primary_color: hexColor.optional(),
    accent_color: hexColor.optional(),
  }),
  z.object({
    action: z.literal('grow_settlement'),
    feature_id: z.coerce.number().int().positive(),
    buildings: z.coerce.number().int().min(1).max(8).optional(),
    note: clampedText(200).optional(),
  }),
  z.object({
    action: z.literal('build_road'),
    name: clamped(60),
    // A place id ("hollow", "garden", …) or "feature:<id>" for an existing world feature.
    from: z.string().trim().min(1),
    to: z.string().trim().min(1),
    style: z.enum(ROAD_STYLES).optional(),
    note: clampedText(200).optional(),
  }),
  z.object({
    action: z.literal('spawn_companion'),
    name: clamped(32),
    species: clamped(48, 2),
    role: clampedText(48).optional(),
    personality: clampedText(240).optional(),
    body: bodySpecSchema.partial().optional(),
    palette: paletteSchema.optional(),
    outfit: z
      .object({
        name: clamped(48),
        description: clampedText(200).optional(),
        hat: z.enum(OUTFIT_HATS).optional(),
        cloak: z.enum(OUTFIT_CLOAKS).optional(),
        accessory: z.enum(OUTFIT_ACCESSORIES).optional(),
        primaryColor: hexColor,
        secondaryColor: hexColor,
        accentColor: hexColor,
        designedBy: clampedText(48).optional(),
      })
      .nullable()
      .optional(),
    home_x: z.number().min(-35).max(35).optional(),
    home_z: z.number().min(-35).max(35).optional(),
  }),
  z.object({
    action: z.literal('remove_feature'),
    feature_id: z.coerce.number().int().positive(),
  }),
  z
    .object({
      action: z.literal('move_feature'),
      feature_id: z.coerce.number().int().positive(),
      x: z.number().min(-50).max(50).optional(),
      y: z.number().min(-14).max(32).optional(),
      z: z.number().min(-50).max(50).optional(),
    })
    .refine((v) => v.x !== undefined || v.y !== undefined || v.z !== undefined, {
      message: 'move_feature needs at least one of x, y, z',
    }),
  z
    .object({
      action: z.literal('resize_feature'),
      feature_id: z.coerce.number().int().positive(),
      radius: z.number().min(0.5).max(16).optional(),
      height: z.number().min(0.2).max(14).optional(),
    })
    .refine((v) => v.radius !== undefined || v.height !== undefined, {
      message: 'resize_feature needs at least one of radius, height',
    }),
  z
    .object({
      action: z.literal('recolor_feature'),
      feature_id: z.coerce.number().int().positive(),
      color: hexColor.optional(),
      secondary_color: hexColor.optional(),
    })
    .refine((v) => v.color !== undefined || v.secondary_color !== undefined, {
      message: 'recolor_feature needs at least one of color, secondary_color',
    }),
  z.object({
    action: z.literal('rename_feature'),
    feature_id: z.coerce.number().int().positive(),
    name: clamped(80),
  }),
]);

export const outfitSpecSchema = z.object({
  name: clamped(48),
  description: clampedText(200).optional(),
  hat: z.enum(OUTFIT_HATS).optional(),
  cloak: z.enum(OUTFIT_CLOAKS).optional(),
  accessory: z.enum(OUTFIT_ACCESSORIES).optional(),
  primaryColor: hexColor,
  secondaryColor: hexColor,
  accentColor: hexColor,
  designedBy: clampedText(48).optional(),
});

export const selfEvolveSchema = z.object({
  appearance: z
    .object({
      species: clamped(40, 2).optional(),
      body: bodySpecSchema.partial().optional(),
      palette: paletteSchema.optional(),
      traits: z.array(clamped(30)).min(1).max(4).optional(),
    })
    .optional(),
  outfit: outfitSpecSchema.nullable().optional(),
  grant_ability: z
    .object({
      name: clamped(60),
      description: clamped(240),
      visual: z.enum(ABILITY_VISUALS).optional(),
    })
    .optional(),
  gift_outfit: z
    .object({
      to_handle: clamped(160),
      outfit: outfitSpecSchema,
      note: clampedText(240).optional(),
    })
    .optional(),
});

const coreProposalRequestSchema = z.object({
  title: clamped(100),
  idea: clamped(1400),
  file: clamped(200).optional(),
});

const researchRequestSchema = z
  .object({
    question: clamped(400).optional(),
    query: clamped(200).optional(),
    url: clamped(2048).optional(),
    source: clamped(200).optional(),
  })
  .refine((value) => Boolean(value.question || value.query || value.url || value.source), {
    message: 'research needs at least one of question, query, url, or source',
  });

const MAX_WAKE_REPLIES = 3;
const MAX_WAKE_MEMORIES = 3;

const wakeObjectSchema = z.object({
  mood: clamped(40),
  thought: clamped(240),
  plan: z.array(rawActSchema).min(1).max(MAX_PLAN_ACTS),
  memories: z.array(memoryDraftSchema).max(MAX_WAKE_MEMORIES).optional().default([]),
  project: projectDraftSchema.nullable().optional(),
  replies: z.array(replySchema).max(MAX_WAKE_REPLIES).optional().default([]),
  journal: z
    .object({ title: clamped(120), body: clamped(1400) })
    .nullable()
    .optional(),
  atelier: atelierRequestSchema.nullable().optional(),
  research: researchRequestSchema.nullable().optional(),
  core_proposal: coreProposalRequestSchema.nullable().optional(),
  social: z
    .discriminatedUnion('action', [
      z.object({
        action: z.literal('send_postcard'),
        to_handle: clamped(160),
        message: clamped(400),
      }),
      z.object({
        action: z.literal('visit'),
        to_handle: clamped(160),
        greeting: clamped(280),
      }),
    ])
    .nullable()
    .optional(),
  world_edit: worldEditRequestSchema.nullable().optional(),
  self_evolve: selfEvolveSchema.nullable().optional(),
  make: z
    .discriminatedUnion('action', [
      z.object({
        action: z.literal('install'),
        kind: z.enum(PART_KINDS),
        at: placeSchema,
        name: clamped(40),
        link_to: z.coerce.number().int().positive().nullable().optional(),
        shape: z.enum(COLLECTOR_SHAPES).optional(),
      }),
      z.object({ action: z.literal('remove'), part_id: z.coerce.number().int().positive() }),
    ])
    .nullable()
    .optional(),
  decorate: z
    .discriminatedUnion('action', [
      z.object({ action: z.literal('place'), item: z.string().trim().regex(/^(home:\d+|offering:\d+|find:[A-Za-z0-9:_.-]{1,120})$/), spot: z.enum(HOME_SPOTS) }),
      z.object({ action: z.literal('make'), kind: z.enum(FURNISHING_KINDS), name: clamped(40), spot: z.enum(HOME_SPOTS) }),
      z.object({ action: z.literal('store'), item: z.string().trim().regex(/^home:\d+$/) }),
    ])
    .nullable()
    .optional(),
  wonder: z
    .object({
      question: clamped(200),
      guess: clamped(200),
      watch: z.string().trim().regex(/^(part:\d+|patch:(ridge|meadow|reed_bank|pond))$/),
      expect: z.enum(['rise', 'fall', 'same']),
      hours: z.number().int().min(1).max(24),
    })
    .nullable()
    .optional(),
  trade: z
    .discriminatedUnion('action', [
      z.object({
        action: z.literal('offer'),
        give: z.enum(MARKET_GOODS),
        give_qty: z.number().int().min(1).max(20),
        want: z.enum(MARKET_GOODS),
        want_qty: z.number().int().min(1).max(20),
        to: z.string().trim().regex(/^companion:\d+$/).optional(),
      }),
      z.object({ action: z.literal('accept'), offer_id: z.coerce.number().int().positive() }),
      z.object({
        action: z.literal('decline'),
        offer_id: z.coerce.number().int().positive(),
        reason: clampedText(160).optional(),
      }),
      z.object({ action: z.literal('cancel'), offer_id: z.coerce.number().int().positive() }),
      z.object({
        action: z.literal('gift'),
        to: z.string().trim().regex(/^companion:\d+$/),
        item: z.enum(MARKET_GOODS),
        qty: z.number().int().min(1).max(10),
        note: clampedText(140).optional(),
      }),
    ])
    .nullable()
    .optional(),
  village_work: z
    .object({ action: z.enum(['levee', 'raised_shelf', 'repair_path']) })
    .nullable()
    .optional(),
  sky: z
    .discriminatedUnion('action', [
      z.object({
        action: z.literal('signal'),
        pair_ref: clamped(64),
        rhythm: clamped(80),
        clue_wonder_id: z.coerce.number().int().positive().optional(),
      }),
      z.object({ action: z.literal('name_star'), pair_ref: clamped(64), name: clamped(40) }),
      z.object({ action: z.literal('test_clue'), pair_ref: clamped(64), clue_key: clamped(80) }),
      z.object({ action: z.literal('go_quiet'), pair_ref: clamped(64) }),
    ])
    .nullable()
    .optional(),
  world_law: z
    .discriminatedUnion('action', [
      z.object({ action: z.literal('enact'), law: z.enum(PHYSICAL_LAWS), reason: clampedText(180).optional() }),
      z.object({ action: z.literal('reverse'), law: z.enum(PHYSICAL_LAWS), reason: clampedText(180).optional() }),
    ])
    .nullable()
    .optional(),
  /** Answering one open visitor wish. Unknown or already-answered ids are ignored by the runtime. */
  wish: z
    .object({
      request_id: z.coerce.number().int().positive(),
      reply: clamped(MAX_WISH_REPLY),
    })
    .nullable()
    .optional(),
});

/** Optional top-level wake blocks: a malformed one is dropped instead of failing the whole wake. */
const OPTIONAL_WAKE_BLOCKS = [
  'project',
  'journal',
  'atelier',
  'research',
  'core_proposal',
  'social',
  'world_edit',
  'self_evolve',
  'make',
  'decorate',
  'wonder',
  'trade',
  'village_work',
  'sky',
  'world_law',
  'wish',
] as const satisfies readonly (keyof typeof wakeObjectSchema.shape)[];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isPlaceId = (value: unknown): boolean =>
  typeof value === 'string' && (PLACE_IDS as readonly string[]).includes(value);

const isPositiveId = (value: unknown): boolean => {
  if (value === null || value === undefined || typeof value === 'boolean' || value === '') return false;
  const n = Number(value);
  return Number.isFinite(n) && n > 0;
};

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

/**
 * Repairs the small, common slips models make in a single act (missing paint fields, unknown
 * places, junk ids) and returns null when the act cannot be saved. Valid acts pass unchanged.
 */
function salvageAct(value: unknown): Record<string, unknown> | null {
  if (!isRecord(value)) return null;
  const act: Record<string, unknown> = { ...value };
  if ('at' in act && act.at !== undefined && !isPlaceId(act.at)) delete act.at;
  if ('duration' in act && act.duration !== undefined && !(typeof act.duration === 'number' && Number.isFinite(act.duration))) {
    delete act.duration;
  }
  switch (act.type) {
    case 'go_to':
      if (!isPlaceId(act.place)) return null;
      break;
    case 'build':
      if (!isPositiveId(act.project_id)) return null;
      break;
    case 'use_creation':
      if (!isPositiveId(act.creation_id)) return null;
      break;
    case 'paint': {
      if (typeof act.title !== 'string' || !act.title.trim()) act.title = 'A small painting';
      const colors = Array.isArray(act.palette)
        ? act.palette.filter((c): c is string => typeof c === 'string' && HEX_RE.test(c)).slice(0, 6)
        : [];
      act.palette = colors.length > 0 ? colors : [...DEFAULT_PALETTE];
      if (!(PAINTING_STYLES as readonly unknown[]).includes(act.style)) act.style = 'meadow';
      if (!(PAINTING_MOTIFS as readonly unknown[]).includes(act.motif)) act.motif = 'bloom';
      if (act.seed !== undefined && !(typeof act.seed === 'number' && Number.isFinite(act.seed))) act.seed = 1;
      if (act.caption !== undefined && typeof act.caption !== 'string') delete act.caption;
      break;
    }
  }
  return rawActSchema.safeParse(act).success ? act : null;
}

const keepValid = (items: unknown, schema: z.ZodType, max: number): unknown =>
  Array.isArray(items) ? items.filter((item) => schema.safeParse(item).success).slice(0, max) : undefined;

/** Short, model-text-free label for an act in salvage logs. */
const actLabel = (value: unknown): string =>
  isRecord(value) && typeof value.type === 'string' ? value.type.slice(0, 24) : typeof value;

const droppedCount = (before: unknown, after: unknown): string | null => {
  if (before === undefined) return null;
  if (!Array.isArray(before)) return 'not a list';
  const dropped = before.length - (Array.isArray(after) ? after.length : 0);
  return dropped > 0 ? String(dropped) : null;
};

/**
 * Salvages a model wake reply before strict validation: one malformed act, reply, memory or
 * optional block is dropped (or repaired) instead of rejecting the whole wake. mood/thought and a
 * non-empty plan array are still required, and a plan whose acts are all invalid is emptied so
 * strict validation fails and LiveBrain's repair turn runs. Anything changed is logged once.
 */
function salvageWakeResponse(value: unknown): unknown {
  if (!isRecord(value)) return value;
  const out: Record<string, unknown> = { ...value };
  const summary: Record<string, string> = {};
  if (Array.isArray(out.plan) && out.plan.length > 0) {
    const repaired: string[] = [];
    const dropped: string[] = [];
    const acts: Record<string, unknown>[] = [];
    for (const raw of out.plan) {
      const act = salvageAct(raw);
      if (!act) dropped.push(actLabel(raw));
      else {
        if (JSON.stringify(act) !== JSON.stringify(raw)) repaired.push(actLabel(act));
        acts.push(act);
      }
    }
    out.plan = acts.slice(0, MAX_PLAN_ACTS);
    if (repaired.length) summary.repaired_acts = repaired.join(',');
    if (dropped.length) summary.dropped_acts = `${dropped.join(',')} (${dropped.length}/${(value.plan as unknown[]).length})`;
    if (acts.length > MAX_PLAN_ACTS) summary.trimmed_acts = String(acts.length - MAX_PLAN_ACTS);
  }
  if ('replies' in out) {
    out.replies = keepValid(out.replies, replySchema, MAX_WAKE_REPLIES);
    const dropped = droppedCount(value.replies, out.replies);
    if (dropped) summary.dropped_replies = dropped;
  }
  if ('memories' in out) {
    out.memories = keepValid(out.memories, memoryDraftSchema, MAX_WAKE_MEMORIES);
    const dropped = droppedCount(value.memories, out.memories);
    if (dropped) summary.dropped_memories = dropped;
  }
  const droppedBlocks: string[] = [];
  for (const key of OPTIONAL_WAKE_BLOCKS) {
    if (out[key] === undefined || out[key] === null) continue;
    if (!wakeObjectSchema.shape[key].safeParse(out[key]).success) {
      delete out[key];
      droppedBlocks.push(key);
    }
  }
  if (droppedBlocks.length) summary.dropped_blocks = droppedBlocks.join(',');
  if (Object.keys(summary).length > 0) console.warn('[poppop] wake response salvaged:', summary);
  return out;
}

export const wakeResponseSchema = z.preprocess(salvageWakeResponse, wakeObjectSchema);

export const reflectionResponseSchema = z.object({
  beliefs: z
    .array(
      z.object({
        text: clamped(240),
        confidence: z.number().min(0).max(1),
      }),
    )
    .max(16),
  self_story: clamped(2000),
});

export type ParsedWakeResponse = z.infer<typeof wakeResponseSchema>;
export type ParsedIdentity = z.infer<typeof identitySchema>;

/** Extract the first JSON object from model output, tolerating code fences and stray prose. */
export function extractJsonObject(content: string): unknown {
  let text = content.trim();
  if (!text) throw new Error('Model returned empty content');
  text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/m, '').trim();
  try {
    return JSON.parse(text);
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(text.slice(start, end + 1));
    }
    throw new Error('Model output did not contain a JSON object');
  }
}

export function formatZodError(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.length ? issue.path.join('.') : '(root)'}: ${issue.message}`)
    .join('; ');
}

export const coreProposalDraftSchema = z.object({
  title: clamped(120),
  summary: clamped(1600),
  file: clamped(200),
  content: z.string().min(1).max(200_000),
});

export const sketchStrokeSchema = z.object({
  color: z.enum(SKETCH_COLORS),
  points: z
    .array(z.tuple([z.number().int().min(0).max(160), z.number().int().min(0).max(120)]))
    .min(2)
    .max(MAX_SKETCH_POINTS),
});

export const sketchSpecSchema = z.object({
  width: z.literal(160),
  height: z.literal(120),
  strokes: z.array(sketchStrokeSchema).min(1).max(MAX_SKETCH_STROKES),
});

export const benchReplySchema = z.object({
  reply: clamped(360),
  mood: clamped(40).optional().nullable(),
  wander_off: z.boolean().optional().default(false),
});

export const visitTurnSchema = z.object({
  reply: clamped(280),
  mood: clamped(40),
  goodbye: z.boolean().optional().default(false),
  memory: clamped(220).nullable().optional(),
});
