import type { SkyState, WeatherContext } from './world-clock';
import type { BondInfo } from './bonds';
import type { DecorateRequest, HomeView } from './home';
import type { CollectorShape, PartKind, PatchId, WaterPart } from './watershed';
import type { DreamScene } from './dreams';
import type { PetState } from './pet';
import type { CompanionLiveState } from './residents';
import type { MarketView, TradeRequest } from './market';
import type { ChronicleEntry } from './chronicle';
import type { BankProtection, FloodEventRecord, SuccessionState } from './flood';
import type { ApprenticeshipRecord, HouseholdRecord, TraditionRecord } from './culture';
import type { SkyAtlasView, SkySignalRequest } from './other-skies';
import type { ResidentLineage, WishseedRecord } from './lineage';
import type { MortalityPolicy, WorldEcho } from './lifecycle';
import type { LawRevisionRequest, WorldLawsView } from './world-laws';
import type { ActiveFeeling } from './emotions';
import type { PondLantern } from '../server/pond-lanterns';
import type { CreationCollider, CreationLiveEvent, CreationParts, CreationTrait, WorldEntity } from './interactive';
import type {
  AbilityVisual,
  BenchPolicy,
  BiomeId,
  BodyType,
  ClearingVisibility,
  CosmosBodyKind,
  CreationAnimation,
  CreationKind,
  EarType,
  EvolutionEpoch,
  EvolutionEpochId,
  ExpeditionRealm,
  GrowthStage,
  HornType,
  LegType,
  NudgeKind,
  ObjectShapeType,
  OfferingId,
  VisitorWishKind,
  OutfitAccessory,
  OutfitCloak,
  OutfitHat,
  PaintingMotif,
  PaintingStyle,
  PatternType,
  PlaceId,
  ProjectKind,
  ProviderId,
  ReactionKind,
  SculptSubkind,
  SettlementStyle,
  RoadStyle,
  SizeType,
  SkillId,
  TailType,
  WingType,
  WorldFeatureKind,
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
  outfit?: OutfitSpec | null;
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
  | { type: 'fish' | 'forage' | 'dance'; duration?: number; at?: PlaceId; thought?: string }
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
  | { type: 'build'; project_id: number; stage_note?: string; duration?: number }
  | { type: 'wander_to'; x: number; z: number }
  | {
      type: 'use_creation';
      creation_id: number;
      verb?: string;
      uses?: number;
      duration?: number;
      thought?: string;
      at?: PlaceId;
    };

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
  kind?: CreationKind;
  title?: string;
  idea?: string;
  creation_id?: number;
  place?: PlaceId;
  offset_x?: number;
  offset_y?: number;
  offset_z?: number;
  world_x?: number;
  world_y?: number;
  world_z?: number;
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

export interface CreatureAppearance {
  body: BodySpec;
  palette: string[];
}

export interface ActorCard {
  handle: string;
  slug: string;
  serverUrl: string | null;
  name: string;
  species: string;
  appearance: CreatureAppearance;
  stage: GrowthStage;
  publicKeyPem: string | null;
  mood: string | null;
}

export type SocialRequest =
  | {
      action: 'send_postcard';
      to_handle: string;
      message: string;
      sketch?: SketchSpec | null;
    }
  | {
      action: 'visit';
      to_handle: string;
      greeting: string;
    };

export type NeighborRelationship = 'acquaintance' | 'friend' | 'close_friend';

export interface NeighborRecord {
  id: number;
  handle: string;
  slug: string;
  serverUrl: string | null;
  displayName: string;
  species: string;
  accent: string;
  stage: GrowthStage;
  relationship: NeighborRelationship;
  visitsCount: number;
  lastVisitedAt: string | null;
  publicKey: string | null;
  blocked: boolean;
  introducedBy: string | null;
  createdAt: string;
}

export interface PostcardRecord {
  id: number;
  ts: string;
  direction: 'inbound' | 'outbound';
  peerHandle: string;
  peerName: string;
  message: string;
  sketch: SketchSpec | null;
  seenAt: string | null;
}

export interface VisitTurn {
  speaker: 'host' | 'guest';
  name: string;
  text: string;
  mood: string;
  ts: string;
}

export interface VisitSession {
  sessionId: string;
  direction: 'inbound' | 'outbound';
  peerHandle: string;
  peerName: string;
  peerAppearance: CreatureAppearance;
  peerStage: GrowthStage;
  status: 'active' | 'ended';
  startedAt: string;
  endedAt: string | null;
  turns: VisitTurn[];
  summary: string | null;
}

export interface VisitTurnResult {
  reply: string;
  mood: string;
  goodbye: boolean;
  memory?: string | null;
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
  social?: SocialRequest | null;
  world_edit?: WorldEditRequest | null;
  self_evolve?: SelfEvolveRequest | null;
  make?: MakeRequest | null;
  wonder?: WonderRequest | null;
  decorate?: DecorateRequest | null;
  trade?: TradeRequest | null;
  village_work?: { action: 'levee' | 'raised_shelf' | 'repair_path' } | null;
  sky?: SkySignalRequest | null;
  world_law?: LawRevisionRequest | null;
  /** Answering an open visitor wish with a short reply. */
  wish?: { request_id: number; reply: string } | null;
}

/** Install or remove one functional part. Parts only do what their kind supports. */
export type MakeRequest =
  | { action: 'install'; kind: PartKind; at: PlaceId; name: string; link_to?: number | null; shape?: CollectorShape }
  | { action: 'remove'; part_id: number };

/** A guess written down before looking: what will a part or patch do over the next hours? */
export interface WonderRequest {
  question: string;
  guess: string;
  /** "part:<id>" or "patch:<ridge|meadow|reed_bank|pond>" */
  watch: string;
  expect: 'rise' | 'fall' | 'same';
  hours: number;
}

export interface WonderPage {
  id: number;
  createdAt: string;
  question: string;
  guess: string;
  subject: string;
  subjectLabel: string;
  expect: 'rise' | 'fall' | 'same';
  baseline: number;
  checkAfter: string;
  result: number | null;
  /** null while waiting; 'expected', 'surprise', or 'interrupted' once checked. */
  outcome: 'expected' | 'surprise' | 'interrupted' | null;
  resolvedAt: string | null;
}

export interface WatershedView {
  patches: Record<PatchId, number>;
  /** 0..100 plant cover; the pond's entry is unused. */
  cover: Record<PatchId, number>;
  ledger: { rainIn: number; evaporated: number; outflow: number };
  parts: WaterPart[];
  pondLife: { film: number; grazers: number; moonfin: number; herons: number; visibleMoonfin: number };
  meadowLife: { honeyPuffs: number; wickmoths: number; fruit: number; visibleByDay: number; visibleByNight: number };
}

export interface ReflectionResponse {
  beliefs: { text: string; confidence: number }[];
  self_story: string;
}

export interface SketchStroke {
  color: string;
  points: [number, number][];
}

export interface SketchSpec {
  width: 160;
  height: 120;
  strokes: SketchStroke[];
}

export type ReactionCounts = Record<ReactionKind, number>;

export interface NudgeEvent {
  id: number;
  kind: NudgeKind;
  visitorName: string | null;
  createdAt: string;
  pondSpecies?: import('./pond').PondSpecies | null;
  /** Echoed only on the live broadcast and response so a sender can recognize its own tap. */
  requestId?: string;
}

export interface VisitorTie {
  actorKey: string;
  displayName: string;
  isCaretaker: boolean;
  interactionsCount: number;
  affinityNote: string;
  lastSeenAt: string;
}

export interface VisitorWishCounts {
  asked: number;
  answered: number;
}

/** The requesting visitor's own bond with the resident — never another visitor's. */
export interface SelfBond {
  tie: VisitorTie;
  bond: BondInfo;
  wishes: VisitorWishCounts;
}

export interface BenchTurn {
  role: 'visitor' | 'creature';
  text: string;
  ts: string;
}

export interface BenchSession {
  id: number;
  startedAt: string;
  endedAt: string | null;
  visitorName: string | null;
  status: 'active' | 'ended';
  turns: BenchTurn[];
  summary: string | null;
  maxTurns: number;
}

export interface BenchReplyResult {
  reply: string;
  mood?: string | null;
  wander_off?: boolean;
}

export interface Note {
  id: number;
  createdAt: string;
  visitorName: string | null;
  body: string;
  sketch?: SketchSpec | null;
  seenAt?: string | null;
}

export type OfferingVerdict = 'kept' | 'remixed' | 'pondered';

/** A small wish a visitor left for the resident. The visitor's key is never exposed. */
export interface VisitorRequest {
  id: number;
  createdAt: string;
  visitorName: string;
  kind: VisitorWishKind;
  message: string;
  status: 'open' | 'fulfilled';
  reply: string | null;
  fulfilledAt: string | null;
}

export interface Offering {
  id: number;
  createdAt: string;
  visitorName: string | null;
  item: OfferingId;
  body: string | null;
  seenAt?: string | null;
  dropX?: number | null;
  dropZ?: number | null;
  hasPhoto?: boolean;
  imageData?: string | null;
  verdict?: OfferingVerdict | null;
  verdictNote?: string | null;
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
  offsetY?: number;
  offsetZ: number;
  freeCoords?: boolean;
  /** Facing in radians, (-PI, PI]. Absent = legacy facing (face the centre, or authored axes if free). */
  yaw?: number;
}

export interface ObjectShapeSpec {
  type: ObjectShapeType;
  /** Optional stable part name (e.g. "pouch", "bandL", "fork") used by trait hooks. */
  part?: string;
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
  lights?: Array<{
    color: string;
    intensity: number;
    distance?: number;
    position: [number, number, number];
  }>;
}

export interface WorldState {
  landRadius: number;
  turfColor: string | null;
  earthColor: string | null;
  skyTint: string | null;
  auroraColor: string | null;
  starDensity: number;
  planetaryRing: boolean;
  updatedAt: string;
}

export interface WorldFeatureSpec {
  radius?: number;
  height?: number;
  turfColor?: string;
  rockColor?: string;
  bridgeToCenter?: boolean;
  depth?: number;
  wallColor?: string;
  floorColor?: string;
  glowColor?: string;
  hasStairs?: boolean;
  hasCrystal?: boolean;
  subkind?: SculptSubkind;
  color?: string;
  secondaryColor?: string;
  bodyKind?: CosmosBodyKind;
  size?: number;
  orbitRadius?: number;
  elevation?: number;
  angle?: number;
  speed?: number;
  settlementStyle?: SettlementStyle;
  density?: number;
  /** Roads: world-space endpoints (the feature's x/z is their midpoint). */
  fromX?: number;
  fromZ?: number;
  toX?: number;
  toZ?: number;
  width?: number;
  roadStyle?: RoadStyle;
  /** Roads: display names of the two ends, e.g. "The Hollow" → "Lanternrow". */
  fromName?: string;
  toName?: string;
}

export interface OutfitSpec {
  name: string;
  description?: string;
  hat?: OutfitHat;
  cloak?: OutfitCloak;
  accessory?: OutfitAccessory;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  designedBy?: string;
}

export interface WardrobeItem {
  id: number;
  outfit: OutfitSpec;
  fromHandle: string | null;
  fromName: string | null;
  note: string | null;
  createdAt: string;
}

export interface CreatureAbility {
  id: number;
  name: string;
  description: string;
  visual: AbilityVisual;
  createdAt: string;
}

export interface CompanionCreature {
  id: number;
  name: string;
  species: string;
  role: string;
  personality: string;
  body: BodySpec;
  palette: string[];
  outfit: OutfitSpec | null;
  homeX: number;
  homeZ: number;
  createdAt: string;
  live?: CompanionLiveState;
}

export interface EvolutionInfo {
  epoch: EvolutionEpoch;
  id: EvolutionEpochId;
  label: string;
  summary: string;
  awakenedAt: string | null;
  nextHint: string | null;
}

export interface SelfEvolveRequest {
  appearance?: {
    species?: string;
    body?: Partial<BodySpec>;
    palette?: string[];
    traits?: string[];
  };
  outfit?: OutfitSpec | null;
  grant_ability?: {
    name: string;
    description: string;
    visual?: AbilityVisual;
  };
  gift_outfit?: {
    to_handle: string;
    outfit: OutfitSpec;
    note?: string;
  };
}

export interface WorldFeature {
  id: number;
  kind: WorldFeatureKind;
  name: string;
  description: string;
  x: number;
  y: number;
  z: number;
  spec: WorldFeatureSpec;
  createdAt: string;
  updatedAt: string;
}

export interface ExpeditionRecord {
  id: number;
  ts: string;
  realm: ExpeditionRealm;
  destination: string;
  vessel: string;
  discovery: string;
  relicTitle: string | null;
}

export type WorldEditRequest =
  | {
      action: 'expand_land';
      radius_delta?: number;
      turf_color?: string;
      earth_color?: string;
      reason?: string;
    }
  | {
      action: 'add_island';
      name: string;
      description?: string;
      x: number;
      y: number;
      z: number;
      radius: number;
      height?: number;
      turf_color?: string;
      rock_color?: string;
      bridge_to_center?: boolean;
    }
  | {
      action: 'dig';
      name: string;
      description?: string;
      x: number;
      z: number;
      depth: number;
      radius: number;
      wall_color?: string;
      floor_color?: string;
      glow_color?: string;
      has_stairs?: boolean;
      has_crystal?: boolean;
    }
  | {
      action: 'sculpt';
      subkind: SculptSubkind;
      name: string;
      description?: string;
      x: number;
      y?: number;
      z: number;
      radius: number;
      height: number;
      color?: string;
      secondary_color?: string;
    }
  | {
      action: 'shape_cosmos';
      sky_tint?: string | null;
      aurora_color?: string | null;
      star_density?: number;
      planetary_ring?: boolean;
      add_body?: {
        name: string;
        body_kind: CosmosBodyKind;
        description?: string;
        color?: string;
        secondary_color?: string;
        size?: number;
        orbit_radius?: number;
        elevation?: number;
        angle?: number;
        speed?: number;
      };
    }
  | {
      action: 'expedition';
      realm: ExpeditionRealm;
      destination: string;
      vessel?: string;
      discovery: string;
      relic_title?: string;
      sky_body?: {
        name: string;
        body_kind: CosmosBodyKind;
        color?: string;
        secondary_color?: string;
        size?: number;
      };
    }
  | {
      action: 'build_settlement';
      name: string;
      style: SettlementStyle;
      description?: string;
      x: number;
      y?: number;
      z: number;
      radius: number;
      density?: number;
      primary_color?: string;
      accent_color?: string;
    }
  | {
      action: 'grow_settlement';
      feature_id: number;
      buildings?: number;
      note?: string;
    }
  | {
      action: 'build_road';
      name: string;
      /** A place id (e.g. "hollow") or "feature:<id>" for an existing world feature. */
      from: string;
      to: string;
      style?: RoadStyle;
      note?: string;
    }
  | {
      action: 'spawn_companion';
      name: string;
      species: string;
      role?: string;
      personality?: string;
      body?: Partial<BodySpec>;
      palette?: string[];
      outfit?: OutfitSpec | null;
      home_x?: number;
      home_z?: number;
    }
  | {
      action: 'remove_feature';
      feature_id: number;
    }
  | {
      action: 'move_feature';
      feature_id: number;
      x?: number;
      y?: number;
      z?: number;
    }
  | {
      action: 'resize_feature';
      feature_id: number;
      radius?: number;
      height?: number;
    }
  | {
      action: 'recolor_feature';
      feature_id: number;
      color?: string;
      secondary_color?: string;
    }
  | {
      action: 'rename_feature';
      feature_id: number;
      name: string;
    };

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
  /** Present for generated GLB mesh creations (served at this URL; bytes never ride the snapshot). */
  meshUrl?: string | null;
  createdAt: string;
  updatedAt: string;
  /** Who conjured it: `pop`, `user:<id>`, `ip:<hash>`, or `agent`. */
  createdBy?: string;
  source?: string;
  traits?: CreationTrait[];
  parts?: CreationParts;
  collider?: CreationCollider;
  state?: Record<string, unknown>;
  /** Per-request permission hint (never authoritative by itself). */
  canEdit?: boolean;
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
  /** Overall level on the 1..levelCap road, from total skill XP. */
  level: number;
  levelCap: number;
  /** Total XP needed to reach the next level, or null at the cap. */
  nextLevelXp: number | null;
  xpIntoLevel: number;
  /** XP between this level and the next (1 at the cap). */
  xpForLevelSpan: number;
  /** Level at which the next stage begins, or null at the final stage. */
  nextStageLevel: number | null;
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

export type WorldStatus = 'genesis' | 'awake' | 'sleeping' | 'resting' | 'quiet';
export type Weather = 'clear' | 'rain';

export interface PublicAct {
  activityKey?: string;
  type: string;
  label: string;
  place: PlaceId | null;
  startedAt: string;
  endsAt: string;
}

/** A fully timed act, persisted with the plan so a restart can resume mid-plan. */
export interface ResolvedAct {
  type: 'walk' | 'idle' | 'think' | 'sleep' | 'eat' | 'play' | 'tend' | 'paint' | 'write' | 'build' | 'fish' | 'forage' | 'dance' | 'use_creation';
  startMs: number;
  endMs: number;
  place: PlaceId | null;
  path?: Vec2[];
  thought?: string | null;
  label?: string;
  creationId?: number;
  creationVerb?: string;
  creationUses?: number;
  creationTitle?: string;
}

export interface MemoryStatsSummary {
  shortCount: number;
  shortCap: number;
  longCount: number;
  longCap: number;
}

/** The newest growth moment (a level or stage gained), for the clearing's celebration card. */
export interface GrowthCelebration {
  id: number;
  ts: string;
  level: number;
  stage: GrowthStage;
  stageLabel: string;
  stageChanged: boolean;
  fromLevel?: number;
  fromStageLabel?: string;
  xp?: number;
  summary: string;
}

export interface WorldSnapshot {
  siteName: string;
  ownerName: string;
  proposalsEnabled: boolean;
  /** Whether the eyes/vision sidecar is active for this clearing. */
  eyesEnabled?: boolean;
  slug?: string;
  apiBase?: string;
  deploymentMode?: 'single' | 'multi';
  isOwner?: boolean;
  visibility?: ClearingVisibility;
  biome?: BiomeId;
  paused?: boolean;
  creature: CreatureRecord | null;
  status: WorldStatus;
  mood: string | null;
  weather: Weather;
  worldTime: string;
  landscape?: { context: WeatherContext; sky: SkyState };
  landscapeTraces?: { eventKey: string; createdAt: string; kind: string; summary: string }[];
  watershed?: WatershedView;
  home?: HomeView;
  wonderPages?: WonderPage[];
  dreams?: { active: DreamScene | null; recent: DreamScene[] };
  pet?: PetState | null;
  market?: MarketView;
  village?: {
    chronicle: ChronicleEntry[];
    succession: SuccessionState;
    bankProtection: BankProtection;
    floods: FloodEventRecord[];
    traditions: TraditionRecord[];
    apprenticeships: ApprenticeshipRecord[];
    households: HouseholdRecord[];
  };
  skyAtlas?: SkyAtlasView;
  generations?: {
    lineages: ResidentLineage[];
    wishseeds: WishseedRecord[];
    mortalityPolicy: MortalityPolicy;
    echoes: WorldEcho[];
    laws: WorldLawsView;
  };
  pondLanterns?: PondLantern[];
  feelings?: ActiveFeeling[];
  landscapeFinds?: { eventKey: string; createdAt: string; ownerId: number | null; place: PlaceId; discoveredAt: string | null }[];
  timezone: string;
  watchers: number;
  position: Vec2 | null;
  place: PlaceId | null;
  act: PublicAct | null;
  lastThought: Thought | null;
  selfStory: string | null;
  /** The requesting visitor's own tie with the creature, when known (never other visitors'). */
  selfTie?: VisitorTie | null;
  selfBond?: SelfBond | null;
  beliefs: Belief[];
  notes: Note[];
  offerings: Offering[];
  /** Visitor wishes: every open wish (newest first), then a few recently fulfilled ones. */
  visitorRequests?: VisitorRequest[];
  responses: ResponseRecord[];
  journal: JournalEntry[];
  projects: Project[];
  artifacts: Artifact[];
  thoughts: Thought[];
  creations: Creation[];
  /** Ephemeral server-simulated projectiles (empty while idle). */
  entities?: WorldEntity[];
  creationEditPolicy?: CreationEditPolicy;
  creationEditors?: string[];
  liveAtelier: LiveAtelierState | null;
  growth: GrowthInfo | null;
  celebration?: GrowthCelebration | null;
  gaze: GazeFrame[];
  proposals: CoreProposal[];
  reactions?: Record<string, ReactionCounts>;
  activeBench?: BenchSession | null;
  benchPolicy?: BenchPolicy;
  handle?: string;
  neighbors?: NeighborRecord[];
  postcards?: PostcardRecord[];
  activeVisit?: VisitSession | null;
  recentVisits?: VisitSession[];
  worldState?: WorldState;
  worldFeatures?: WorldFeature[];
  expeditions?: ExpeditionRecord[];
  evolution?: EvolutionInfo;
  abilities?: CreatureAbility[];
  wardrobe?: WardrobeItem[];
  companions?: CompanionCreature[];
  memoryStats?: MemoryStatsSummary;
}

export interface VisitorWisp {
  id: string;
  name: string;
  color: string;
  x: number;
  z: number;
  yaw: number;
}

export type ServerMessage =
  | { type: 'snapshot'; data: WorldSnapshot }
  | { type: 'position'; data: Vec2 }
  | { type: 'act'; data: PublicAct | null }
  | { type: 'thought'; data: Thought }
  | { type: 'presence'; data: { count: number } }
  | { type: 'visitors'; data: VisitorWisp[] }
  /** Sent only to the connecting socket: its own wisp, so the client can tell itself apart. */
  | { type: 'wisp_self'; data: VisitorWisp }
  | { type: 'visitor_wave'; data: { id: string; name: string; x: number; z: number } }
  | { type: 'note'; data: Note }
  | { type: 'offering'; data: Offering }
  | { type: 'request'; data: VisitorRequest }
  | { type: 'atelier'; data: LiveAtelierState }
  | { type: 'nudge'; data: NudgeEvent }
  | { type: 'reactions'; data: { key: string; counts: ReactionCounts } }
  | { type: 'bench'; data: BenchSession | null }
  | { type: 'visit'; data: VisitSession | null }
  | { type: 'postcard'; data: PostcardRecord }
  | { type: 'entities'; data: WorldEntity[] }
  | { type: 'creation'; data: CreationLiveEvent }
  | { type: 'meta'; data: { status: WorldStatus; mood: string | null; weather: Weather } };

export interface NoteInput {
  name?: string;
  body: string;
  sketch?: SketchSpec | null;
}

export interface OfferingInput {
  name?: string;
  item: OfferingId;
  body?: string;
  dropX?: number;
  dropZ?: number;
  imageData?: string;
}

export type BrainUsage = { inputTokens: number; outputTokens: number };

// ---------------------------------------------------------------------------
// Multi-clearing, accounts & BYOK DTOs

export interface PublicUser {
  id: number;
  username: string;
  displayName: string;
  role: 'admin' | 'user';
  createdAt: string;
}

export interface ClearingSummary {
  slug: string;
  isFlagship: boolean;
  visibility: ClearingVisibility;
  biome?: BiomeId;
  directoryListed: boolean;
  paused: boolean;
  brainMode: 'live' | 'mock';
  provider: ProviderId;
  ownerUsername: string | null;
  ownerDisplayName: string;
  worldTz: string;
  watchers: number;
  status: WorldStatus;
  mood: string | null;
  actLabel: string | null;
  creatureName: string | null;
  creatureSpecies: string | null;
  palette: string[];
  growthStage: GrowthStage | null;
  growthLabel: string | null;
  createdAt: string;
  handle?: string;
  remote?: boolean;
  serverUrl?: string | null;
  viaRelay?: boolean;
  online?: boolean;
}

export type CreationEditPolicy = 'default' | 'everyone' | 'owner_only';

export interface ClearingSettingsPublic {
  slug: string;
  isFlagship: boolean;
  visibility: ClearingVisibility;
  biome?: BiomeId;
  directoryListed: boolean;
  ambientDiscoverable?: boolean;
  worldTz: string;
  brainMode: 'live' | 'mock';
  provider: ProviderId;
  providerBaseUrl: string;
  providerModel: string;
  hasApiKey: boolean;
  apiKeyLast4: string | null;
  thinkingEffort: 'low' | 'high' | 'max';
  maxCallsPerHour: number;
  maxCallsPerDay: number;
  maxTokensPerDay: number;
  benchTalkPolicy: BenchPolicy;
  paused: boolean;
  creationEditPolicy?: CreationEditPolicy;
  creationEditors?: string[];
  meshDailyAllowance?: number;
  publicKeyPem: string;
  createdAt: string;
}

export interface HatchInput {
  slug: string;
  biome?: BiomeId;
  worldTz?: string;
  visibility?: ClearingVisibility;
  directoryListed?: boolean;
  whisper?: string;
  inviteCode?: string;
  brainMode: 'live' | 'mock';
  provider?: ProviderId;
  providerBaseUrl?: string;
  providerModel?: string;
  apiKey?: string;
  thinkingEffort?: 'low' | 'high' | 'max';
  maxCallsPerHour?: number;
  maxCallsPerDay?: number;
  maxTokensPerDay?: number;
}

export interface ClearingSettingsPatch {
  visibility?: ClearingVisibility;
  biome?: BiomeId;
  directoryListed?: boolean;
  ambientDiscoverable?: boolean;
  worldTz?: string;
  brainMode?: 'live' | 'mock';
  provider?: ProviderId;
  providerBaseUrl?: string;
  providerModel?: string;
  apiKey?: string | null;
  thinkingEffort?: 'low' | 'high' | 'max';
  maxCallsPerHour?: number;
  maxCallsPerDay?: number;
  maxTokensPerDay?: number;
  benchTalkPolicy?: BenchPolicy;
  paused?: boolean;
  creationEditPolicy?: CreationEditPolicy;
  creationEditors?: string[];
  meshDailyAllowance?: number;
}

export interface ProviderTestInput {
  provider: ProviderId;
  baseUrl?: string;
  model?: string;
  apiKey?: string;
}

export interface ProviderTestResult {
  ok: boolean;
  message: string;
  model: string;
  latencyMs: number;
}

export interface ClearingExportBundle {
  version: 1;
  exportedAt: string;
  slug: string;
  worldTz: string;
  biome?: BiomeId;
  visibility: ClearingVisibility;
  directoryListed: boolean;
  ed25519PublicKey: string;
  ed25519PrivateKeyPem: string;
  sqliteBase64: string;
}

export interface FriendInviteRecord {
  id: number;
  code: string;
  inviterUserId: number;
  inviterClearingSlug: string | null;
  message: string;
  maxUses: number;
  usesCount: number;
  expiresAt: string;
  createdAt: string;
  inviteUrl: string;
  expired: boolean;
  exhausted: boolean;
}

export interface PublicInvitePreview {
  code: string;
  valid: boolean;
  reason?: 'not_found' | 'expired' | 'exhausted';
  inviterUsername: string;
  inviterDisplayName: string;
  message: string;
  expiresAt: string;
  remainingUses: number;
  clearing: {
    slug: string;
    handle: string;
    isFlagship: boolean;
    biome: BiomeId;
    creatureName: string | null;
    creatureSpecies: string | null;
    palette: string[];
    mood: string | null;
    actLabel: string | null;
    status: WorldStatus;
  } | null;
}

export interface FriendClearingStatus {
  slug: string;
  handle: string;
  isFlagship: boolean;
  visibility: ClearingVisibility;
  biome: BiomeId;
  paused: boolean;
  status: WorldStatus;
  mood: string | null;
  actLabel: string | null;
  watchers: number;
  inVisit: boolean;
  visitPeerName: string | null;
  creatureName: string | null;
  creatureSpecies: string | null;
  palette: string[];
  growthLabel: string | null;
}

export interface FriendEntry {
  userId: number;
  username: string;
  displayName: string;
  online: boolean;
  lastSeenAt: string | null;
  friendshipStatus: 'accepted' | 'pending_incoming' | 'pending_outgoing';
  since: string;
  clearings: FriendClearingStatus[];
}

export interface FriendsOverviewResponse {
  friends: FriendEntry[];
  incomingRequests: FriendEntry[];
  outgoingRequests: FriendEntry[];
  invites: FriendInviteRecord[];
}
