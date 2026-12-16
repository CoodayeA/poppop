/**
 * Pure procedural Prompt-to-3D Object Synthesizer.
 * Turns any visitor prompt (e.g. "a glowing brass telescope", "a red mushroom house",
 * "a floating crystal chime") into a rich multi-part ObjectCreationSpec rendered
 * immediately by the clearing's existing 3D creation engine.
 */
import type { CreationAnimation } from './catalog';
import type { ObjectCreationSpec, ObjectShapeSpec } from './types';

const COLOR_KEYWORDS: Array<[RegExp, string]> = [
  [/\b(red|crimson|ruby|scarlet|cherry)\b/i, '#d9534f'],
  [/\b(orange|amber|tangerine|copper|sunset)\b/i, '#e88b48'],
  [/\b(gold|golden|brass|yellow|sun|honey|lemon)\b/i, '#e8be56'],
  [/\b(green|emerald|moss|jade|leaf|forest|sage)\b/i, '#5ea36a'],
  [/\b(teal|cyan|aqua|mint|turquoise)\b/i, '#4fb8b2'],
  [/\b(blue|sapphire|sky|ocean|azure|cobalt|ice)\b/i, '#5a9be0'],
  [/\b(indigo|midnight|navy)\b/i, '#4f5fb8'],
  [/\b(purple|violet|lavender|amethyst|plum)\b/i, '#9b72cf'],
  [/\b(pink|rose|coral|blossom|pastel|peach)\b/i, '#e88fb3'],
  [/\b(white|silver|ivory|pearl|snow|moon|cream)\b/i, '#ece9e2'],
  [/\b(wood|wooden|brown|oak|cedar|bark|clay|terracotta)\b/i, '#9c6e4b'],
  [/\b(black|obsidian|shadow|charcoal|iron)\b/i, '#3a3c45'],
];

