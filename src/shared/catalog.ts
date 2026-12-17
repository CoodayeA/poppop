export const PLACE_IDS = [
  'hollow',
  'pond',
  'old_tree',
  'workshop',
  'garden',
  'notice_post',
  'offering_stone',
  'bench',
  'waystone',
] as const;

export type PlaceId = (typeof PLACE_IDS)[number];

export interface PlaceDef {
  id: PlaceId;
  name: string;
  /** Short description shown to the model and used in copy. */
  description: string;
  /** Where the creature stands when it visits this place. */
  nav: { x: number; z: number };
  /** Where the landmark itself lives. */
  feature: { x: number; z: number };
}

export const PLACES: Record<PlaceId, PlaceDef> = {
  hollow: {
    id: 'hollow',
    name: 'The Hollow',
    description: 'a warm mound of earth and grass with a round doorway; home',
    nav: { x: -6.1, z: -5.0 },
    feature: { x: -9.0, z: -7.4 },
  },
  pond: {
    id: 'pond',
    name: 'Still Pond',
    description: 'a quiet pond with lily pads, reeds, and frogsong at night',
    nav: { x: 3.0, z: -4.4 },
    feature: { x: 6.4, z: -6.0 },
  },
  old_tree: {
    id: 'old_tree',
    name: 'The Old Tree',
    description: 'an enormous old tree with broad low branches and shade beneath',
    nav: { x: -6.8, z: 5.0 },
    feature: { x: -8.4, z: 6.6 },
  },
  workshop: {
    id: 'workshop',
    name: 'The Workshop',
    description: 'an open wooden shed with a workbench, paints, easel, and odd tools',
    nav: { x: 6.8, z: 6.6 },
    feature: { x: 8.2, z: 7.8 },
  },
  garden: {
    id: 'garden',
    name: 'The Garden Patch',
    description: 'a patch of soft soil where things can be planted and tended',
    nav: { x: -0.5, z: 7.2 },
    feature: { x: 0.0, z: 9.3 },
  },
  notice_post: {
    id: 'notice_post',
    name: 'The Notice Post',
    description: 'a crooked wooden post where visitors pin their notes',
    nav: { x: -1.4, z: -8.4 },
    feature: { x: -1.8, z: -9.6 },
  },
  offering_stone: {
    id: 'offering_stone',
    name: 'The Offering Stone',
    description: 'a flat stone in the middle of the clearing where visitors leave small gifts',
    nav: { x: 2.1, z: 1.2 },
    feature: { x: 3.0, z: 1.8 },
  },
  bench: {
    id: 'bench',
    name: 'The Tea Bench',
    description: 'a low wooden bench by a warm lantern where a visitor and creature can sit for a few quiet minutes',
    nav: { x: -2.5, z: -1.2 },
    feature: { x: -3.8, z: -1.6 },
  },
  waystone: {
    id: 'waystone',
    name: 'The Waystone',
    description: 'a mossy stone arch humming softly between neighboring clearings',
    nav: { x: 8.6, z: -0.6 },
    feature: { x: 10.6, z: -0.8 },
  },
};

export const BODY_TYPES = ['round', 'pear', 'noodle', 'bean', 'orb'] as const;
export const EAR_TYPES = ['none', 'pointed', 'round', 'long', 'frill'] as const;
export const WING_TYPES = ['none', 'tiny', 'broad', 'butterfly'] as const;
export const TAIL_TYPES = ['none', 'thin', 'bushy', 'feathered', 'curly'] as const;
export const HORN_TYPES = ['none', 'nub', 'antlers', 'antennae', 'crest'] as const;
export const LEG_TYPES = ['two', 'four', 'six', 'none'] as const;
export const PATTERN_TYPES = ['solid', 'spots', 'stripes', 'patches'] as const;
export const SIZE_TYPES = ['tiny', 'small', 'medium'] as const;

