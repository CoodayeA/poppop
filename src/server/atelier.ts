import { z } from 'zod';
import {
  CREATION_ANIMATIONS,
  MAX_MESH_CREATION_BYTES,
  MAX_OBJECT_SHAPES,
  MAX_WEB_CREATION_BYTES,
  OBJECT_SHAPES,
  type CreationKind,
  type PlaceId,
} from '../shared/catalog';
import { PLACES } from '../shared/catalog';
import type { AtelierBuildInput, BrainPrompts } from './brain/types';
import type { ObjectCreationSpec } from '../shared/types';
import {
  creationColliderSchema,
  creationPartsSchema,
  creationTraitsSchema,
} from './creation-runtime';
import type { CreationCollider, CreationParts, CreationTrait } from '../shared/interactive';

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const vec3 = (min: number, max: number, minY = min, maxY = max) =>
  z.tuple([z.number().min(min).max(max), z.number().min(minY).max(maxY), z.number().min(min).max(max)]);

export const objectShapeSchema = z.object({
  type: z.enum(OBJECT_SHAPES),
  part: z.preprocess(
    (value) =>
      typeof value === 'string'
        ? value.trim().replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 32) || undefined
        : value,
    z.string().min(1).max(32).optional(),
  ),
  position: vec3(-24, 24, -20, 36),
  rotation: z.tuple([z.number().min(-6.5).max(6.5), z.number().min(-6.5).max(6.5), z.number().min(-6.5).max(6.5)]).optional(),
  scale: z.tuple([z.number().min(0.05).max(20), z.number().min(0.05).max(20), z.number().min(0.05).max(20)]),
  color: hexColor,
  emissive: hexColor.optional(),
  emissiveIntensity: z.number().min(0).max(5).optional(),
  opacity: z.number().min(0.1).max(1).optional(),
  animation: z.enum(CREATION_ANIMATIONS).optional(),
  speed: z.number().min(0.05).max(4).optional(),
});

const creationLightSchema = z.object({
  color: hexColor,
  intensity: z.number().min(0.1).max(15),
  distance: z.number().min(1).max(40).optional(),
  position: vec3(-24, 24, -20, 36),
});

export const objectCreationSpecSchema = z.object({
  shapes: z.array(objectShapeSchema).min(1).max(MAX_OBJECT_SHAPES),
  light: creationLightSchema.optional(),
  lights: z.array(creationLightSchema).max(4).optional(),
});

/** Full LLM object reply: appearance spec + optional behaviour contract. */
export const atelierObjectOutputSchema = objectCreationSpecSchema.extend({
  traits: creationTraitsSchema.optional(),
  parts: creationPartsSchema.optional(),
  collider: creationColliderSchema.optional(),
});


const SHARED_STYLE = `The clearing is a small, warm, low-poly field-notebook world: cream paper (#f8f2e6), dark ink (#26231c), moss green (#273a2c), soft gold (#c98a3c), a little rust (#b4613e). Work in that palette. Be playful and a little strange, but make it feel hand-made and finished.`;

