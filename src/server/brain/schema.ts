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
  name: z.string().trim().min(1).max(24),
  species: z.string().trim().min(2).max(40),
  body: bodySpecSchema,
  palette: paletteSchema,
  traits: z.array(z.string().trim().min(1).max(30)).length(3),
  longing: z.string().trim().min(1).max(240),
  fear: z.string().trim().min(1).max(240),
  favorite_place: placeSchema,
  birth_note: z.string().trim().min(1).max(600),
  first_thought: z.string().trim().min(1).max(240),
});

const durationSchema = z.number().finite().optional();

const baseAct = {
  duration: durationSchema,
  at: placeSchema.optional(),
  thought: z.string().trim().max(300).optional(),
};

export const rawActSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('go_to'), place: placeSchema }),
  z.object({ type: z.literal('idle'), ...baseAct }),
  z.object({
    type: z.literal('think'),
    ...baseAct,
    text: z.string().trim().max(400).optional(),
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
    title: z.string().trim().min(1).max(100),
    caption: z.string().trim().max(400).optional().default(''),
    palette: paletteSchema,
    style: z.enum(PAINTING_STYLES),
    motif: z.enum(PAINTING_MOTIFS),
    seed: z.number().finite().default(1),
    duration: durationSchema,
  }),
  z.object({
    type: z.literal('write'),
    title: z.string().trim().min(1).max(120),
    body: z.string().trim().min(1).max(1400),
    duration: durationSchema,
    at: placeSchema.optional(),
  }),
  z.object({
    type: z.literal('build'),
    project_id: z.coerce.number().int().positive(),
    stage_note: z.string().trim().max(300).optional(),
    duration: durationSchema,
  }),
  z.object({
    type: z.literal('wander_to'),
    x: z.number().finite().min(-40).max(40),
    z: z.number().finite().min(-40).max(40),
  }),
]);

const memoryDraftSchema = z.object({
  text: z.string().trim().min(1).max(400),
  importance: z.number().min(0).max(1).default(0.6),
});

const projectDraftSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('start'),
    title: z.string().trim().min(1).max(80),
    intention: z.string().trim().min(1).max(300),
    kind: z.enum(PROJECT_KIND_IDS),
    stages: z.array(z.string().trim().min(1).max(120)).min(1).max(6),
  }),
  z.object({ action: z.literal('abandon'), project_id: z.coerce.number().int().positive() }),
]);

const replySchema = z.object({
  to: z.string().regex(/^(note|offering):\d+$/, 'to must be "note:<id>" or "offering:<id>"'),
  text: z.string().trim().min(1).max(600),
});

const atelierRequestSchema = z.object({
  action: z.enum(CREATION_ACTIONS),
  kind: z.enum(CREATION_KINDS).optional(),
  title: z.string().trim().min(1).max(80).optional(),
  idea: z.string().trim().min(1).max(1600).optional(),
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
  name: z.string().trim().min(1).max(80),
  body_kind: z.enum(COSMOS_BODY_KINDS),
  description: z.string().trim().max(300).optional(),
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
    reason: z.string().trim().max(240).optional(),
  }),
  z.object({
    action: z.literal('add_island'),
    name: z.string().trim().min(1).max(80),
    description: z.string().trim().max(300).optional(),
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
    name: z.string().trim().min(1).max(80),
    description: z.string().trim().max(300).optional(),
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
    name: z.string().trim().min(1).max(80),
    description: z.string().trim().max(300).optional(),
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
    destination: z.string().trim().min(1).max(120),
    vessel: z.string().trim().max(80).optional(),
    discovery: z.string().trim().min(1).max(400),
    relic_title: z.string().trim().max(80).optional(),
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
    name: z.string().trim().min(1).max(80),
    style: z.enum(SETTLEMENT_STYLES),
    description: z.string().trim().max(300).optional(),
    x: z.number().min(-48).max(48),
    y: z.number().min(-10).max(28).optional(),
    z: z.number().min(-48).max(48),
    radius: z.number().min(3).max(16),
    density: z.number().int().min(3).max(24).optional(),
    primary_color: hexColor.optional(),
    accent_color: hexColor.optional(),
  }),
  z.object({
    action: z.literal('spawn_companion'),
    name: z.string().trim().min(1).max(32),
    species: z.string().trim().min(2).max(48),
    role: z.string().trim().max(48).optional(),
    personality: z.string().trim().max(240).optional(),
    body: bodySpecSchema.partial().optional(),
    palette: paletteSchema.optional(),
    outfit: z
      .object({
        name: z.string().trim().min(1).max(48),
        description: z.string().trim().max(200).optional(),
        hat: z.enum(OUTFIT_HATS).optional(),
        cloak: z.enum(OUTFIT_CLOAKS).optional(),
        accessory: z.enum(OUTFIT_ACCESSORIES).optional(),
        primaryColor: hexColor,
        secondaryColor: hexColor,
        accentColor: hexColor,
        designedBy: z.string().trim().max(48).optional(),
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
    name: z.string().trim().min(1).max(80),
  }),
]);

export const outfitSpecSchema = z.object({
  name: z.string().trim().min(1).max(48),
  description: z.string().trim().max(200).optional(),
  hat: z.enum(OUTFIT_HATS).optional(),
  cloak: z.enum(OUTFIT_CLOAKS).optional(),
  accessory: z.enum(OUTFIT_ACCESSORIES).optional(),
  primaryColor: hexColor,
  secondaryColor: hexColor,
  accentColor: hexColor,
  designedBy: z.string().trim().max(48).optional(),
});