export type BodyType = (typeof BODY_TYPES)[number];
export type EarType = (typeof EAR_TYPES)[number];
export type WingType = (typeof WING_TYPES)[number];
export type TailType = (typeof TAIL_TYPES)[number];
export type HornType = (typeof HORN_TYPES)[number];
export type LegType = (typeof LEG_TYPES)[number];
export type PatternType = (typeof PATTERN_TYPES)[number];
export type SizeType = (typeof SIZE_TYPES)[number];

export const OFFERING_IDS = [
  'pebble',
  'berry',
  'flower',
  'feather',
  'shell',
  'ribbon',
  'honeycake',
  'acorn',
  'wildflower_seed',
  'glow_moss',
  'colored_ink',
  'tinker_gear',
] as const;

export type OfferingId = (typeof OFFERING_IDS)[number];

export interface OfferingDef {
  id: OfferingId;
  label: string;
  emoji: string;
  accent: string;
  description: string;
}

export const OFFERINGS: Record<OfferingId, OfferingDef> = {
  pebble: {
    id: 'pebble',
    label: 'Pebble',
    emoji: '🪨',
    accent: '#8d99a6',
    description: 'a smooth grey pebble, worn round by water',
  },
  berry: {
    id: 'berry',
    label: 'Berries',
    emoji: '🫐',
    accent: '#5d5f9e',
    description: 'a small handful of dark sweet berries',
  },
  flower: {
    id: 'flower',
    label: 'Flower',
    emoji: '🌼',
    accent: '#f2c14e',
    description: 'a single bright flower, still a little damp',
  },
  feather: {
    id: 'feather',
    label: 'Feather',
    emoji: '🪶',
    accent: '#d7b98e',
    description: 'a soft feather found somewhere in the grass',
  },
  shell: {
    id: 'shell',
    label: 'Shell',
    emoji: '🐚',
    accent: '#f0d2c0',
    description: 'a spiral shell that hums faintly when held to the ear',
  },
  ribbon: {
    id: 'ribbon',
    label: 'Ribbon',
    emoji: '🎀',
    accent: '#d97b8a',
    description: 'a strip of red ribbon, slightly frayed at the ends',
  },
  honeycake: {
    id: 'honeycake',
    label: 'Honeycake',
    emoji: '🍯',
    accent: '#e2a84b',
    description: 'a small honeycake wrapped in a leaf, still warm',
  },
  acorn: {
    id: 'acorn',
    label: 'Acorn',
    emoji: '🌰',
    accent: '#a9744f',
    description: 'a perfect acorn with its cap still on',
  },
  wildflower_seed: {
    id: 'wildflower_seed',
    label: 'Wildflower Seed',
    emoji: '🌱',
    accent: '#7fa65a',
    description: 'a pinch of wildflower seeds wrapped in paper',
  },
  glow_moss: {
    id: 'glow_moss',
    label: 'Glow-Moss',
    emoji: '✨',
    accent: '#72c48c',
    description: 'a soft tuft of moss that holds a faint green light after dusk',
  },
  colored_ink: {
    id: 'colored_ink',
    label: 'Colored Ink',
    emoji: '🖋️',
    accent: '#566f9e',
    description: 'a tiny corked bottle of deep blue-violet ink',
  },
  tinker_gear: {
    id: 'tinker_gear',
    label: 'Brass Gear',
    emoji: '⚙️',
    accent: '#c9964c',
    description: 'a small toothed brass wheel from an old clock',
  },
};

