import type { BrainUsage, CreatureRecord, Weather } from '../../shared/types';
import type {
  Belief,
  BenchReplyResult,
  BenchTurn,
  CoreProposal,
  CoreProposalRequest,
  CompanionCreature,
  Creation,
  CreatureAbility,
  EvolutionInfo,
  ExpeditionRecord,
  GrowthInfo,
  JournalEntry,
  LibraryEntry,
  NeighborRecord,
  Note,
  NudgeEvent,
  Offering,
  PostcardRecord,
  Project,
  VisitorTie,
  VisitTurn,
  VisitTurnResult,
  WardrobeItem,
  WorldFeature,
  WorldState,
} from '../../shared/types';
import type { CreationKind } from '../../shared/catalog';
import type { MemoryRow, EventRow } from '../repo';

export interface BrainPrompts {
  system: string;
  user: string;
}

export interface WakeInput {
  siteName: string;
  ownerName: string;
  proposalsEnabled: boolean;
  timezone: string;
  nowIso: string;
  localTimeLabel: string;
  phase: 'night' | 'dawn' | 'morning' | 'afternoon' | 'dusk';
  weather: Weather;
  skyDescription?: string;
  /** Occasion note (hatch-day milestone, solstice) when today is one; otherwise undefined. */
  calendarNote?: string;
  watchers: number;
  place: string | null;
  mood: string | null;
  creature: CreatureRecord;
  selfStory: string | null;
  beliefs: Belief[];
  projects: Project[];
  activeProjects: Project[];
  unseenNotes: Note[];
  unseenOfferings: Offering[];
  memories: MemoryRow[];
  events: EventRow[];
  journal: JournalEntry[];
  maxActiveProjects: number;
  maxPlanSeconds: number;
  maxSleepSeconds: number;
  creations: Creation[];
  /** Total creations in the clearing, before the context list is capped/trimmed. */
  creationCount?: number;
  /** The resident's web windows (id/title/version), listed even when the creation list is trimmed. */
  webWindows?: { id: number; title: string; version: number }[];
  library: LibraryEntry[];
  growth: GrowthInfo | null;
  gazeFrames: { angle: string; caption: string; createdAt: string; filePath: string }[];
  coreProposals: CoreProposal[];
  unseenNudges?: NudgeEvent[];
  unseenRippleCount?: number;
  visitorTies?: VisitorTie[];
  reactionSummary?: string[];
  neighbors?: NeighborRecord[];
  unseenPostcards?: PostcardRecord[];
  worldState?: WorldState;
  worldFeatures?: WorldFeature[];
  expeditions?: ExpeditionRecord[];
  evolution?: EvolutionInfo;
  abilities?: CreatureAbility[];
  wardrobe?: WardrobeItem[];
  companions?: CompanionCreature[];
  nearbyFinds?: { eventKey: string; place: string }[];
  /** What the resident can perceive of the water, its parts and its open questions. */
  watershed?: string;
  /** The resident's home spots, their contents and keepsakes not yet placed. */
  home?: string;
  /** Sources of owned keepsakes not yet placed, for the mock. */
  looseKeepsakes?: string[];
  /** Furnishing kinds already made, for the mock. */
  homeKinds?: string[];
  /** Part ids the resident has installed, for the mock and validation hints. */
  partIds?: number[];
  /** What the resident notices of the clearing's pocket kite pet. */
  pet?: string | null;
  /** What the resident sees at the local market blanket and its own supplies. */
  market?: string;
  /** What independent companions are currently doing. */
  companionLives?: string;
  /** Village traditions, households, and bank protection state. */
  village?: string;
  /** Per-world handmade sky atlas observations and received clues. */
  skyAtlas?: string;
  /** Coexisting active feelings with subject and cause. */
  activeFeelings?: string;
  /** Unseen paper lanterns floated onto the pond by visitors while sleeping. */
  unseenLanterns?: Array<{ id: number; visitorName: string | null; message: string | null }>;
  /** Open visitor wishes, as a compact text block (newest first). */
  visitorRequests?: string;
}

export interface ReflectionInput {
  siteName: string;
  timezone: string;
  nowIso: string;
  creature: CreatureRecord;
  selfStory: string | null;
  beliefs: Belief[];
  memories: MemoryRow[];
  events: EventRow[];
  journal: JournalEntry[];
}

export interface BrainResult<T> {
  data: T;
  usage: BrainUsage;
  raw?: string;
}

export interface AtelierBuildInput {
  creatureName: string;
  species: string;
  palette: string[];
  action: 'create' | 'revise';
  kind: CreationKind;
  title: string;
  idea: string;
  accent: string;
  placeName: string;
  existing: {
    title: string;
    description: string;
    data: string;
    version: number;
    traits?: import('../../shared/interactive').CreationTrait[];
    parts?: import('../../shared/interactive').CreationParts;
    collider?: import('../../shared/interactive').CreationCollider | null;
  } | null;
}

export interface CoreProposalBuildInput {
  creatureName: string;
  species: string;
  ownerName?: string;
  request: CoreProposalRequest;
  source: { path: string; content: string }[];
  manifest?: string[];
}

export interface CoreProposalDraft {
  title: string;
  summary: string;
  file: string;
  content: string;
}

export interface BenchReplyInput {
  siteName: string;
  creature: CreatureRecord;
  mood: string | null;
  selfStory: string | null;
  beliefs: Belief[];
  visitorName: string | null;
  isCaretaker: boolean;
  history: BenchTurn[];
  message: string;
  turnNumber: number;
  maxTurns: number;
}

export interface VisitTurnInput {
  siteName: string;
  creature: CreatureRecord;
  mood: string | null;
  selfStory: string | null;
  beliefs: Belief[];
  role: 'host' | 'guest';
  peerName: string;
  peerHandle: string;
  peerSpecies: string;
  relationship: string;
  history: VisitTurn[];
  turnNumber: number;
  maxTurns: number;
}

export interface Brain {
  readonly mode: 'live' | 'mock';
  readonly model: string;
  genesis(): Promise<BrainResult<import('../../shared/types').Identity>>;
  wake(input: WakeInput, prompts: BrainPrompts): Promise<BrainResult<import('../../shared/types').WakeResponse>>;
  reflect(input: ReflectionInput, prompts: BrainPrompts): Promise<BrainResult<import('../../shared/types').ReflectionResponse>>;
  /** Build or revise an atelier creation, streaming raw content chunks when possible. */
  streamBuild?(input: AtelierBuildInput, onDelta: (delta: string) => void): Promise<BrainResult<string>>;
  /** Generate a real 3D mesh (GLB, base64) from a text idea. Present only when AI3D is configured. */
  generateMesh?(input: { prompt: string; title: string }): Promise<BrainResult<string>>;
  /** Draft a proposed full-file replacement for a core app file. Never applied automatically. */
  proposeCore?(input: CoreProposalBuildInput): Promise<BrainResult<CoreProposalDraft>>;
  /** Respond briefly while sitting at The Tea Bench with a visitor. */
  benchReply?(input: BenchReplyInput): Promise<BrainResult<BenchReplyResult>>;
  /** Speak one turn in a live creature-to-creature visit at The Waystone. */
  visitTurn?(input: VisitTurnInput): Promise<BrainResult<VisitTurnResult>>;
}