export const selfEvolveSchema = z.object({
  appearance: z
    .object({
      species: z.string().trim().min(2).max(40).optional(),
      body: bodySpecSchema.partial().optional(),
      palette: paletteSchema.optional(),
      traits: z.array(z.string().trim().min(1).max(30)).min(1).max(4).optional(),
    })
    .optional(),
  outfit: outfitSpecSchema.nullable().optional(),
  grant_ability: z
    .object({
      name: z.string().trim().min(1).max(60),
      description: z.string().trim().min(1).max(240),
      visual: z.enum(ABILITY_VISUALS).optional(),
    })
    .optional(),
  gift_outfit: z
    .object({
      to_handle: z.string().trim().min(1).max(160),
      outfit: outfitSpecSchema,
      note: z.string().trim().max(240).optional(),
    })
    .optional(),
});

const coreProposalRequestSchema = z.object({
  title: z.string().trim().min(1).max(100),
  idea: z.string().trim().min(1).max(1400),
  file: z.string().trim().min(1).max(200).optional(),
});

const researchRequestSchema = z
  .object({
    question: z.string().trim().min(1).max(400).optional(),
    query: z.string().trim().min(1).max(200).optional(),
    url: z.string().trim().min(1).max(2048).optional(),
    source: z.string().trim().min(1).max(200).optional(),
  })
  .refine((value) => Boolean(value.question || value.query || value.url || value.source), {
    message: 'research needs at least one of question, query, url, or source',
  });

export const wakeResponseSchema = z.object({
  mood: z.string().trim().min(1).max(40),
  thought: z.string().trim().min(1).max(240),
  plan: z.array(rawActSchema).min(1).max(MAX_PLAN_ACTS),
  memories: z.array(memoryDraftSchema).max(3).optional().default([]),
  project: projectDraftSchema.nullable().optional(),
  replies: z.array(replySchema).max(3).optional().default([]),
  journal: z
    .object({ title: z.string().trim().min(1).max(120), body: z.string().trim().min(1).max(1400) })
    .nullable()
    .optional(),
  atelier: atelierRequestSchema.nullable().optional(),
  research: researchRequestSchema.nullable().optional(),
  core_proposal: coreProposalRequestSchema.nullable().optional(),
  social: z
    .discriminatedUnion('action', [
      z.object({
        action: z.literal('send_postcard'),
        to_handle: z.string().trim().min(1).max(160),
        message: z.string().trim().min(1).max(400),
      }),
      z.object({
        action: z.literal('visit'),
        to_handle: z.string().trim().min(1).max(160),
        greeting: z.string().trim().min(1).max(280),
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
        name: z.string().trim().min(1).max(40),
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
      z.object({ action: z.literal('make'), kind: z.enum(FURNISHING_KINDS), name: z.string().trim().min(1).max(40), spot: z.enum(HOME_SPOTS) }),
      z.object({ action: z.literal('store'), item: z.string().trim().regex(/^home:\d+$/) }),
    ])
    .nullable()
    .optional(),
  wonder: z
    .object({
      question: z.string().trim().min(1).max(200),
      guess: z.string().trim().min(1).max(200),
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
        reason: z.string().trim().max(160).optional(),
      }),
      z.object({ action: z.literal('cancel'), offer_id: z.coerce.number().int().positive() }),
      z.object({
        action: z.literal('gift'),
        to: z.string().trim().regex(/^companion:\d+$/),
        item: z.enum(MARKET_GOODS),
        qty: z.number().int().min(1).max(10),
        note: z.string().trim().max(140).optional(),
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
        pair_ref: z.string().trim().min(1).max(64),
        rhythm: z.string().trim().min(1).max(80),
        clue_wonder_id: z.coerce.number().int().positive().optional(),
      }),
      z.object({ action: z.literal('name_star'), pair_ref: z.string().trim().min(1).max(64), name: z.string().trim().min(1).max(40) }),
      z.object({ action: z.literal('test_clue'), pair_ref: z.string().trim().min(1).max(64), clue_key: z.string().trim().min(1).max(80) }),
      z.object({ action: z.literal('go_quiet'), pair_ref: z.string().trim().min(1).max(64) }),
    ])
    .nullable()
    .optional(),
  world_law: z
    .discriminatedUnion('action', [
      z.object({ action: z.literal('enact'), law: z.enum(PHYSICAL_LAWS), reason: z.string().trim().max(180).optional() }),
      z.object({ action: z.literal('reverse'), law: z.enum(PHYSICAL_LAWS), reason: z.string().trim().max(180).optional() }),
    ])
    .nullable()
    .optional(),
});

export const reflectionResponseSchema = z.object({
  beliefs: z
    .array(
      z.object({
        text: z.string().trim().min(1).max(240),
        confidence: z.number().min(0).max(1),
      }),
    )
    .max(16),
  self_story: z.string().trim().min(1).max(2000),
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
  title: z.string().trim().min(1).max(120),
  summary: z.string().trim().min(1).max(1600),
  file: z.string().trim().min(1).max(200),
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
  reply: z.string().trim().min(1).max(360),
  mood: z.string().trim().min(1).max(40).optional().nullable(),
  wander_off: z.boolean().optional().default(false),
});

export const visitTurnSchema = z.object({
  reply: z.string().trim().min(1).max(280),
  mood: z.string().trim().min(1).max(40),
  goodbye: z.boolean().optional().default(false),
  memory: z.string().trim().min(1).max(220).nullable().optional(),
});