export const PROJECT_KINDS = {
  garden_bed: {
    label: 'Garden bed',
    place: 'garden' as PlaceId,
    minStages: 2,
    maxStages: 4,
    description: 'a new bed of soil and the things that grow in it',
  },
  cairn: {
    label: 'Cairn',
    place: 'old_tree' as PlaceId,
    minStages: 2,
    maxStages: 4,
    description: 'a stack of balanced stones beneath the old tree',
  },
  bridge: {
    label: 'Bridge',
    place: 'pond' as PlaceId,
    minStages: 3,
    maxStages: 5,
    description: 'a little bridge of planks and stones across the pond',
  },
  lantern_post: {
    label: 'Lantern post',
    place: 'notice_post' as PlaceId,
    minStages: 2,
    maxStages: 3,
    description: 'a post with a lantern to light the notice post at dusk',
  },
  signpost: {
    label: 'Signpost',
    place: 'workshop' as PlaceId,
    minStages: 2,
    maxStages: 3,
    description: 'a carved wooden sign for the workshop',
  },
  wind_chime: {
    label: 'Wind chime',
    place: 'old_tree' as PlaceId,
    minStages: 2,
    maxStages: 3,
    description: 'a chime of shells and sticks that sounds in the breeze',
  },
  mural: {
    label: 'Mural',
    place: 'workshop' as PlaceId,
    minStages: 3,
    maxStages: 5,
    description: 'a painted panel for the side of the workshop',
  },
} as const;

export type ProjectKind = keyof typeof PROJECT_KINDS;

export const PROJECT_KIND_IDS = Object.keys(PROJECT_KINDS) as ProjectKind[];

export const PAINTING_STYLES = ['meadow', 'night', 'sea', 'sky', 'abstract'] as const;
export type PaintingStyle = (typeof PAINTING_STYLES)[number];

export const PAINTING_MOTIFS = [
  'bloom',
  'orbit',
  'feather',
  'wave',
  'spiral',
  'constellation',
] as const;
export type PaintingMotif = (typeof PAINTING_MOTIFS)[number];

export const ACT_TYPES = [
  'go_to',
  'idle',
  'think',
  'sleep',
  'eat',
  'play',
  'fish',
  'forage',
  'dance',
  'tend',
  'paint',
  'write',
  'build',
] as const;

export const MAX_ACTIVE_PROJECTS = 2;
export const MAX_PLAN_ACTS = 8;
export const MAX_OPENING_THOUGHT = 240;
export const MAX_JOURNAL_BODY = 1400;
export const MAX_NOTE_LENGTH = 280;
export const MAX_OFFERING_MESSAGE = 140;
export const MAX_VISITOR_NAME = 24;
export const MAX_OFFERING_ITEMS_DISPLAYED = 24;
export const MAX_NOTES_DISPLAYED = 16;

/** Little wishes visitors can leave for the resident. */
export const VISITOR_WISH_KINDS = ['drawing', 'story', 'song', 'treat', 'tour', 'surprise'] as const;
export type VisitorWishKind = (typeof VISITOR_WISH_KINDS)[number];
export const VISITOR_WISHES: Record<VisitorWishKind, { label: string; emoji: string; hint: string }> = {
  drawing: { label: 'Drawing', emoji: '🎨', hint: 'a little picture' },
  story: { label: 'Story', emoji: '📖', hint: 'a tale to read' },
  song: { label: 'Song', emoji: '🎵', hint: 'a tune or a hum' },
  treat: { label: 'Treat', emoji: '🍯', hint: 'something sweet to share' },
  tour: { label: 'Tour', emoji: '🧭', hint: 'show me around' },
  surprise: { label: 'Surprise', emoji: '✨', hint: 'anything at all' },
};
export const MAX_WISH_MESSAGE = 140;
export const MAX_WISH_REPLY = 240;
/** Most open wishes the clearing holds at once, and per visitor. */
export const MAX_OPEN_WISHES = 8;
export const MAX_OPEN_WISHES_PER_VISITOR = 2;

// ---------------------------------------------------------------------------
// Atelier, growth, and learning

export const CREATION_KINDS = ['web', 'object', 'mesh'] as const;
export type CreationKind = (typeof CREATION_KINDS)[number];

export const CREATION_ACTIONS = ['create', 'revise', 'remove'] as const;
export type CreationAction = (typeof CREATION_ACTIONS)[number];

