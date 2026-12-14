import type {
  BodyType,
  CreationAnimation,
  CreationKind,
  EarType,
  GrowthStage,
  HornType,
  LegType,
  ObjectShapeType,
  OfferingId,
  PaintingMotif,
  PaintingStyle,
  PatternType,
  PlaceId,
  ProjectKind,
  SizeType,
  SkillId,
  TailType,
  WingType,
} from './catalog';

export interface Vec2 {
  x: number;
  z: number;
}

export interface BodySpec {
  body: BodyType;
  ears: EarType;
  wings: WingType;
  tail: TailType;
  horns: HornType;
  legs: LegType;
  pattern: PatternType;
  size: SizeType;
}

/** Exactly what the model returns at genesis (snake_case to match the JSON prompt). */
export interface Identity {
  name: string;
  species: string;
  body: BodySpec;
  palette: string[];
  traits: string[];
  longing: string;
  fear: string;
  favorite_place: PlaceId;
  birth_note: string;
  first_thought: string;
}

export interface CreatureRecord {
  id: number;
  name: string;
  species: string;
  body: BodySpec;
  palette: string[];
  traits: string[];
  longing: string;
  fear: string;
  favoritePlace: PlaceId;
  birthNote: string;
  createdAt: string;
}

export interface PaintingSpec {
  palette: string[];
  style: PaintingStyle;
  motif: PaintingMotif;
  seed: number;
}

export type RawAct =
  | { type: 'go_to'; place: PlaceId }
  | { type: 'idle'; duration?: number; at?: PlaceId; thought?: string }
  | { type: 'think'; duration?: number; at?: PlaceId; text?: string; thought?: string }
  | { type: 'sleep'; duration?: number; at?: PlaceId }
  | { type: 'eat'; duration?: number; at?: PlaceId }
  | { type: 'play'; duration?: number; at?: PlaceId; thought?: string }
  | { type: 'tend'; duration?: number; at?: PlaceId; thought?: string }
  | {
      type: 'paint';
      title: string;
      caption?: string;
      palette: string[];
      style: PaintingStyle;
      motif: PaintingMotif;
      seed: number;
      duration?: number;
    }
  | { type: 'write'; title: string; body: string; duration?: number; at?: PlaceId }
  | { type: 'build'; project_id: number; stage_note?: string; duration?: number };

export interface MemoryDraft {
  text: string;
  importance: number;
}

export interface ReplyDraft {
  to: string; // "note:<id>" | "offering:<id>"
  text: string;
}

export type ProjectDraft =
  | {
      action: 'start';
      title: string;
      intention: string;
      kind: ProjectKind;
      stages: string[];
    }
  | { action: 'abandon'; project_id: number };

export interface AtelierRequest {
  action: 'create' | 'revise' | 'remove';
  kind?: 'web' | 'object';
  title?: string;
  idea?: string;
  creation_id?: number;
  place?: PlaceId;
  offset_x?: number;
  offset_z?: number;
  accent?: string;
}

export interface ResearchRequest {
  question?: string;
  query?: string;
  url?: string;
  source?: string;
}

export interface CoreProposalRequest {
  title: string;
  idea: string;
  file?: string;
}

export interface CoreProposal {
  id: number;
  createdAt: string;
  updatedAt: string;
  title: string;
  summary: string;
  filePath: string;
  diff: string;
  status: 'drafting' | 'testing' | 'ready' | 'tests_failed' | 'error' | 'approved' | 'rejected' | 'applied';
  testStatus: 'not_run' | 'running' | 'passed' | 'failed' | 'error';
  testOutput: string;
}

export interface WakeResponse {
  mood: string;
  thought: string;
  plan: RawAct[];
  memories?: MemoryDraft[];
  project?: ProjectDraft | null;
  replies?: ReplyDraft[];
  journal?: { title: string; body: string } | null;
  atelier?: AtelierRequest | null;
  research?: ResearchRequest | null;
  core_proposal?: CoreProposalRequest | null;
}

export interface ReflectionResponse {
  beliefs: { text: string; confidence: number }[];
  self_story: string;
}

export interface Note {
  id: number;
  createdAt: string;
  visitorName: string | null;
  body: string;
}

export interface Offering {
  id: number;
  createdAt: string;
  visitorName: string | null;
  item: OfferingId;
  body: string | null;
}

export interface ResponseRecord {
  id: number;
  createdAt: string;
  noteId: number | null;
  offeringId: number | null;
  body: string;
}

export interface JournalEntry {
  id: number;
  createdAt: string;
  title: string;
  body: string;
  mood: string | null;
  noteId: number | null;
  offeringId: number | null;
}

