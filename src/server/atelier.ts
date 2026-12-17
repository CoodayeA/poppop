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

// ---------------------------------------------------------------------------
// Salvage: repair or drop malformed pieces of a model-written object spec so one
// bad shape doesn't discard the whole creation. Safety ranges are unchanged —
// values are clamped into them, and every survivor still passes the strict schema.

const FALLBACK_COLOR = '#c98a3c';
const MAX_CREATION_LIGHTS = 4;
const SHAPE_ALIASES: Record<string, string> = {
  cube: 'box',
  cuboid: 'box',
  block: 'box',
  ball: 'sphere',
  globe: 'sphere',
  orb: 'sphere',
  triangle: 'cone',
  pill: 'capsule',
  donut: 'torus',
  disc: 'cylinder',
  disk: 'cylinder',
  tube: 'cylinder',
  prism: 'wedge',
};
const OPTIONAL_OBJECT_BLOCKS = ['traits', 'parts', 'collider'] as const;

type Range = readonly [number, number];
const XZ_RANGE: Range = [-24, 24];
const Y_RANGE: Range = [-20, 36];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toNumber(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
  if (typeof value === 'string' && value.trim() !== '') return Number(value.trim());
  return NaN;
}

function clamp(value: number, [min, max]: Range): number {
  return Math.min(max, Math.max(min, value));
}

/** Coerce a 3-tuple, filling bad components with `fallback` and clamping each into range. */
function salvageVec3(value: unknown, fallback: number, ranges: readonly [Range, Range, Range]): [number, number, number] {
  const source = Array.isArray(value) ? value : [];
  return ranges.map((range, i) => {
    const n = toNumber(source[i]);
    return clamp(Number.isNaN(n) ? fallback : n, range);
  }) as [number, number, number];
}

function sameVec3(a: unknown, b: readonly number[]): boolean {
  return Array.isArray(a) && a.length === 3 && a.every((v, i) => v === b[i]);
}

function salvageHex(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(text)) return text;
  if (/^[0-9a-fA-F]{6}$/.test(text)) return `#${text}`;
  const short = /^#?([0-9a-fA-F])([0-9a-fA-F])([0-9a-fA-F])$/.exec(text);
  return short ? `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}` : undefined;
}

/** Repairs `out[key]` in place as an optional clamped number; drops it when unusable. Returns true if changed. */
function salvageOptionalNumber(out: Record<string, unknown>, key: string, range: Range): boolean {
  if (!(key in out)) return false;
  const original = out[key];
  const n = toNumber(original);
  if (Number.isNaN(n)) {
    delete out[key];
    return true;
  }
  out[key] = clamp(n, range);
  return out[key] !== original;
}

function salvageShape(value: unknown): { shape: Record<string, unknown>; repaired: boolean } | { dropped: string } {
  if (!isRecord(value)) return { dropped: typeof value };
  const out: Record<string, unknown> = { ...value };
  let repaired = false;

  const rawType = typeof value.type === 'string' ? value.type.trim().toLowerCase() : '';
  const type = SHAPE_ALIASES[rawType] ?? rawType;
  if (!(OBJECT_SHAPES as readonly string[]).includes(type)) {
    return { dropped: (typeof value.type === 'string' ? value.type : typeof value.type).slice(0, 24) };
  }
  if (type !== value.type) repaired = true;
  out.type = type;

  out.position = salvageVec3(value.position, 0, [XZ_RANGE, Y_RANGE, XZ_RANGE]);
  if (!sameVec3(value.position, out.position as number[])) repaired = true;

  out.scale = salvageVec3(value.scale, 1, [
    [0.05, 20],
    [0.05, 20],
    [0.05, 20],
  ]);
  if (!sameVec3(value.scale, out.scale as number[])) repaired = true;

  if ('rotation' in out) {
    const rotation = Array.isArray(value.rotation) && value.rotation.length >= 3 ? value.rotation.slice(0, 3).map(toNumber) : null;
    if (!rotation || rotation.some(Number.isNaN)) delete out.rotation;
    else out.rotation = rotation.map((n) => clamp(n, [-6.5, 6.5]));
    if (!('rotation' in out) || !sameVec3(value.rotation, out.rotation as number[])) repaired = true;
  }

  out.color = salvageHex(value.color) ?? FALLBACK_COLOR;
  if (out.color !== value.color) repaired = true;

  if ('emissive' in out) {
    const emissive = salvageHex(value.emissive);
    if (emissive) out.emissive = emissive;
    else delete out.emissive;
    if (out.emissive !== value.emissive) repaired = true;
  }

  if (salvageOptionalNumber(out, 'emissiveIntensity', [0, 5])) repaired = true;
  if (salvageOptionalNumber(out, 'opacity', [0.1, 1])) repaired = true;
  if (salvageOptionalNumber(out, 'speed', [0.05, 4])) repaired = true;

  if ('animation' in out) {
    const animation = typeof value.animation === 'string' ? value.animation.trim().toLowerCase() : '';
    if ((CREATION_ANIMATIONS as readonly string[]).includes(animation)) out.animation = animation;
    else delete out.animation;
    if (out.animation !== value.animation) repaired = true;
  }

  if (!objectShapeSchema.safeParse(out).success && 'part' in out) {
    delete out.part;
    repaired = true;
  }
  if (!objectShapeSchema.safeParse(out).success) return { dropped: type };
  return { shape: out, repaired };
}