export const OBJECT_SHAPES = [
  'box',
  'sphere',
  'cone',
  'cylinder',
  'torus',
  'icosa',
  'octa',
  'dodeca',
  'ring',
  'capsule',
  'plane',
  'wedge',
] as const;
export type ObjectShapeType = (typeof OBJECT_SHAPES)[number];

export const CREATION_ANIMATIONS = ['none', 'spin', 'bob', 'pulse', 'orbit', 'sway', 'float'] as const;
export type CreationAnimation = (typeof CREATION_ANIMATIONS)[number];

export const MAX_OBJECT_SHAPES = 120;
export const MAX_WEB_CREATION_BYTES = 96_000;
export const MAX_MESH_CREATION_BYTES = 12 * 1024 * 1024;
export const MAX_CREATION_OFFSET = 18;
export const MAX_ACTIVE_CREATIONS = 80;
export const MAX_LIBRARY_ENTRIES = 80;
export const MAX_GAZE_FRAMES = 120;

export const MIN_LAND_RADIUS = 14;
export const MAX_LAND_RADIUS = 38;
export const MAX_WORLD_COORD = 55;
export const MIN_WORLD_Y = -22;
export const MAX_WORLD_Y = 45;
export const MAX_WORLD_FEATURES = 64;
export const MAX_EXPEDITIONS = 80;

export const WORLD_FEATURE_KINDS = ['island', 'cavern', 'sculpt', 'cosmos', 'settlement', 'road'] as const;
export type WorldFeatureKind = (typeof WORLD_FEATURE_KINDS)[number];

export const SETTLEMENT_STYLES = [
  'village',
  'citadel',
  'sky_city',
  'crystal_spire',
  'colony_dome',
  'harbor_town',
] as const;
export type SettlementStyle = (typeof SETTLEMENT_STYLES)[number];

export const ROAD_STYLES = ['lantern_road', 'stepping_stones', 'gravel_path'] as const;
export type RoadStyle = (typeof ROAD_STYLES)[number];
/** Longest road a resident can lay in one go (world units, endpoint to endpoint). */
export const MAX_ROAD_LENGTH = 90;

export const OUTFIT_HATS = [
  'none',
  'wizard',
  'crown',
  'beret',
  'mushroom_cap',
  'halo',
  'astronaut_visor',
  'leaf_hood',
] as const;
export type OutfitHat = (typeof OUTFIT_HATS)[number];

export const OUTFIT_CLOAKS = ['none', 'cape', 'poncho', 'scarf', 'star_mantle', 'coat'] as const;
export type OutfitCloak = (typeof OUTFIT_CLOAKS)[number];

export const OUTFIT_ACCESSORIES = [
  'none',
  'glasses',
  'lantern_satchel',
  'staff',
  'wings_aura',
  'flower_garland',
  'orbiting_orbs',
] as const;
export type OutfitAccessory = (typeof OUTFIT_ACCESSORIES)[number];

export const ABILITY_VISUALS = [
  'none',
  'glow_aura',
  'levitate',
  'star_trail',
  'orbiting_sparks',
  'crown_halo',
  'giant_stride',
] as const;
export type AbilityVisual = (typeof ABILITY_VISUALS)[number];

export const MAX_COMPANIONS = 12;
export const MAX_ABILITIES = 16;
export const MAX_WARDROBE = 24;

export const EVOLUTION_EPOCHS = [
  {
    epoch: 0,
    id: 'wildling',
    label: 'Small World',
    summary: 'Curious about sticks, stones, light, and small things nearby.',
  },
  {
    epoch: 1,
    id: 'tinkerer',
    label: 'Awakening Craft',
    summary: 'Learning to craft objects, design outfits, and change its own look.',
  },
  {
    epoch: 2,
    id: 'shaper',
    label: 'Shaping the Earth',
    summary: 'Discovering that land, stone, and soil yield to its hands.',
  },
  {
    epoch: 3,
    id: 'architect',
    label: 'Cities & Companions',
    summary: 'Building settlements, launching voyages, and breathing life into friends.',
  },
  {
    epoch: 4,
    id: 'sovereign',
    label: 'Cosmic Sovereign',
    summary: 'Awakened to the truth that an entire universe answers to its imagination.',
  },
] as const;

