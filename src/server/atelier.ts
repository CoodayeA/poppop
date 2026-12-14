import { z } from 'zod';
import {
  CREATION_ANIMATIONS,
  MAX_OBJECT_SHAPES,
  MAX_WEB_CREATION_BYTES,
  OBJECT_SHAPES,
  type CreationKind,
  type PlaceId,
} from '../shared/catalog';
import { PLACES } from '../shared/catalog';
import type { AtelierBuildInput, BrainPrompts } from './brain/types';
import type { ObjectCreationSpec } from '../shared/types';

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const vec3 = (min: number, max: number, minY = min, maxY = max) =>
  z.tuple([z.number().min(min).max(max), z.number().min(minY).max(maxY), z.number().min(min).max(max)]);

export const objectShapeSchema = z.object({
  type: z.enum(OBJECT_SHAPES),
  position: vec3(-8, 8, 0, 12),
  rotation: z.tuple([z.number().min(-6.5).max(6.5), z.number().min(-6.5).max(6.5), z.number().min(-6.5).max(6.5)]).optional(),
  scale: z.tuple([z.number().min(0.05).max(8), z.number().min(0.05).max(8), z.number().min(0.05).max(8)]),
  color: hexColor,
  emissive: hexColor.optional(),
  emissiveIntensity: z.number().min(0).max(5).optional(),
  opacity: z.number().min(0.1).max(1).optional(),
  animation: z.enum(CREATION_ANIMATIONS).optional(),
  speed: z.number().min(0.05).max(4).optional(),
});

export const objectCreationSpecSchema = z.object({
  shapes: z.array(objectShapeSchema).min(1).max(MAX_OBJECT_SHAPES),
  light: z
    .object({
      color: hexColor,
      intensity: z.number().min(0.1).max(15),
      distance: z.number().min(1).max(30).optional(),
      position: vec3(-8, 8, 0, 12),
    })
    .optional(),
});


const SHARED_STYLE = `The clearing is a small, warm, low-poly field-notebook world: cream paper (#f8f2e6), dark ink (#26231c), moss green (#273a2c), soft gold (#c98a3c), a little rust (#b4613e). Work in that palette. Be playful and a little strange, but make it feel hand-made and finished.`;

function existingBlock(input: AtelierBuildInput): string {
  if (!input.existing) return '';
  return `\n\nThis is version ${input.existing.version} of the current creation, which you are revising:\n<current_creation>\n${input.existing.data.slice(0, 28_000)}\n</current_creation>`;
}

