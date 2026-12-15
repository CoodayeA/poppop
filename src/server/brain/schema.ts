import { z } from 'zod';
import {
  BODY_TYPES,
  CREATION_ACTIONS,
  CREATION_KINDS,
  MAX_CREATION_OFFSET,
  EAR_TYPES,
  HORN_TYPES,
  LEG_TYPES,
  MAX_PLAN_ACTS,
  MAX_SKETCH_POINTS,
  MAX_SKETCH_STROKES,
  PAINTING_MOTIFS,
  PAINTING_STYLES,
  PATTERN_TYPES,
  PLACE_IDS,
  PROJECT_KIND_IDS,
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
  idea: z.string().trim().min(1).max(1400).optional(),
  creation_id: z.coerce.number().int().positive().optional(),
  place: placeSchema.optional(),
  offset_x: z.number().min(-MAX_CREATION_OFFSET).max(MAX_CREATION_OFFSET).optional(),
  offset_z: z.number().min(-MAX_CREATION_OFFSET).max(MAX_CREATION_OFFSET).optional(),
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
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