export interface Project {
  id: number;
  title: string;
  intention: string;
  kind: ProjectKind;
  stages: string[];
  currentStage: number;
  status: 'active' | 'completed' | 'abandoned';
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export interface Artifact {
  id: number;
  kind: 'painting';
  title: string;
  caption: string;
  spec: PaintingSpec;
  createdAt: string;
  imageUrl: string;
}

export interface CreationAnchor {
  place: PlaceId;
  offsetX: number;
  offsetZ: number;
}

export interface ObjectShapeSpec {
  type: ObjectShapeType;
  position: [number, number, number];
  rotation?: [number, number, number];
  scale: [number, number, number];
  color: string;
  emissive?: string;
  emissiveIntensity?: number;
  opacity?: number;
  animation?: CreationAnimation;
  speed?: number;
}

export interface ObjectCreationSpec {
  shapes: ObjectShapeSpec[];
  light?: {
    color: string;
    intensity: number;
    distance?: number;
    position: [number, number, number];
  };
}

export interface Creation {
  id: number;
  kind: CreationKind;
  title: string;
  description: string;
  accent: string;
  anchor: CreationAnchor;
  version: number;
  /** Present for 3D object creations. */
  spec: ObjectCreationSpec | null;
  /** Present for interactive web installations. */
  renderUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface GazeFrame {
  id: number;
  createdAt: string;
  angle: string;
  caption: string;
  imageUrl: string;
}

export interface LibraryEntry {
  id: number;
  createdAt: string;
  kind: 'search' | 'page' | 'source';
  title: string;
  url: string | null;
  summary: string;
  query: string | null;
  contentExcerpt: string;
}

export interface LiveAtelierState {
  sessionId: string;
  action: 'create' | 'revise' | 'remove';
  kind: CreationKind;
  title: string;
  status: 'queued' | 'thinking' | 'writing' | 'validating' | 'done' | 'error';
  message: string | null;
  code: string;
  creationId: number | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface SkillInfo {
  id: SkillId;
  label: string;
  xp: number;
  level: number;
  nextLevelXp: number;
}

export interface GrowthInfo {
  stage: GrowthStage;
  stageLabel: string;
  xp: number;
  stageStartXp: number;
  nextStageXp: number | null;
  nextStageLabel: string | null;
  ageHours: number;
  createdAt: string;
  skills: SkillInfo[];
}

export interface Thought {
  id: number;
  createdAt: string;
  body: string;
  planId: number | null;
}

export interface Belief {
  id: number;
  text: string;
  confidence: number;
}

export type WorldStatus = 'genesis' | 'awake' | 'resting' | 'quiet';
export type Weather = 'clear' | 'rain';

export interface PublicAct {
  type: string;
  label: string;
  place: PlaceId | null;
  startedAt: string;
  endsAt: string;
}

/** A fully timed act, persisted with the plan so a restart can resume mid-plan. */
export interface ResolvedAct {
  type: 'walk' | 'idle' | 'think' | 'sleep' | 'eat' | 'play' | 'tend' | 'paint' | 'write' | 'build';
  startMs: number;
  endMs: number;
  place: PlaceId | null;
  path?: Vec2[];
  thought?: string | null;
  label?: string;
}

export interface WorldSnapshot {
  siteName: string;
  creature: CreatureRecord | null;
  status: WorldStatus;
  mood: string | null;
  weather: Weather;
  worldTime: string;
  timezone: string;
  watchers: number;
  position: Vec2 | null;
  place: PlaceId | null;
  act: PublicAct | null;
  lastThought: Thought | null;
  selfStory: string | null;
  beliefs: Belief[];
  notes: Note[];
  offerings: Offering[];
  responses: ResponseRecord[];
  journal: JournalEntry[];
  projects: Project[];
  artifacts: Artifact[];
  thoughts: Thought[];
  creations: Creation[];
  liveAtelier: LiveAtelierState | null;
  library: LibraryEntry[];
  growth: GrowthInfo | null;
  gaze: GazeFrame[];
  proposals: CoreProposal[];
}

export type ServerMessage =
  | { type: 'snapshot'; data: WorldSnapshot }
  | { type: 'position'; data: Vec2 }
  | { type: 'act'; data: PublicAct | null }
  | { type: 'thought'; data: Thought }
  | { type: 'presence'; data: { count: number } }
  | { type: 'note'; data: Note }
  | { type: 'offering'; data: Offering }
  | { type: 'atelier'; data: LiveAtelierState }
  | { type: 'meta'; data: { status: WorldStatus; mood: string | null; weather: Weather } };

export interface NoteInput {
  name?: string;
  body: string;
}

export interface OfferingInput {
  name?: string;
  item: OfferingId;
  body?: string;
}

export type BrainUsage = { inputTokens: number; outputTokens: number };