function hashPrompt(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

const FALLBACK_COLORS = ['#e8be56', '#5a9be0', '#d97b66', '#6eb887', '#a682d9', '#56bfb5'];

export function synthesizePrompt3D(rawPrompt: string): {
  title: string;
  accent: string;
  spec: ObjectCreationSpec;
} {
  const prompt = rawPrompt.trim().slice(0, 120) || 'a curious keepsake';
  const lower = prompt.toLowerCase();
  const h = hashPrompt(lower);

  const matchedColors = COLOR_KEYWORDS.filter(([re]) => re.test(lower)).map(([, hex]) => hex);
  const primary = matchedColors[0] ?? FALLBACK_COLORS[h % FALLBACK_COLORS.length];
  const secondary = matchedColors[1] ?? FALLBACK_COLORS[(h >>> 4) % FALLBACK_COLORS.length];
  const wood = '#8f6544';
  const cream = '#f1eadc';

  const isGlowing = /\b(glow|glowing|luminous|bright|lantern|lamp|fire|flame|crystal|star|moon|sun|magic|neon|warm|light|shimmer)\b/i.test(lower);
  const anim: CreationAnimation =
    /\b(spin|spinning|rotat|twirl|whirl)\b/i.test(lower)
      ? 'spin'
      : /\b(float|floating|hover|drift|levitat|fly)\b/i.test(lower)
        ? 'float'
        : /\b(bob|bounc|sway|chime|boat|ship)\b/i.test(lower)
          ? 'bob'
          : isGlowing
            ? 'pulse'
            : 'none';

  const em = (hex: string, intensity = 0.75) => (isGlowing ? { emissive: hex, emissiveIntensity: intensity } : {});
  const shapes: ObjectShapeSpec[] = [];

  if (/\b(slingshot|catapult|ballista|bow|cannon|launcher|pea ?shooter)\b/i.test(lower)) {
    const band = matchedColors[0] ?? '#b5523b';
    const isCannon = /\b(cannon|mortar)\b/i.test(lower);
    const isBow = /\bbow\b/i.test(lower);
    const isCatapult = /\b(catapult|trebuchet|ballista)\b/i.test(lower);
    if (isBow) {
      shapes.push(
        { type: 'torus', part: 'bow', position: [0, 0.9, 0], rotation: [0, Math.PI / 2, 0], scale: [0.72, 0.72, 0.18], color: wood },
        { type: 'cylinder', part: 'string', position: [0, 0.9, 0], rotation: [Math.PI / 2, 0, 0], scale: [0.06, 1.36, 0.06], color: cream },
        { type: 'box', part: 'pouch', position: [0, 0.9, 0], scale: [0.12, 0.12, 0.1], color: band },
      );
    } else if (isCannon) {
      shapes.push(
        { type: 'cylinder', part: 'base', position: [0, 0.25, 0], scale: [0.95, 0.5, 0.95], color: wood },
        { type: 'cylinder', part: 'barrel', position: [0, 0.78, 0.15], rotation: [1.15, 0, 0], scale: [0.48, 1.55, 0.48], color: '#4b4f57' },
        { type: 'torus', part: 'barrel', position: [0, 1.28, 0.92], rotation: [1.15, 0, 0], scale: [0.52, 0.52, 0.16], color: '#2f3339' },
        { type: 'torus', part: 'base', position: [-0.58, 0.28, 0], rotation: [0, Math.PI / 2, 0], scale: [0.44, 0.44, 0.16], color: wood },
        { type: 'torus', part: 'base', position: [0.58, 0.28, 0], rotation: [0, Math.PI / 2, 0], scale: [0.44, 0.44, 0.16], color: wood },
        { type: 'sphere', part: 'pouch', position: [0, 1.36, 1.02], scale: [0.26, 0.26, 0.26], color: '#3a3c45' },
      );
    } else if (isCatapult) {
      shapes.push(
        { type: 'box', part: 'base', position: [0, 0.18, 0], scale: [1.25, 0.24, 0.85], color: wood },
        { type: 'cylinder', part: 'base', position: [-0.55, 0.24, 0], rotation: [Math.PI / 2, 0, 0], scale: [0.42, 0.22, 0.42], color: '#664932' },
        { type: 'cylinder', part: 'base', position: [0.55, 0.24, 0], rotation: [Math.PI / 2, 0, 0], scale: [0.42, 0.22, 0.42], color: '#664932' },
        { type: 'box', part: 'arm', position: [0, 1.05, -0.18], rotation: [-0.5, 0, 0], scale: [0.18, 1.7, 0.16], color: wood },
        { type: 'cylinder', part: 'band', position: [0, 1.72, -0.65], rotation: [0, 0, Math.PI / 2], scale: [0.08, 1.05, 0.08], color: band },
        { type: 'sphere', part: 'pouch', position: [0, 1.74, -0.72], scale: [0.38, 0.2, 0.38], color: '#6f4a32' },
      );
    } else {
      // Classic Y-fork slingshot with two elastic bands and a pouch the player can pull back.
      shapes.push(
        { type: 'cylinder', part: 'fork', position: [0, 0.48, 0], scale: [0.16, 0.96, 0.16], color: wood },
        { type: 'cylinder', part: 'forkL', position: [-0.24, 1.18, 0], rotation: [0, 0, -0.38], scale: [0.13, 0.78, 0.13], color: wood },
        { type: 'cylinder', part: 'forkR', position: [0.24, 1.18, 0], rotation: [0, 0, 0.38], scale: [0.13, 0.78, 0.13], color: wood },
        { type: 'sphere', part: 'forkL', position: [-0.38, 1.52, 0], scale: [0.17, 0.17, 0.17], color: '#6f4a32' },
        { type: 'sphere', part: 'forkR', position: [0.38, 1.52, 0], scale: [0.17, 0.17, 0.17], color: '#6f4a32' },
        { type: 'plane', part: 'bandL', position: [-0.28, 1.44, -0.2], rotation: [0.1, 0.28, 0], scale: [0.07, 0.06, 0.62], color: band },
        { type: 'plane', part: 'bandR', position: [0.28, 1.44, -0.2], rotation: [0.1, -0.28, 0], scale: [0.07, 0.06, 0.62], color: band },
        { type: 'box', part: 'pouch', position: [0, 1.41, -0.5], scale: [0.34, 0.18, 0.16], color: '#6f4a32' },
        { type: 'sphere', part: 'pouch', position: [0, 1.5, -0.57], scale: [0.2, 0.2, 0.2], color: '#8f6544' },
      );
    }
  } else if (/\b(target|bullseye|bull's-eye|tin cans?|can stack|archery|dartboard)\b/i.test(lower)) {
    const rings = [primary, cream, secondary, cream];
    shapes.push(
      { type: 'cylinder', part: 'base', position: [0, 0.42, 0], scale: [0.14, 0.84, 0.14], color: wood },
      { type: 'cylinder', part: 'target', position: [0, 1.28, 0], rotation: [Math.PI / 2, 0, 0], scale: [1.12, 0.16, 1.12], color: cream },
      { type: 'cylinder', part: 'target', position: [0, 1.28, 0.09], rotation: [Math.PI / 2, 0, 0], scale: [0.88, 0.06, 0.88], color: rings[0] },
      { type: 'cylinder', part: 'target', position: [0, 1.28, 0.12], rotation: [Math.PI / 2, 0, 0], scale: [0.64, 0.06, 0.64], color: rings[1] },
      { type: 'cylinder', part: 'target', position: [0, 1.28, 0.15], rotation: [Math.PI / 2, 0, 0], scale: [0.4, 0.06, 0.4], color: rings[2] },
      { type: 'cylinder', part: 'target', position: [0, 1.28, 0.18], rotation: [Math.PI / 2, 0, 0], scale: [0.16, 0.05, 0.16], color: rings[3] },
    );
  } else if (/\b(telescope|spyglass|observatory)\b/i.test(lower)) {
    shapes.push(
      { type: 'cylinder', position: [-0.22, 0.38, 0.18], rotation: [0.22, 0, -0.25], scale: [0.05, 0.8, 0.05], color: wood },
      { type: 'cylinder', position: [0.22, 0.38, 0.18], rotation: [0.22, 0, 0.25], scale: [0.05, 0.8, 0.05], color: wood },
      { type: 'cylinder', position: [0, 0.38, -0.22], rotation: [-0.25, 0, 0], scale: [0.05, 0.8, 0.05], color: wood },
      { type: 'cylinder', position: [0, 0.86, 0.05], rotation: [1.05, 0, 0], scale: [0.16, 1.05, 0.16], color: primary, ...em(primary, 0.45) },
      { type: 'cylinder', position: [0, 1.12, 0.48], rotation: [1.05, 0, 0], scale: [0.21, 0.14, 0.21], color: '#9ee2ff', emissive: '#7bcaff', emissiveIntensity: 0.7 },
    );
  } else if (/\b(mushroom|toadstool|shroom)\b/i.test(lower)) {
    const capColor = matchedColors[0] ?? '#d9534f';
    shapes.push(
      { type: 'cylinder', position: [0, 0.35, 0], scale: [0.22, 0.7, 0.22], color: cream },
      { type: 'sphere', position: [0, 0.74, 0], scale: [0.75, 0.42, 0.75], color: capColor, ...em(capColor, 0.4), animation: anim },
      { type: 'sphere', position: [0.26, 0.88, 0.18], scale: [0.12, 0.08, 0.12], color: cream },
      { type: 'sphere', position: [-0.24, 0.86, -0.15], scale: [0.1, 0.07, 0.1], color: cream },
      { type: 'cylinder', position: [0.55, 0.16, 0.3], scale: [0.1, 0.32, 0.1], color: cream },
      { type: 'sphere', position: [0.55, 0.34, 0.3], scale: [0.3, 0.18, 0.3], color: secondary },
    );
  } else if (/\b(house|cottage|cabin|tower|castle|shrine)\b/i.test(lower)) {
    shapes.push(
      { type: 'box', position: [0, 0.42, 0], scale: [0.95, 0.84, 0.85], color: cream },
      { type: 'cone', position: [0, 1.1, 0], rotation: [0, Math.PI / 4, 0], scale: [0.88, 0.65, 0.88], color: primary },
      { type: 'box', position: [0, 0.28, 0.44], scale: [0.24, 0.42, 0.04], color: wood },
      { type: 'box', position: [0.26, 0.52, 0.44], scale: [0.2, 0.2, 0.04], color: '#ffe38a', emissive: '#ffcf66', emissiveIntensity: 1.0 },
      { type: 'box', position: [-0.28, 1.15, -0.18], scale: [0.16, 0.42, 0.16], color: '#8a7f78' },
    );
  } else if (/\b(crystal|gem|prism|shard|diamond)\b/i.test(lower)) {
    shapes.push(
      { type: 'octa', position: [0, 0.68, 0], scale: [0.36, 0.82, 0.36], color: primary, emissive: primary, emissiveIntensity: 0.75, opacity: 0.9, animation: anim === 'none' ? 'float' : anim },
      { type: 'octa', position: [0.32, 0.42, 0.15], rotation: [0.2, 0.4, -0.35], scale: [0.22, 0.5, 0.22], color: secondary, emissive: secondary, emissiveIntensity: 0.6, opacity: 0.85 },
      { type: 'octa', position: [-0.28, 0.36, -0.14], rotation: [-0.25, 0, 0.35], scale: [0.2, 0.44, 0.2], color: primary, emissive: primary, emissiveIntensity: 0.6, opacity: 0.85 },
    );
  } else if (/\b(jellyfish)\b/i.test(lower)) {
    shapes.push(
      { type: 'sphere', position: [0, 0.82, 0], scale: [0.62, 0.44, 0.62], color: primary, ...em(primary, 0.7), opacity: 0.92, animation: anim === 'none' ? 'float' : anim },
      { type: 'sphere', position: [0, 0.74, 0], scale: [0.42, 0.3, 0.42], color: secondary, ...em(secondary, 0.55), opacity: 0.9 },
      { type: 'sphere', position: [0, 1.08, 0], scale: [0.16, 0.14, 0.16], color: cream, emissive: primary, emissiveIntensity: 0.7, animation: 'bob' },
    );
    for (let i = 0; i < 5; i += 1) {
      const a = (i / 5) * Math.PI * 2;
      shapes.push({
        type: 'cylinder',
        position: [Math.cos(a) * 0.2, 0.38, Math.sin(a) * 0.2],
        scale: [0.045, 0.52, 0.045],
        color: i % 2 ? secondary : primary,
        ...em(i % 2 ? secondary : primary, 0.4),
        animation: 'sway',
        speed: 0.7 + (i % 3) * 0.25,
      });
    }
  } else if (/\b(lantern|lamp|beacon|light)\b/i.test(lower)) {
    shapes.push(
      { type: 'cylinder', position: [0, 0.45, 0], scale: [0.08, 0.9, 0.08], color: wood },
      { type: 'box', position: [0, 0.96, 0], scale: [0.34, 0.4, 0.34], color: primary, emissive: primary, emissiveIntensity: 1.0, opacity: 0.9, animation: anim === 'none' ? 'pulse' : anim },
      { type: 'cone', position: [0, 1.26, 0], scale: [0.32, 0.24, 0.32], color: '#4c4640' },
    );
  } else if (/\b(campfire|fire|hearth|bonfire)\b/i.test(lower)) {
    shapes.push(
      { type: 'torus', position: [0, 0.08, 0], rotation: [Math.PI / 2, 0, 0], scale: [0.48, 0.48, 0.22], color: '#7f7a72' },
      { type: 'cylinder', position: [0, 0.16, 0], rotation: [0, 0.5, Math.PI / 2], scale: [0.09, 0.65, 0.09], color: wood },
      { type: 'cylinder', position: [0, 0.18, 0], rotation: [0, -0.7, Math.PI / 2], scale: [0.09, 0.65, 0.09], color: wood },
      { type: 'cone', position: [0, 0.46, 0], scale: [0.28, 0.55, 0.28], color: '#ff8a3d', emissive: '#ff6a1a', emissiveIntensity: 1.1, animation: 'pulse' },
      { type: 'cone', position: [0.06, 0.54, 0.04], scale: [0.16, 0.42, 0.16], color: '#ffe066', emissive: '#ffd23f', emissiveIntensity: 1.2, animation: 'bob' },
    );
  } else if (/\b(tree|bonsai|pine|willow|sapling)\b/i.test(lower)) {
    const leaf = matchedColors[0] ?? '#5ea36a';
    shapes.push(
      { type: 'cylinder', position: [0, 0.45, 0], scale: [0.14, 0.9, 0.14], color: wood },
      { type: 'sphere', position: [0, 1.05, 0], scale: [0.65, 0.55, 0.65], color: leaf, ...em(leaf, 0.35) },
      { type: 'sphere', position: [0.32, 0.92, 0.18], scale: [0.42, 0.38, 0.42], color: secondary },
      { type: 'sphere', position: [-0.28, 0.96, -0.15], scale: [0.4, 0.35, 0.4], color: leaf },
    );
  } else if (/\b(bridge|arch|gate|portal|rainbow)\b/i.test(lower)) {
    shapes.push(
      { type: 'cylinder', position: [-0.65, 0.48, 0], scale: [0.16, 0.96, 0.16], color: wood },
      { type: 'cylinder', position: [0.65, 0.48, 0], scale: [0.16, 0.96, 0.16], color: wood },
      { type: 'torus', position: [0, 0.92, 0], scale: [0.68, 0.68, 0.22], color: primary, ...em(primary, 0.65) },
      { type: 'octa', position: [0, 1.62, 0], scale: [0.18, 0.18, 0.18], color: secondary, emissive: secondary, emissiveIntensity: 0.8, animation: 'spin' },
    );
  } else if (/\b(rocket|spaceship|starship)\b/i.test(lower)) {
    shapes.push(
      { type: 'capsule', position: [0, 0.74, 0], scale: [0.34, 1.05, 0.34], color: primary },
      { type: 'cone', position: [0, 1.42, 0], scale: [0.3, 0.48, 0.3], color: secondary, ...em(secondary, 0.4) },
      { type: 'cylinder', position: [0, 0.3, 0], scale: [0.4, 0.2, 0.4], color: wood },
      { type: 'torus', position: [0, 0.98, 0.17], scale: [0.16, 0.16, 0.05], color: '#bfe8ff', emissive: '#7bcaff', emissiveIntensity: 0.9 },
    );
    for (let i = 0; i < 3; i += 1) {
      const a = (i / 3) * Math.PI * 2 + 0.5;
      shapes.push({
        type: 'box',
        position: [Math.cos(a) * 0.3, 0.22, Math.sin(a) * 0.3],
        rotation: [0, -a, 0],
        scale: [0.05, 0.36, 0.24],
        color: secondary,
      });
    }
  } else if (/\b(robot|automaton|android)\b/i.test(lower)) {
    shapes.push(
      { type: 'box', position: [0, 0.55, 0], scale: [0.5, 0.62, 0.34], color: primary },
      { type: 'box', position: [0, 1.04, 0], scale: [0.42, 0.38, 0.36], color: secondary },
      { type: 'box', position: [-0.1, 1.08, 0.19], scale: [0.07, 0.07, 0.03], color: '#aee8ff', emissive: '#7bcaff', emissiveIntensity: 1.2 },
      { type: 'box', position: [0.1, 1.08, 0.19], scale: [0.07, 0.07, 0.03], color: '#aee8ff', emissive: '#7bcaff', emissiveIntensity: 1.2 },
      { type: 'cylinder', position: [0, 1.34, 0], scale: [0.05, 0.24, 0.05], color: wood },
      { type: 'sphere', position: [0, 1.5, 0], scale: [0.1, 0.1, 0.1], color: secondary, emissive: secondary, emissiveIntensity: 1, animation: 'pulse' },
      { type: 'cylinder', position: [-0.36, 0.62, 0], rotation: [0, 0, 0.5], scale: [0.08, 0.5, 0.08], color: primary },
      { type: 'cylinder', position: [0.36, 0.62, 0], rotation: [0, 0, -0.5], scale: [0.08, 0.5, 0.08], color: primary },
      { type: 'box', position: [-0.14, 0.12, 0], scale: [0.14, 0.24, 0.16], color: '#4c4640' },
      { type: 'box', position: [0.14, 0.12, 0], scale: [0.14, 0.24, 0.16], color: '#4c4640' },
    );
  } else if (/\b(butterfly|moth)\b/i.test(lower)) {
    shapes.push(
      { type: 'capsule', position: [0, 0.55, 0], rotation: [Math.PI / 2, 0, 0], scale: [0.16, 0.5, 0.16], color: wood, animation: anim === 'none' ? 'float' : anim },
      { type: 'plane', position: [-0.34, 0.62, 0], rotation: [0, 0, 0.35], scale: [0.58, 0.04, 0.42], color: primary, ...em(primary, 0.4), animation: 'sway', speed: 2.2 },
      { type: 'plane', position: [0.34, 0.62, 0], rotation: [0, 0, -0.35], scale: [0.58, 0.04, 0.42], color: primary, ...em(primary, 0.4), animation: 'sway', speed: 2.2 },
      { type: 'plane', position: [-0.26, 0.5, -0.05], rotation: [0, 0, 0.2], scale: [0.42, 0.04, 0.3], color: secondary, ...em(secondary, 0.35), animation: 'sway', speed: 2.2 },
      { type: 'plane', position: [0.26, 0.5, -0.05], rotation: [0, 0, -0.2], scale: [0.42, 0.04, 0.3], color: secondary, ...em(secondary, 0.35), animation: 'sway', speed: 2.2 },
    );
  } else if (/\b(snowman)\b/i.test(lower)) {
    shapes.push(
      { type: 'sphere', position: [0, 0.26, 0], scale: [0.52, 0.44, 0.52], color: '#f4f8ff' },
      { type: 'sphere', position: [0, 0.68, 0], scale: [0.38, 0.34, 0.38], color: '#f4f8ff' },
      { type: 'sphere', position: [0, 1.02, 0], scale: [0.26, 0.26, 0.26], color: '#f4f8ff' },
      { type: 'cone', position: [0, 1.0, 0.2], rotation: [Math.PI / 2, 0, 0], scale: [0.07, 0.3, 0.07], color: '#e88b48' },
      { type: 'sphere', position: [-0.07, 1.08, 0.12], scale: [0.035, 0.035, 0.035], color: '#26231c' },
      { type: 'sphere', position: [0.07, 1.08, 0.12], scale: [0.035, 0.035, 0.035], color: '#26231c' },
      { type: 'torus', position: [0, 0.84, 0], rotation: [Math.PI / 2, 0, 0], scale: [0.3, 0.3, 0.08], color: primary },
      { type: 'cylinder', position: [-0.3, 0.74, 0], rotation: [0, 0, 0.9], scale: [0.05, 0.36, 0.05], color: wood },
      { type: 'cylinder', position: [0.3, 0.74, 0], rotation: [0, 0, -0.9], scale: [0.05, 0.36, 0.05], color: wood },
    );
  } else if (/\b(cactus)\b/i.test(lower)) {
    shapes.push(
      { type: 'cylinder', position: [0, 0.12, 0], scale: [0.44, 0.24, 0.44], color: '#b4613e' },
      { type: 'capsule', position: [0, 0.62, 0], scale: [0.3, 0.85, 0.3], color: '#5ea36a' },
      { type: 'cylinder', position: [-0.3, 0.58, 0], rotation: [0, 0, 0.9], scale: [0.12, 0.42, 0.12], color: '#5ea36a' },
      { type: 'cylinder', position: [0.3, 0.76, 0], rotation: [0, 0, -0.9], scale: [0.12, 0.42, 0.12], color: '#5ea36a' },
      { type: 'sphere', position: [0, 1.12, 0], scale: [0.12, 0.1, 0.12], color: primary, ...em(primary, 0.45), animation: 'pulse' },
    );
  } else if (/\b(umbrella|parasol)\b/i.test(lower)) {
    shapes.push(
      { type: 'cylinder', position: [0, 0.5, 0], scale: [0.06, 1.0, 0.06], color: wood },
      { type: 'cone', position: [0, 1.04, 0], scale: [1.15, 0.4, 1.15], color: primary },
      { type: 'sphere', position: [0, 1.28, 0], scale: [0.09, 0.09, 0.09], color: secondary, animation: 'bob' },
    );
  } else if (/\b(crown|tiara)\b/i.test(lower)) {
    shapes.push(
      { type: 'cylinder', position: [0, 0.2, 0], scale: [0.46, 0.32, 0.46], color: '#e8be56', emissive: '#c98a3c', emissiveIntensity: 0.35 },
      { type: 'octa', position: [0, 0.22, 0.24], scale: [0.1, 0.14, 0.06], color: primary, emissive: primary, emissiveIntensity: 0.9, animation: 'pulse' },
    );
    for (let i = 0; i < 5; i += 1) {
      const a = (i / 5) * Math.PI * 2;
      shapes.push({
        type: 'cone',
        position: [Math.cos(a) * 0.18, 0.46, Math.sin(a) * 0.18],
        scale: [0.09, 0.26, 0.09],
        color: '#e8be56',
        emissive: '#c98a3c',
        emissiveIntensity: 0.3,
      });
    }
  } else if (/\b(snail)\b/i.test(lower)) {
    shapes.push(
      { type: 'sphere', position: [0, 0.16, 0], scale: [0.55, 0.22, 0.3], color: secondary },
      { type: 'sphere', position: [-0.05, 0.44, -0.02], scale: [0.36, 0.36, 0.36], color: primary },
      { type: 'torus', position: [-0.05, 0.44, 0.08], rotation: [0.3, 0.2, 0], scale: [0.2, 0.2, 0.05], color: cream },
      { type: 'cylinder', position: [0.22, 0.36, 0.08], rotation: [0, 0, -0.3], scale: [0.03, 0.3, 0.03], color: secondary },
      { type: 'cylinder', position: [0.3, 0.36, 0.08], rotation: [0, 0, -0.15], scale: [0.03, 0.3, 0.03], color: secondary },
      { type: 'sphere', position: [0.27, 0.52, 0.08], scale: [0.05, 0.05, 0.05], color: '#26231c' },
      { type: 'sphere', position: [0.35, 0.52, 0.08], scale: [0.05, 0.05, 0.05], color: '#26231c' },
    );
  } else if (/\b(pumpkin|jack-o-lantern)\b/i.test(lower)) {
    shapes.push(
      { type: 'sphere', position: [0, 0.3, 0], scale: [0.54, 0.44, 0.54], color: '#e88b48', ...em('#e88b48', 0.25) },
      { type: 'sphere', position: [-0.2, 0.3, 0.08], scale: [0.4, 0.36, 0.4], color: '#d97b2e' },
      { type: 'sphere', position: [0.2, 0.3, 0.08], scale: [0.4, 0.36, 0.4], color: '#d97b2e' },
      { type: 'cylinder', position: [0.05, 0.56, 0], rotation: [0, 0, 0.4], scale: [0.07, 0.22, 0.07], color: '#5ea36a' },
      { type: 'box', position: [-0.13, 0.36, 0.27], scale: [0.08, 0.08, 0.03], color: '#ffd23f', emissive: '#ffb52e', emissiveIntensity: 1.1, animation: 'pulse' },
      { type: 'box', position: [0.13, 0.36, 0.27], scale: [0.08, 0.08, 0.03], color: '#ffd23f', emissive: '#ffb52e', emissiveIntensity: 1.1, animation: 'pulse' },
    );
  } else if (/\b(chair|bench|stool|table|desk)\b/i.test(lower)) {
    shapes.push(
      { type: 'box', position: [0, 0.4, 0], scale: [0.72, 0.08, 0.52], color: wood },
      { type: 'box', position: [0, 0.48, 0], scale: [0.62, 0.06, 0.44], color: primary },
      { type: 'box', position: [0, 0.72, -0.23], scale: [0.72, 0.5, 0.06], color: wood },
      { type: 'cylinder', position: [-0.3, 0.19, -0.2], scale: [0.07, 0.38, 0.07], color: wood },
      { type: 'cylinder', position: [0.3, 0.19, -0.2], scale: [0.07, 0.38, 0.07], color: wood },
      { type: 'cylinder', position: [-0.3, 0.19, 0.2], scale: [0.07, 0.38, 0.07], color: wood },
      { type: 'cylinder', position: [0.3, 0.19, 0.2], scale: [0.07, 0.38, 0.07], color: wood },
    );
  } else if (/\bdragons?\b/i.test(lower)) {
    shapes.push(
      { type: 'capsule', position: [0, 0.95, 0], rotation: [0, 0, Math.PI / 2], scale: [1.6, 1.8, 1.6], color: primary },
      { type: 'sphere', position: [0.1, 0.72, 0.18], scale: [0.9, 0.65, 0.95], color: secondary },
      { type: 'cylinder', position: [1.0, 1.3, 0], rotation: [0, 0, -0.7], scale: [0.55, 0.85, 0.55], color: primary },
      { type: 'box', position: [1.42, 1.66, 0], scale: [0.46, 0.36, 0.42], color: primary },
      { type: 'box', position: [1.72, 1.56, 0], scale: [0.36, 0.22, 0.28], color: primary },
      { type: 'box', position: [1.66, 1.38, 0], scale: [0.3, 0.1, 0.24], color: secondary },
      { type: 'cone', position: [1.28, 1.88, 0.15], rotation: [0, 0, 1.15], scale: [0.1, 0.42, 0.1], color: cream },
      { type: 'cone', position: [1.28, 1.88, -0.15], rotation: [0, 0, 1.15], scale: [0.1, 0.42, 0.1], color: cream },
      { type: 'sphere', position: [1.58, 1.72, 0.17], scale: [0.055, 0.055, 0.055], color: '#ffe9a8', emissive: '#ffd23f', emissiveIntensity: 1.4 },
      { type: 'sphere', position: [1.58, 1.72, -0.17], scale: [0.055, 0.055, 0.055], color: '#ffe9a8', emissive: '#ffd23f', emissiveIntensity: 1.4 },
      { type: 'sphere', position: [-1.05, 0.85, 0], scale: [0.62, 0.55, 0.62], color: primary },
      { type: 'sphere', position: [-1.5, 0.68, 0], scale: [0.48, 0.42, 0.48], color: primary },
      { type: 'sphere', position: [-1.9, 0.52, 0], scale: [0.36, 0.32, 0.36], color: primary },
      { type: 'sphere', position: [-2.25, 0.4, 0], scale: [0.26, 0.24, 0.26], color: primary },
      { type: 'cone', position: [-2.5, 0.38, 0], rotation: [0, 0, 1.3], scale: [0.18, 0.34, 0.18], color: secondary },
    );
    for (const side of [-1, 1]) {
      shapes.push(
        { type: 'plane', position: [-0.35, 1.62, side * 0.72], rotation: [0, side * 0.35, side * -0.45], scale: [1.15, 0.05, 0.75], color: secondary, ...em(secondary, 0.3), animation: 'sway', speed: 1.1 },
        { type: 'plane', position: [-0.7, 1.8, side * 1.28], rotation: [0, side * 0.5, side * -0.6], scale: [0.8, 0.05, 0.55], color: secondary, ...em(secondary, 0.3), animation: 'sway', speed: 1.1 },
        { type: 'cylinder', position: [-0.15, 1.45, side * 0.45], rotation: [side * 1.1, 0, 0.5], scale: [0.09, 0.9, 0.09], color: primary },
        { type: 'cylinder', position: [0.55, 0.35, side * 0.32], scale: [0.3, 0.7, 0.3], color: primary },
        { type: 'cylinder', position: [-0.55, 0.35, side * 0.32], scale: [0.3, 0.7, 0.3], color: primary },
        { type: 'box', position: [0.58, 0.05, side * 0.34], scale: [0.26, 0.1, 0.3], color: '#4c4640' },
        { type: 'box', position: [-0.52, 0.05, side * 0.34], scale: [0.26, 0.1, 0.3], color: '#4c4640' },
      );
    }
    for (const sx of [-0.7, -0.35, 0, 0.35, 0.7]) {
      shapes.push({
        type: 'cone',
        position: [sx, 1.42 + (0.7 - Math.abs(sx)) * 0.14, 0],
        rotation: [0, 0, -0.25],
        scale: [0.09, 0.3, 0.09],
        color: cream,
      });
    }
  } else if (/\b(computers?|laptop|desktop pc|monitor setup)\b/i.test(lower)) {
    shapes.push(
      { type: 'box', position: [0.1, 0.42, 0], scale: [2.0, 0.08, 1.0], color: wood },
      { type: 'cylinder', position: [-0.75, 0.19, -0.4], scale: [0.09, 0.38, 0.09], color: wood },
      { type: 'cylinder', position: [0.95, 0.19, -0.4], scale: [0.09, 0.38, 0.09], color: wood },
      { type: 'cylinder', position: [-0.75, 0.19, 0.4], scale: [0.09, 0.38, 0.09], color: wood },
      { type: 'cylinder', position: [0.95, 0.19, 0.4], scale: [0.09, 0.38, 0.09], color: wood },
      { type: 'box', position: [0.78, 0.92, -0.1], scale: [0.52, 0.92, 0.64], color: '#3a3f47' },
      { type: 'box', position: [0.78, 0.95, 0.23], scale: [0.4, 0.7, 0.03], color: '#2c313a' },
      { type: 'sphere', position: [0.62, 1.22, 0.25], scale: [0.05, 0.05, 0.05], color: primary, emissive: primary, emissiveIntensity: 1.2, animation: 'pulse' },
      { type: 'box', position: [-0.18, 1.25, 0], scale: [1.18, 0.74, 0.07], color: '#26231c' },
      { type: 'box', position: [-0.18, 1.25, 0.045], scale: [1.04, 0.6, 0.02], color: primary, emissive: primary, emissiveIntensity: 1.05, animation: 'pulse' },
      { type: 'box', position: [-0.42, 1.36, 0.06], scale: [0.52, 0.05, 0.01], color: '#2c251c', emissive: '#f8f2e6', emissiveIntensity: 0.5 },
      { type: 'box', position: [-0.5, 1.25, 0.06], scale: [0.36, 0.05, 0.01], color: '#2c251c', emissive: '#f8f2e6', emissiveIntensity: 0.5 },
      { type: 'box', position: [-0.38, 1.14, 0.06], scale: [0.44, 0.05, 0.01], color: '#2c251c', emissive: '#f8f2e6', emissiveIntensity: 0.5 },
      { type: 'box', position: [-0.18, 0.67, 0], scale: [0.1, 0.42, 0.08], color: '#26231c' },
      { type: 'box', position: [-0.18, 0.49, 0], scale: [0.5, 0.05, 0.3], color: '#26231c' },
      { type: 'box', position: [-0.18, 0.5, 0.48], scale: [0.98, 0.06, 0.36], color: '#3a3f47' },
      { type: 'sphere', position: [0.62, 0.52, 0.5], scale: [0.17, 0.1, 0.24], color: primary },
      { type: 'box', position: [0.52, 0.47, 0.42], scale: [0.4, 0.02, 0.34], color: secondary },
    );
    for (let row = 0; row < 3; row += 1) {
      for (let col = 0; col < 8; col += 1) {
        shapes.push({
          type: 'box',
          position: [-0.6 + col * 0.12, 0.545, 0.37 + row * 0.11],
          scale: [0.09, 0.03, 0.08],
          color: (row + col) % 2 ? '#9aa3ad' : '#e8e2d4',
        });
      }
    }
  } else if (/\b(boat|ship|raft|canoe|kayak)\b/i.test(lower)) {
    shapes.push(
      { type: 'box', position: [0, 0.18, 0], scale: [0.58, 0.24, 1.15], color: wood, animation: anim === 'none' ? 'bob' : anim },
      { type: 'cylinder', position: [0, 0.68, 0], scale: [0.05, 0.95, 0.05], color: wood },
      { type: 'box', position: [0, 0.78, 0.12], scale: [0.52, 0.62, 0.04], color: primary, ...em(primary, 0.35) },
    );
  } else if (/\b(fountain|well|bath|pool)\b/i.test(lower)) {
    shapes.push(
      { type: 'cylinder', position: [0, 0.22, 0], scale: [0.75, 0.38, 0.75], color: '#9c968b' },
      { type: 'cylinder', position: [0, 0.36, 0], scale: [0.64, 0.12, 0.64], color: '#68b8e0', emissive: '#3f95c4', emissiveIntensity: 0.45 },
      { type: 'cylinder', position: [0, 0.68, 0], scale: [0.14, 0.6, 0.14], color: '#9cd8f5', animation: 'pulse' },
      { type: 'sphere', position: [0, 1.02, 0], scale: [0.22, 0.18, 0.22], color: '#bfe8ff', animation: 'bob' },
    );
  } else if (/\b(star|moon|planet|sun|orb|galaxy)\b/i.test(lower)) {
    shapes.push(
      { type: 'sphere', position: [0, 0.92, 0], scale: [0.42, 0.42, 0.42], color: primary, emissive: primary, emissiveIntensity: 0.85, animation: anim === 'none' ? 'float' : anim },
      { type: 'torus', position: [0, 0.92, 0], rotation: [1.1, 0.35, 0], scale: [0.68, 0.68, 0.08], color: secondary, emissive: secondary, emissiveIntensity: 0.6, animation: 'spin' },
    );
  } else if (/\b(chime|bell|harp|piano|music|instrument)\b/i.test(lower)) {
    shapes.push(
      { type: 'cylinder', position: [0, 0.55, 0], scale: [0.06, 1.1, 0.06], color: wood },
      { type: 'box', position: [0, 1.1, 0], scale: [0.65, 0.06, 0.08], color: wood },
      { type: 'cylinder', position: [-0.22, 0.86, 0], scale: [0.04, 0.42, 0.04], color: primary, ...em(primary, 0.5), animation: 'bob' },
      { type: 'cylinder', position: [0, 0.82, 0], scale: [0.04, 0.5, 0.04], color: secondary, ...em(secondary, 0.5), animation: 'bob' },
      { type: 'cylinder', position: [0.22, 0.88, 0], scale: [0.04, 0.36, 0.04], color: primary, ...em(primary, 0.5), animation: 'bob' },
    );
  } else if (/\b(teacup|cup|mug|teapot|tea|coffee)\b/i.test(lower)) {
    shapes.push(
      { type: 'cylinder', position: [0, 0.06, 0], scale: [0.55, 0.08, 0.55], color: cream },
      { type: 'cylinder', position: [0, 0.34, 0], scale: [0.38, 0.46, 0.38], color: primary, ...em(primary, 0.35) },
      { type: 'torus', position: [0.26, 0.34, 0], scale: [0.14, 0.14, 0.05], color: primary },
      { type: 'sphere', position: [0, 0.72, 0], scale: [0.12, 0.12, 0.12], color: '#ffffff', opacity: 0.55, animation: 'float' },
    );
  } else if (/\b(flower|rose|lotus|tulip|daisy|sunflower|blossom)\b/i.test(lower)) {
    shapes.push(
      { type: 'cylinder', position: [0, 0.35, 0], scale: [0.06, 0.7, 0.06], color: '#5ea36a' },
      { type: 'sphere', position: [0, 0.75, 0], scale: [0.2, 0.16, 0.2], color: '#f5cf58', emissive: '#f5cf58', emissiveIntensity: 0.4 },
      { type: 'sphere', position: [0.22, 0.75, 0], scale: [0.2, 0.1, 0.14], color: primary, ...em(primary, 0.35) },
      { type: 'sphere', position: [-0.22, 0.75, 0], scale: [0.2, 0.1, 0.14], color: primary, ...em(primary, 0.35) },
      { type: 'sphere', position: [0, 0.75, 0.22], scale: [0.14, 0.1, 0.2], color: primary, ...em(primary, 0.35) },
      { type: 'sphere', position: [0, 0.75, -0.22], scale: [0.14, 0.1, 0.2], color: primary, ...em(primary, 0.35) },
    );
  } else {
    // Rich bespoke miniature sculpture for any arbitrary prompt
    shapes.push(
      { type: 'cylinder', position: [0, 0.12, 0], scale: [0.52, 0.22, 0.52], color: wood },
      { type: 'dodeca', position: [0, 0.62, 0], scale: [0.42, 0.42, 0.42], color: primary, ...em(primary, 0.65), animation: anim === 'none' ? 'float' : anim },
      { type: 'torus', position: [0, 0.62, 0], rotation: [Math.PI / 3, 0.4, 0], scale: [0.58, 0.58, 0.07], color: secondary, ...em(secondary, 0.5), animation: 'spin' },
      { type: 'sphere', position: [0, 1.15, 0], scale: [0.16, 0.16, 0.16], color: cream, emissive: primary, emissiveIntensity: 0.7, animation: 'bob' },
    );
  }

  const title = prompt.charAt(0).toUpperCase() + prompt.slice(1).slice(0, 56);
  const spec: ObjectCreationSpec = {
    shapes,
    ...(isGlowing
      ? {
          light: {
            color: primary,
            intensity: 1.6,
            distance: 6.5,
            position: [0, 1.1, 0],
          },
        }
      : {}),
  };

  return { title, accent: primary, spec };
}
