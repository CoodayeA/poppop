import type { BrainUsage, CreatureRecord, Weather } from '../../shared/types';
import type { Belief, CoreProposal, CoreProposalRequest, Creation, GrowthInfo, JournalEntry, LibraryEntry, Note, Offering, Project } from '../../shared/types';
import type { CreationKind } from '../../shared/catalog';
import type { MemoryRow, EventRow } from '../repo';

export interface BrainPrompts {
  system: string;
  user: string;
}

export interface WakeInput {
  siteName: string;
  timezone: string;
  nowIso: string;
  localTimeLabel: string;
  phase: 'night' | 'dawn' | 'morning' | 'afternoon' | 'dusk';
  weather: Weather;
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
  library: LibraryEntry[];
  growth: GrowthInfo | null;
  gazeFrames: { angle: string; caption: string; createdAt: string; filePath: string }[];
  coreProposals: CoreProposal[];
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
  existing: { title: string; description: string; data: string; version: number } | null;
}

export interface CoreProposalBuildInput {
  creatureName: string;
  species: string;
  request: CoreProposalRequest;
  source: { path: string; content: string }[];
}

export interface CoreProposalDraft {
  title: string;
  summary: string;
  file: string;
  content: string;
}

export interface Brain {
  readonly mode: 'live' | 'mock';
  readonly model: string;
  genesis(): Promise<BrainResult<import('../../shared/types').Identity>>;
  wake(input: WakeInput, prompts: BrainPrompts): Promise<BrainResult<import('../../shared/types').WakeResponse>>;
  reflect(input: ReflectionInput, prompts: BrainPrompts): Promise<BrainResult<import('../../shared/types').ReflectionResponse>>;
  /** Build or revise an atelier creation, streaming raw content chunks when possible. */
  streamBuild?(input: AtelierBuildInput, onDelta: (delta: string) => void): Promise<BrainResult<string>>;
  /** Draft a proposed full-file replacement for a core app file. Never applied automatically. */
  proposeCore?(input: CoreProposalBuildInput): Promise<BrainResult<CoreProposalDraft>>;
}