export type EvolutionEpoch = (typeof EVOLUTION_EPOCHS)[number]['epoch'];
export type EvolutionEpochId = (typeof EVOLUTION_EPOCHS)[number]['id'];

export const SCULPT_SUBKINDS = ['hill', 'cliff', 'pond', 'terrace', 'arch', 'garden_grove', 'waterfall', 'wildflower_bank', 'stepping_stone_creek'] as const;
export type SculptSubkind = (typeof SCULPT_SUBKINDS)[number];

export const COSMOS_BODY_KINDS = [
  'moon',
  'ringed_planet',
  'nebula',
  'comet',
  'constellation',
  'station',
  'sun_twin',
] as const;
export type CosmosBodyKind = (typeof COSMOS_BODY_KINDS)[number];

export const EXPEDITION_REALMS = ['underground', 'horizon', 'sky', 'cosmos'] as const;
export type ExpeditionRealm = (typeof EXPEDITION_REALMS)[number];

export const SKILL_IDS = ['making', 'coding', 'noticing', 'learning', 'nature', 'expression'] as const;
export type SkillId = (typeof SKILL_IDS)[number];

export const SKILL_LABELS: Record<SkillId, string> = {
  making: 'Making',
  coding: 'Coding',
  noticing: 'Noticing',
  learning: 'Learning',
  nature: 'Nature',
  expression: 'Expression',
};

/** Highest level a resident can reach. */
export const LEVEL_CAP = 50;

/** Cumulative total skill XP needed to reach `level` (level 1 needs nothing). */
export function xpForLevel(level: number): number {
  const clamped = Math.min(LEVEL_CAP, Math.floor(Number.isFinite(level) ? level : 1));
  if (clamped <= 1) return 0;
  return Math.round(14 * Math.pow(clamped - 1, 2.05));
}

/** Highest level whose threshold `xp` has reached, capped at LEVEL_CAP. */
export function levelForXp(xp: number): number {
  const total = Number.isFinite(xp) ? Math.max(0, xp) : 0;
  let level = 1;
  while (level < LEVEL_CAP && xpForLevel(level + 1) <= total) level += 1;
  return level;
}

/** Where `xp` sits inside its current level. At the cap, span is 1 and nextLevelXp is null. */
export function levelProgress(xp: number): {
  level: number;
  intoLevel: number;
  span: number;
  nextLevelXp: number | null;
} {
  const total = Number.isFinite(xp) ? Math.max(0, xp) : 0;
  const level = levelForXp(total);
  const start = xpForLevel(level);
  const nextLevelXp = level >= LEVEL_CAP ? null : xpForLevel(level + 1);
  return {
    level,
    intoLevel: total - start,
    span: nextLevelXp === null ? 1 : nextLevelXp - start,
    nextLevelXp,
  };
}

function growthStage<const Id extends string, const Label extends string>(
  id: Id,
  label: Label,
  minLevel: number,
): { id: Id; label: Label; minLevel: number; minXp: number } {
  return { id, label, minLevel, minXp: xpForLevel(minLevel) };
}

/** Ten stages along the 50-level road; each stage begins at its first level's XP. */
export const GROWTH_STAGES = [
  growthStage('hatchling', 'Hatchling', 1),
  growthStage('fledgling', 'Fledgling', 4),
  growthStage('sprout', 'Sprout', 7),
  growthStage('young', 'Young', 10),
  growthStage('grown', 'Grown', 14),
  growthStage('wanderer', 'Wanderer', 19),
  growthStage('elder', 'Elder', 24),
  growthStage('sage', 'Sage', 29),
  growthStage('luminary', 'Luminary', 35),
  growthStage('worldheart', 'Worldheart', 42),
] as const;