function existingBlock(input: AtelierBuildInput): string {
  if (!input.existing) return '';
  const behaviour = input.existing.traits?.length
    ? `\nCurrent behaviour traits (preserve or adapt them unless the revision asks to change how it behaves):\n${JSON.stringify({ traits: input.existing.traits, parts: input.existing.parts ?? {}, collider: input.existing.collider ?? null })}\n`
    : '';
  return `\n\nThis is version ${input.existing.version} of the current creation, which you are revising:\n<current_creation>\n${input.existing.data.slice(0, 28_000)}\n</current_creation>${behaviour}`;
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

  const system = `You are the Atelier hand of ${input.creatureName}, a ${input.species} living in a boundless, expandable 3D clearing. ${input.creatureName} can imagine and build anything: full-scale houses, cottages, towers, bridges, underground rooms, kinetic sculptures, observatories, starships, celestial instruments, or strange contraptions. You build it out of primitive 3D shapes.

${SHARED_STYLE}

Return ONLY one valid JSON object (no markdown fences, no comments, no text outside the JSON) in this shape:
{
  "shapes": [
    {
      "type": "box" | "sphere" | "cone" | "cylinder" | "torus" | "icosa" | "octa" | "dodeca" | "ring" | "capsule" | "plane" | "wedge",
      "position": [x, y, z],
      "rotation": [rx, ry, rz],
      "scale": [sx, sy, sz],
      "color": "#rrggbb",
      "emissive": "#rrggbb",
      "emissiveIntensity": 1,
      "opacity": 1,
      "animation": "none" | "spin" | "bob" | "pulse" | "orbit" | "sway" | "float",
      "speed": 1,
      "part": "optional_part_name"
    }
  ],
  "lights": [{ "color": "#rrggbb", "intensity": 2.4, "distance": 14, "position": [x, y, z] }],
  "traits": [
    { "type": "launcher", "projectile": { "shape": "acorn", "color": "#8f6544", "size": 0.22 }, "minSpeed": 4.5, "maxSpeed": 15, "cooldownMs": 420, "spread": 4, "gravityScale": 0.85, "ammo": null, "parts": { "pouch": "pouch", "band": "bandL", "muzzle": "pouch" } },
    { "type": "target", "reaction": "topple", "score": 10, "resetMs": 1500 },
    { "type": "instrument", "timbre": "chime" },
    { "type": "toggle", "initialOn": true, "lightColor": "#ffd584" },
    { "type": "rule", "on": "hit", "effects": [{ "type": "burst", "color": "#f1c46b", "count": 10 }, { "type": "sound", "timbre": "chime" }] }
  ],
  "parts": { "pouch": { "shape": "pouch" } },
  "collider": { "type": "sphere", "radius": 0.6 }
}

Rules:
- 1 to ${MAX_OBJECT_SHAPES} shapes. All shapes are positioned relative to the creation's anchor, in the local frame: x and z are horizontal, y is up, ground at the anchor is y = 0. Anchor: ${input.placeName}.
- position components are between -24 and 24 horizontally, and y between -20 (underground rooms/basements) and 36 (towers, spires, sky-ships); scale components are between 0.05 and 20; rotations are in radians (optional).
- Shapes are CENTER-origin (their position is their middle, not their base): a box at position y=1.6 with scale y=3.2 spans y=0 to 3.2. Author pieces from the ground up — walls sit on y=0, roofs above them — unless the piece is meant to float, fly, or hang.
- Keep the whole piece's span under ~40 units: a garden trinket is usually 1-3 units tall, a cottage 6-12. Oversized pieces get scaled down when hung.
- Shapes are unit primitives scaled by "scale": box/wedge/plane are 1×1×1, sphere/icosa/octa/dodeca/torus/ring have radius 0.5, cone/cylinder are 1 unit tall with radius 0.5, capsule is 1 unit tall with radius 0.28. "wedge" is a pitched triangular prism roof/gable.
- Compose architectural structures cleanly (walls, doorways, windowpanes with warm emissive glow, beams, wedge roofs, chimneys, porches, staircases) or intricate sculptures/ships. Use your palette (${input.palette.join(', ')}) and the accent ${input.accent} as inspiration, plus natural timber/stone/starlight tones.
- Up to 4 warm or atmospheric "lights" (optional) to illuminate interiors, lanterns, or celestial engines.
- "animation" ("spin", "bob", "pulse", "orbit", "sway", "float") and "speed" are optional; use them to bring sails, planets, lanterns, waterwheels, or floating stones to life.
- Playability: if the idea implies something playable, add matching "traits" (at most 5; at most one each of launcher/target/instrument/toggle, remaining slots rule traits). A launcher fires projectiles and should name its "pouch", "band" and "muzzle" shapes via "part" plus "parts" references. A target records hits and scores. An instrument makes music. A toggle switches on/off. A "rule" composes trigger→effect behaviour (on: hit|fire|use|toggle|reset; effects: score, sound, burst, emit, light, message). Every shape may carry a unique "part" name, and "collider" is a small sphere/box/cylinder for physical hits. Slingshots, catapults, bows, cannons, targets, bells, lamps and simple trigger toys should definitely be playable. If the idea is purely decorative, omit traits or use [].
- For a slingshot, build a Y-shaped fork with two elastic bands and a small pouch between them, name the shapes "fork", "bandL", "bandR", "pouch", and add a launcher trait whose parts.pouch/band/muzzle reference those names.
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
export interface ValidatedCreation {
  ok: true;
  data: string;
  spec?: ObjectCreationSpec;
  traits?: CreationTrait[];
  parts?: CreationParts;
  collider?: CreationCollider;
}

export interface ValidatedObjectCreation extends ValidatedCreation {
  spec: ObjectCreationSpec;
}

export function validateObjectCreation(raw: string): ValidatedObjectCreation | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripFences(raw));
  } catch (error) {
    return { ok: false, error: `Creation was not valid JSON: ${error instanceof Error ? error.message : String(error)}` };
  }
  const result = atelierObjectOutputSchema.safeParse(parsed);
  if (!result.success) {
    return { ok: false, error: `Creation did not match the object schema: ${result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}` };
  }
  const { traits, parts, collider, ...rest } = result.data;
  const spec = rest as ObjectCreationSpec;
  return {
    ok: true,
    data: JSON.stringify(spec),
    spec,
    ...(traits ? { traits: traits as CreationTrait[] } : {}),
    ...(parts ? { parts: parts as CreationParts } : {}),
    ...(collider ? { collider: collider as CreationCollider } : {}),
  };
}

const HEARTBEAT_SNIPPET =
  '<script>(function(){try{window.parent.postMessage({poppopCreation:"alive"},"*");' +
  'var report=function(m){try{window.parent.postMessage({poppopCreation:"error",message:String(m).slice(0,200)},"*");}catch(_){}};' +
  'window.addEventListener("error",function(e){report(e.message||"script error");});' +
  'window.addEventListener("unhandledrejection",function(e){report(e.reason&&e.reason.message?e.reason.message:"unhandled rejection");});' +
  '}catch(_){}})();</script>';

/**
 * Injects a tiny health heartbeat into a served web creation so the parent page can tell
 * "script ran" from "blank/broken" and report failures back to the creature. Idempotent.
 */
export function injectCreationHeartbeat(html: string): string {
  if (html.includes('poppopCreation')) return html;
  const bodyIdx = html.toLowerCase().lastIndexOf('</body>');
  if (bodyIdx >= 0) return html.slice(0, bodyIdx) + HEARTBEAT_SNIPPET + html.slice(bodyIdx);
  const htmlIdx = html.toLowerCase().lastIndexOf('</html>');
  if (htmlIdx >= 0) return html.slice(0, htmlIdx) + HEARTBEAT_SNIPPET + html.slice(htmlIdx);
  return html + HEARTBEAT_SNIPPET;
}

/** Validate a base64 GLB mesh. Returns compact base64 (whitespace stripped). */
export function validateMeshCreation(
  raw: string,
): { ok: true; data: string } | { ok: false; error: string } {
  const clean = raw.replace(/\s/g, '');
  let bytes: Buffer;
  try {
    bytes = Buffer.from(clean, 'base64');
  } catch {
    return { ok: false, error: 'Generated mesh was not valid base64.' };
  }
  if (bytes.length < 20 || bytes.subarray(0, 4).toString('utf8') !== 'glTF') {
    return { ok: false, error: 'Generated mesh was not a GLB model.' };
  }
  if (bytes.length > MAX_MESH_CREATION_BYTES) {
    return { ok: false, error: 'Generated mesh was too large.' };
  }
  return { ok: true, data: clean };
}

export function validateCreation(kind: CreationKind, raw: string): ValidatedCreation | { ok: false; error: string } {
  if (kind === 'web') return validateWebCreation(raw);
  if (kind === 'mesh') return validateMeshCreation(raw);
  return validateObjectCreation(raw);
}

export function placeDisplayName(place: PlaceId): string {
  return PLACES[place]?.name ?? place;
}
