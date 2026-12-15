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

  if (/\b(telescope|spyglass|observatory)\b/i.test(lower)) {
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