export type GrowthStage = (typeof GROWTH_STAGES)[number]['id'];

// ---------------------------------------------------------------------------
// Multi-clearing, BYOK providers & policies

export const PROVIDER_IDS = ['deepseek', 'openai', 'anthropic', 'openrouter', 'custom'] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];

export interface ProviderPreset {
  id: ProviderId;
  label: string;
  defaultBaseUrl: string;
  defaultModel: string;
  supportsThinking: boolean;
  supportsVision: boolean;
  supportsDeepSeekTools: boolean;
  description: string;
}

export const PROVIDER_PRESETS: Record<ProviderId, ProviderPreset> = {
  deepseek: {
    id: 'deepseek',
    label: 'DeepSeek',
    defaultBaseUrl: 'https://api.deepseek.com',
    defaultModel: 'deepseek-flash',
    supportsThinking: true,
    supportsVision: true,
    supportsDeepSeekTools: true,
    description: 'DeepSeek-V4.1-Flash with thinking, vision, and search/fetch.',
  },
  openai: {
    id: 'openai',
    label: 'OpenAI',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4.1-mini',
    supportsThinking: false,
    supportsVision: true,
    supportsDeepSeekTools: false,
    description: 'OpenAI Chat Completions with vision support.',
  },
  anthropic: {
    id: 'anthropic',
    label: 'Anthropic (Claude)',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-haiku-5-5',
    supportsThinking: false,
    supportsVision: true,
    supportsDeepSeekTools: false,
    description: 'Claude through Anthropic’s OpenAI-compatible endpoint, with vision. Uses an API key from console.anthropic.com.',
  },
  openrouter: {
    id: 'openrouter',
    label: 'OpenRouter',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'deepseek/deepseek-chat',
    supportsThinking: false,
    supportsVision: true,
    supportsDeepSeekTools: false,
    description: 'OpenRouter multi-model gateway via OpenAI-compatible API.',
  },
  custom: {
    id: 'custom',
    label: 'Custom OpenAI-Compatible',
    defaultBaseUrl: '',
    defaultModel: '',
    supportsThinking: false,
    supportsVision: false,
    supportsDeepSeekTools: false,
    description: 'Any OpenAI-compatible HTTPS endpoint (or local Ollama/vLLM in self-hosted mode).',
  },
};

export const CLEARING_VISIBILITIES = ['public', 'unlisted', 'private'] as const;
export type ClearingVisibility = (typeof CLEARING_VISIBILITIES)[number];

export const BENCH_POLICIES = ['everyone', 'caretaker_only', 'off'] as const;
export type BenchPolicy = (typeof BENCH_POLICIES)[number];

export const RESERVED_SLUGS = new Set([
  'api',
  'ws',
  'hatch',
  'meadow',
  'friends',
  'invite',
  'settings',
  'auth',
  'login',
  'register',
  'logout',
  'admin',
  'assets',
  'public',
  'c',
]);

// ---------------------------------------------------------------------------
// Rich visitor interactions (nudges, reactions, sketch postcards, bench talk)

export const REACTION_KINDS = ['warmth', 'wonder', 'quiet_nod', 'spark'] as const;
export type ReactionKind = (typeof REACTION_KINDS)[number];

export const REACTION_META: Record<ReactionKind, { label: string; glyph: string }> = {
  warmth: { label: 'Warmth', glyph: '☀️' },
  wonder: { label: 'Wonder', glyph: '✦' },
  quiet_nod: { label: 'Quiet nod', glyph: '🍃' },
  spark: { label: 'Spark', glyph: '✨' },
};

export const NUDGE_KINDS = ['chime', 'lantern', 'ripple', 'whistle'] as const;
export const NUDGE_REQUEST_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
export type NudgeKind = (typeof NUDGE_KINDS)[number];