export function buildCreationPrompts(input: AtelierBuildInput): BrainPrompts {
  if (input.kind === 'web') {
    const system = `You are the Atelier hand of ${input.creatureName}, a ${input.species} living in a small clearing. ${input.creatureName} has asked for a new interactive "window" to be hung in its world — a self-contained web page that visitors can open by clicking a glowing frame.

${SHARED_STYLE}

Write ONE complete HTML document. It must:
- start with <!doctype html> and end with </html>;
- use inline CSS and JavaScript only — no external stylesheets, scripts, fonts, images, or network requests of any kind;
- use no localStorage, cookies, parent-window access, or top navigation;
- work well at roughly 960×620 and be pleasant on smaller screens;
- be self-contained, offline, and dependent on nothing except the browser;
- actually do something: an interactive toy, instrument, miniature simulation, little game, garden, tool, toy theatre, or curious scene. Give it clear controls, immediate feedback, and something worth discovering after a minute of play;
- contain no offensive, harmful, or unsafe content.

Return ONLY the HTML document. No markdown fences, no commentary, no explanation.`;
    const user = `Title: ${input.title}
Idea: ${input.idea}
It will live near ${input.placeName}. The frame around it will glow ${input.accent}.${existingBlock(input)}

Write the complete HTML document now.`;
    return { system, user };
  }

  const system = `You are the Atelier hand of ${input.creatureName}, a ${input.species} living in a small clearing. ${input.creatureName} has asked for a 3D sculpture, machine, plant, creature, or small structure to be placed in the clearing. You build it out of primitive shapes.

${SHARED_STYLE}

Return ONLY one valid JSON object (no markdown fences, no comments, no text outside the JSON) in this shape:
{
  "shapes": [
    {
      "type": "box" | "sphere" | "cone" | "cylinder" | "torus" | "icosa",
      "position": [x, y, z],
      "rotation": [rx, ry, rz],
      "scale": [sx, sy, sz],
      "color": "#rrggbb",
      "emissive": "#rrggbb",
      "emissiveIntensity": 1,
      "opacity": 1,
      "animation": "none" | "spin" | "bob" | "pulse",
      "speed": 1
    }
  ],
  "light": { "color": "#rrggbb", "intensity": 2, "distance": 8, "position": [x, y, z] }
}

Rules:
- 1 to ${MAX_OBJECT_SHAPES} shapes. All shapes are positioned relative to the creation's anchor, in the local frame: x and z are horizontal, y is up, the ground is y = 0. The anchor is near ${input.placeName}.
- position components are between -8 and 8 (y between 0 and 12); scale components are between 0.05 and 8; rotations are in radians (optional).
- Shapes are unit primitives scaled by "scale": box is 1×1×1, sphere/torus/icosa have radius 0.5, cone/cylinder are 1 unit tall with radius 0.5.
- Use a handful of shapes to make something recognisable and charming, not a featureless cloud. Use your palette (${input.palette.join(', ')}) and the accent ${input.accent} as inspiration.
- At most one "light" (optional). It should complement the setting rather than blind it.
- "animation" and "speed" are optional; use "spin", "bob", or "pulse" sparingly to bring it to life.
- No text fields, no URLs, no external assets, no instructions to visitors.`;
  const user = `Title: ${input.title}
Idea: ${input.idea}
Anchor: near ${input.placeName}. Accent: ${input.accent}.${existingBlock(input)}

Return the JSON object now.`;
  return { system, user };
}

function stripFences(text: string): string {
  return text
    .trim()
    .replace(/^```(?:html|json)?\s*/i, '')
    .replace(/\s*```$/m, '')
    .trim();
}

/** Validate and lightly normalise generated HTML. Returns the document only. */
export function validateWebCreation(
  raw: string,
): { ok: true; data: string } | { ok: false; error: string } {
  let text = stripFences(raw);
  const match = /<html[\s\S]*<\/html>/i.exec(text);
  if (match) {
    const start = text.toLowerCase().lastIndexOf('<!doctype', match.index);
    text = start >= 0 ? text.slice(start, match.index + match[0].length) : match[0];
  } else {
    const doc = /<!doctype\s+html[\s\S]*<\/html>/i.exec(text);
    if (doc) text = doc[0];
  }
  text = text.trim();
  if (!/^<!doctype\s+html/i.test(text) && !/^<html/i.test(text)) {
    return { ok: false, error: 'Creation was not an HTML document.' };
  }
  if (!/<\/html>\s*$/i.test(text)) {
    return { ok: false, error: 'Creation HTML was incomplete (missing </html>).' };
  }
  if (Buffer.byteLength(text, 'utf8') > MAX_WEB_CREATION_BYTES) {
    return { ok: false, error: 'Creation HTML was too large.' };
  }
  return { ok: true, data: text };
}

/** Validate generated object-spec JSON. Returns compact, schema-validated JSON. */
export function validateObjectCreation(
  raw: string,
): { ok: true; data: string; spec: ObjectCreationSpec } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripFences(raw));
  } catch (error) {
    return { ok: false, error: `Creation was not valid JSON: ${error instanceof Error ? error.message : String(error)}` };
  }
  const result = objectCreationSpecSchema.safeParse(parsed);
  if (!result.success) {
    return { ok: false, error: `Creation did not match the object schema: ${result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}` };
  }
  const spec = result.data as ObjectCreationSpec;
  return { ok: true, data: JSON.stringify(spec), spec };
}

export function validateCreation(kind: CreationKind, raw: string) {
  return kind === 'web' ? validateWebCreation(raw) : validateObjectCreation(raw);
}

export function placeDisplayName(place: PlaceId): string {
  return PLACES[place]?.name ?? place;
}
