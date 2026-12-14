export const PLACE_IDS = [
  'hollow',
  'pond',
  'old_tree',
  'workshop',
  'garden',
  'notice_post',
  'offering_stone',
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
    nav: { x: -7.5, z: -6.5 },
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

// ---------------------------------------------------------------------------
// Atelier, growth, and learning

export const CREATION_KINDS = ['web', 'object'] as const;
export type CreationKind = (typeof CREATION_KINDS)[number];

export const CREATION_ACTIONS = ['create', 'revise', 'remove'] as const;
export type CreationAction = (typeof CREATION_ACTIONS)[number];

export const OBJECT_SHAPES = ['box', 'sphere', 'cone', 'cylinder', 'torus', 'icosa'] as const;
export type ObjectShapeType = (typeof OBJECT_SHAPES)[number];

export const CREATION_ANIMATIONS = ['none', 'spin', 'bob', 'pulse'] as const;
export type CreationAnimation = (typeof CREATION_ANIMATIONS)[number];

export const MAX_OBJECT_SHAPES = 36;
export const MAX_WEB_CREATION_BYTES = 48_000;
export const MAX_CREATION_OFFSET = 4.5;
export const MAX_ACTIVE_CREATIONS = 40;
export const MAX_LIBRARY_ENTRIES = 80;
export const MAX_GAZE_FRAMES = 120;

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

export const GROWTH_STAGES = [
  { id: 'hatchling', label: 'Hatchling', minXp: 0 },
  { id: 'young', label: 'Young', minXp: 30 },
  { id: 'grown', label: 'Grown', minXp: 120 },
  { id: 'elder', label: 'Elder', minXp: 400 },
] as const;

export type GrowthStage = (typeof GROWTH_STAGES)[number]['id'];