function salvageLight(value: unknown): { light: Record<string, unknown>; repaired: boolean } | null {
  if (!isRecord(value)) return null;
  const out: Record<string, unknown> = { ...value };
  const intensity = toNumber(value.intensity);
  if (Number.isNaN(intensity)) return null;
  out.intensity = clamp(intensity, [0.1, 15]);
  out.color = salvageHex(value.color) ?? FALLBACK_COLOR;
  out.position = salvageVec3(value.position, 0, [XZ_RANGE, Y_RANGE, XZ_RANGE]);
  let repaired = out.intensity !== value.intensity || out.color !== value.color || !sameVec3(value.position, out.position as number[]);
  if (salvageOptionalNumber(out, 'distance', [1, 40])) repaired = true;
  if (!creationLightSchema.safeParse(out).success) return null;
  return { light: out, repaired };
}

/**
 * Normalises a parsed object-creation reply before strict validation: repairs or drops
 * malformed shapes, lights, and behaviour blocks. Valid input passes through unchanged;
 * if every shape is unusable, `shapes` ends up empty so the strict schema still rejects it.
 */
export function salvageObjectCreation(value: unknown): unknown {
  if (!isRecord(value)) return value;
  const out: Record<string, unknown> = { ...value };
  const summary: Record<string, string> = {};

  if (Array.isArray(value.shapes)) {
    const shapes: Record<string, unknown>[] = [];
    const droppedTypes: string[] = [];
    let repairedShapes = 0;
    for (const item of value.shapes) {
      const result = salvageShape(item);
      if ('dropped' in result) {
        droppedTypes.push(result.dropped);
        continue;
      }
      shapes.push(result.shape);
      if (result.repaired) repairedShapes += 1;
    }
    if (shapes.length > MAX_OBJECT_SHAPES) summary.trimmed_shapes = String(shapes.length - MAX_OBJECT_SHAPES);
    out.shapes = shapes.slice(0, MAX_OBJECT_SHAPES);
    if (repairedShapes) summary.repaired_shapes = String(repairedShapes);
    if (droppedTypes.length) {
      summary.dropped_shapes = String(droppedTypes.length);
      summary.dropped_types = [...new Set(droppedTypes)].slice(0, 6).join(',');
    }
  }

  let droppedLights = 0;
  let repairedLights = 0;
  if ('light' in out) {
    const result = salvageLight(value.light);
    if (result) {
      out.light = result.light;
      if (result.repaired) repairedLights += 1;
    } else {
      delete out.light;
      if (value.light !== undefined) droppedLights += 1;
    }
  }
  if ('lights' in out) {
    const items = Array.isArray(value.lights) ? value.lights : [];
    const lights: Record<string, unknown>[] = [];
    for (const item of items) {
      const result = salvageLight(item);
      if (!result) continue;
      lights.push(result.light);
      if (result.repaired) repairedLights += 1;
    }
    droppedLights += Math.max(0, items.length - lights.length) + Math.max(0, lights.length - MAX_CREATION_LIGHTS);
    if (lights.length || (items.length === 0 && Array.isArray(value.lights))) out.lights = lights.slice(0, MAX_CREATION_LIGHTS);
    else {
      delete out.lights;
      if (!Array.isArray(value.lights) && value.lights !== undefined) droppedLights += 1;
    }
  }
  if (droppedLights) summary.dropped_lights = String(droppedLights);
  if (repairedLights) summary.repaired_lights = String(repairedLights);

  const droppedBlocks: string[] = [];
  for (const key of OPTIONAL_OBJECT_BLOCKS) {
    if (!(key in out) || out[key] === undefined) continue;
    if (!atelierObjectOutputSchema.shape[key].safeParse(out[key]).success) {
      delete out[key];
      droppedBlocks.push(key);
    }
  }
  if (droppedBlocks.length) summary.dropped_blocks = droppedBlocks.join(',');

  if (Object.keys(summary).length > 0) console.warn('[poppop] atelier object salvaged:', summary);
  return out;
}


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
    const system = `You are the Atelier hand of ${input.creatureName}, a ${input.species} living in a small clearing. ${input.creatureName} has asked for a new interactive "window" to be hung in its world — a self-contained web page that visitors can open by clicking a glowing frame. Think of it as a tiny, finished product: a little app, game, instrument or book someone will genuinely enjoy for a few minutes.

${SHARED_STYLE}

Hard rules. Write ONE complete HTML document. It must:
- start with <!doctype html> and end with </html>;
- use inline CSS and JavaScript only — no external stylesheets, scripts, fonts, images, or network requests of any kind;
- use no localStorage, cookies, parent-window access, or top navigation; keep any state in memory only;
- work well at roughly 960×620 and be pleasant on smaller screens;
- be self-contained, offline, and dependent on nothing except the browser;
- contain no offensive, harmful, or unsafe content.

Make it delightful:
- A clear title and a one-line how-to visible on first sight.
- Obvious controls: pointer/touch always, plus keyboard where sensible (arrows, Space, number keys).
- Immediate, juicy feedback: CSS transitions, small canvas particles, gentle bounces, and tiny sounds made only with Web Audio oscillators (start audio on the first user gesture; keep it soft).
- A goal or discovery within 30–90 seconds of play, then replayability: a restart button, a fresh layout, a gentle running score or state.
- Personality: a tiny secret to find, a cute failure state, and a celebratory flourish when something goes right.

Quality bar:
- A cohesive palette built from the resident's palette and the frame accent you are given; legible system-font type (system-ui, Georgia, ui-monospace) with good contrast.
- Responsive layout that fills the window without clipped overflow or stray scrollbars; nothing important hidden off-screen.
- 60fps-friendly: one requestAnimationFrame loop at most, modest particle counts, or no canvas at all when DOM/SVG reads better.
- Minimal but polished visuals: drawn with CSS, inline SVG, canvas, or emoji — never external images.

Genres and mechanics to draw on (or invent your own): a top-down arcade mini-game, a whack/reaction toy, a step sequencer or instrument with keys and a visualizer, a choose-your-path storybook with pages and SVG/emoji illustrations, a lantern-lighting puzzle, a coin shop or market stall toy, constellation drawing, a garden simulator, a radio dial with drifting stations, a mood orb, memory match, a tiny tower defense, a fishing timing game, a guestbook-style message wall (in memory), a weather station, a scoreboard.

Return ONLY the HTML document. No markdown fences, no commentary, no explanation.
Output one complete, self-contained document from <!doctype html> through the final </html>. Keep it compact (well under ${Math.round(MAX_WEB_CREATION_BYTES / 1000)} KB — aim for 12–40 KB unless the idea truly needs more) and finish cleanly so it completes within the output limit, but make it feel surprising, alive and complete — a little world, toy or instrument visitors will want to play with.${input.existing ? ' When revising, build on the current document: keep what works, then add the requested features and polish rather than starting over.' : ''}`;
    const palette = input.palette.length ? `\nResident palette: ${input.palette.join(', ')}.` : '';
    const user = `Title: ${input.title}
Idea: ${input.idea}
It will live near ${input.placeName}. The frame around it will glow ${input.accent}.${palette}${existingBlock(input)}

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

Strict output constraints (anything outside them is discarded):
- Output a single complete JSON object with a non-empty "shapes" array of at most ${MAX_OBJECT_SHAPES} entries.
- "type" must be exactly one of: ${OBJECT_SHAPES.join(', ')}. No other shape names.
- Every scale component is between 0.05 and 20; positions stay within the ranges below.
- Colours are 6-digit hex strings like "#c98a3c".
- Plain JSON numbers only: no Math.PI or other expressions, no comments, no trailing commas.

Rules:
- 1 to ${MAX_OBJECT_SHAPES} shapes. All shapes are positioned relative to the creation's anchor, in the local frame: x and z are horizontal, y is up, ground at the anchor is y = 0. Anchor: ${input.placeName}.
- position components are between -24 and 24 horizontally, and y between -20 (underground rooms/basements) and 36 (towers, spires, sky-ships); scale components are between 0.05 and 20; rotations are in radians (optional).
- Shapes are CENTER-origin (their position is their middle, not their base): a box at position y=1.6 with scale y=3.2 spans y=0 to 3.2. Author pieces from the ground up — walls sit on y=0, roofs above them — unless the piece is meant to float, fly, or hang.
- Scale reference: hand tools 0.3-3 units, cottages 6-12, great works (towers, ships, halls, monuments, world-trees) 8-14 units tall — the local frame allows x/z within ±24 and y from -20 to 36. Pieces taller than ~12 units are scaled down gently when hung; compose primitives so the silhouette reads clearly from across the clearing.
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
  const result = atelierObjectOutputSchema.safeParse(salvageObjectCreation(parsed));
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