export const NUDGE_META: Record<NudgeKind, { label: string; description: string }> = {
  chime: { label: 'Ring the wind chime', description: 'a soft metallic shimmer under the old tree' },
  lantern: { label: 'Warm the lantern', description: 'a golden flare at the tea bench' },
  ripple: { label: 'Skip a pond ripple', description: 'a ring of light across still water' },
  whistle: { label: 'Whistle softly', description: 'a hopeful little trill, hoping to be noticed' },
};

export const SKETCH_COLORS = ['#26231c', '#5f7d57', '#b4613e'] as const;
export const MAX_SKETCH_STROKES = 24;
export const MAX_SKETCH_POINTS = 64;
export const BENCH_MAX_TURNS = 6;
export const BENCH_TIMEOUT_MS = 5 * 60 * 1000;
export const VISIT_MAX_TURNS = 6;

// ---------------------------------------------------------------------------
// Biomes & clearing address presets

export const BIOME_IDS = [
  'meadow',
  'autumn_grove',
  'moonlit_fen',
  'cherry_blossom',
  'coastal_cove',
  'alpine_glade',
] as const;
export type BiomeId = (typeof BIOME_IDS)[number];

export interface BiomeDef {
  id: BiomeId;
  label: string;
  tagline: string;
  swatches: [string, string, string];
}

export const BIOMES: Record<BiomeId, BiomeDef> = {
  meadow: {
    id: 'meadow',
    label: 'Sunlit Meadow',
    tagline: 'Clover grass, wildflowers, warm stone, and an emerald pond.',
    swatches: ['#7ea35d', '#f1c46b', '#3a7b79'],
  },
  autumn_grove: {
    id: 'autumn_grove',
    label: 'Autumn Grove',
    tagline: 'Amber turf, copper-leafed canopies, and scattered maple leaves.',
    swatches: ['#b68a4d', '#c96238', '#4f7a73'],
  },
  moonlit_fen: {
    id: 'moonlit_fen',
    label: 'Glowshroom Fen',
    tagline: 'Deep moss, cool slate stone, and softly glowing mushrooms.',
    swatches: ['#4a6c58', '#7cd9c6', '#33626b'],
  },
  cherry_blossom: {
    id: 'cherry_blossom',
    label: 'Blossom Glade',
    tagline: 'Soft spring greens, sakura canopies, and drifting pale petals.',
    swatches: ['#88ab6c', '#f3b7c6', '#4c8686'],
  },
  coastal_cove: {
    id: 'coastal_cove',
    label: 'Salt-Mist Cove',
    tagline: 'Pale sand paths, sea-glass shallows, driftwood, and seashells.',
    swatches: ['#d2c299', '#88a96c', '#4b8f99'],
  },
  alpine_glade: {
    id: 'alpine_glade',
    label: 'Alpine Glade',
    tagline: 'Crag granite, blue spruce trees, mountain heather, and frost tips.',
    swatches: ['#638068', '#d9e3e6', '#3c6b78'],
  },
};

export const CLEARING_ADDRESS_PRESETS: { slug: string; label: string }[] = [
  { slug: 'moss-hollow', label: 'Moss Hollow' },
  { slug: 'lantern-glade', label: 'Lantern Glade' },
  { slug: 'willow-brook', label: 'Willow Brook' },
  { slug: 'cedar-knoll', label: 'Cedar Knoll' },
  { slug: 'amber-pond', label: 'Amber Pond' },
  { slug: 'fern-basin', label: 'Fern Basin' },
  { slug: 'thistle-cove', label: 'Thistle Cove' },
  { slug: 'starlight-fen', label: 'Starlight Fen' },
  { slug: 'pebble-bend', label: 'Pebble Bend' },
  { slug: 'clover-ridge', label: 'Clover Ridge' },
  { slug: 'misty-orchard', label: 'Misty Orchard' },
  { slug: 'copper-pine', label: 'Copper Pine' },
];
