import { createHash, randomBytes } from 'node:crypto';
import { DateTime } from 'luxon';
import type { Config } from './config';
import type { Db } from './db';
import { transactional } from './db';
import { creationFootprintRadius, DEFAULT_FOOTPRINT_RADIUS, placeAnchoredCreation, relayoutCrowdedPlacements } from './placement';
import * as repo from './repo';
import { planRoad } from './roads';
import { BudgetGuard } from './budget';
import { RateLimiter } from './rate-limit';
import { Hub } from './hub';
import { Simulation, resolvePlan } from './sim';
import { currentLandscape, landscapeContext, listLandscapeFinds, listLandscapeTraces, settleLandscape } from './landscape';
import { settleActivity } from './activities';
import { applyDecorate, homeView } from './home';
import { addWonder, applyMake, describeWatershedForWake, listWonderPages, settleWatershed, watershedView } from './watershed';
import { applyDueDreamFragments, ensureDreamForSleep, getDreamView } from './dreams';
import { getClearingPet, settlePet } from './pet';
import { applyFounderTrade, marketView } from './market';
import { listCompanionStates, settleResidents } from './residents';
import { listChronicle } from './chronicle';
import { applyBankWork, getBankProtection, listFloodEvents, loadSuccession, settleVillageEcologyAndFloods } from './flood';
import { listApprenticeships, listHouseholds, listTraditions, recordPractice, settleVillageCulture } from './culture';
import { applyLocalSkyAction, skyAtlasView } from './other-skies';
import { ensureAllResidentLineages, listLineages, listWishseeds } from './lineage';
import { getMortalityPolicy, listEchoes } from './lifecycle';
import { applyLawRevision, worldLawsView } from './world-laws';
import { launchPondLantern as persistPondLantern, listActivePondLanterns, listUnseenPondLanterns, markPondLanternsSeen, type PondLantern } from './pond-lanterns';
import { listActiveFeelings } from './emotions';
import { synthesizePrompt3D } from '../shared/prompt-3d';
import {
  creationVerbs,
  defaultStateForTraits,
  hasPlayableTraits,
  isLauncherTrait,
  primaryVerbFor,
  syncStateWithTraits,
  traitSummary,
  type CreationCollider,
  type CreationLiveEvent,
  type CreationParts,
  type CreationTrait,
  type WorldEntity,
} from '../shared/interactive';
import {
  createCreationWorld,
  creationWorldPosition,
  parseCollider,
  parseParts,
  parseTraits,
  resolveCreationBehavior,
  type CreationWorld,
  type InteractionResult,
} from './creation-runtime';
import { describeSky, legacyWeather, MAX_LANDSCAPE_CATCHUP_MS } from '../shared/world-clock';
import { pondSpeciesAt } from '../shared/pond';
import { bondForInteractions } from '../shared/bonds';
import { resumePausedPlan } from './continuity';
import { assembleReflectionContext, assembleWakeContext, localMoment } from './brain/context';
import { createBrain } from './brain/index';
import type { Brain } from './brain/types';
import type { ResolvedProviderConfig } from './brain/providers';
import { BrainValidationError, errorMessage } from './brain/errors';
import { LlmError } from './brain/llm';
import { FALLBACK_IDENTITY, fallbackWakeResponse } from './brain/fallback';
import { normalizePalette } from './brain/schema';
import { renderPainting } from './painting';
import { HttpError } from './errors';
import { awardSkills, getGrowthInfo, getLatestGrowthCelebration, normalizeSkills, totalSkillXp } from './growth';
import { canUseAction, computeEvolutionInfo, recordEvolution } from './evolution';
import { AtelierRunner } from './runners/atelier-runner';
import { ProposalRunner } from './runners/proposal-runner';
import { ResearchRunner } from './runners/research-runner';
import { GazeRunner } from './runners/gaze-runner';
import type { RunnerDeps } from './runners/types';
import {
  BENCH_MAX_TURNS,
  BENCH_TIMEOUT_MS,
  MAX_COMPANIONS,
  MAX_LAND_RADIUS,
  MAX_NOTE_LENGTH,
  MAX_OFFERING_MESSAGE,
  MAX_OPEN_WISHES,
  MAX_OPEN_WISHES_PER_VISITOR,
  MAX_WISH_MESSAGE,
  VISITOR_WISHES,
  VISITOR_WISH_KINDS,
  type VisitorWishKind,
  MAX_VISITOR_NAME,
  MAX_WORLD_FEATURES,
  MAX_ACTIVE_CREATIONS,
  MAX_CREATION_OFFSET,
  MAX_WORLD_COORD,
  MAX_WORLD_Y,
  MIN_LAND_RADIUS,
  MIN_WORLD_Y,
  NUDGE_REQUEST_ID_PATTERN,
  OFFERINGS,
  PLACES,
  type BenchPolicy,
  type BiomeId,
  type ClearingVisibility,
  type EvolutionEpoch,
  type NudgeKind,
  type OfferingId,
  type PlaceId,
  type ReactionKind,
  type SkillId,
} from '../shared/catalog';
import type {
  ActorCard,
  BenchSession,
  BenchTurn,
  BodySpec,
  Creation,
  CreationAnchor,
  CreationEditPolicy,
  ObjectCreationSpec,
  BrainUsage,
  CreatureRecord,
  Identity,
  JournalEntry,
  LibraryEntry,
  LiveAtelierState,
  Note,
  NoteInput,
  NudgeEvent,
  Offering,
  VisitorRequest,
  OfferingInput,
  OutfitSpec,
  RawAct,
  ReactionCounts,
  ResolvedAct,
  SelfEvolveRequest,
  SocialRequest,
  Thought,
  VisitTurn,
  VisitTurnResult,
  WakeResponse,
  Weather,
  WorldEditRequest,
  SelfBond,
  WorldSnapshot,
  WorldStatus,
} from '../shared/types';

const TICK_MS = 250;
const LAZY_PLAN_POLL_MS = 5_000;
const REFLECTION_MIN_WAKES = 8;
const REFLECTION_MIN_MS = 6 * 3600 * 1000;
const REFLECTION_ATTEMPT_GAP_MS = 30 * 60 * 1000;
const PRUNE_INTERVAL_MS = 24 * 3600 * 1000;

export interface RuntimeOptions {
  slug?: string;
  handle?: string;
  apiBase?: string;
  isFlagship?: boolean;
  deploymentMode?: 'single' | 'multi';
  visibility?: ClearingVisibility;
  biome?: BiomeId;
  benchPolicy?: BenchPolicy;
  benchCooldownMs?: number;
  paused?: boolean;
  ambientDiscoverable?: boolean;
  creationEditPolicy?: CreationEditPolicy;
  creationEditors?: string[];
  lazyTick?: boolean;
  providerConfig?: ResolvedProviderConfig;
  genesisWhisper?: string | null;
  eyesPathPrefix?: string;
  onSocialAction?: (fromSlug: string, social: SocialRequest) => Promise<void>;
  onGenesisComplete?: (slug: string) => void;
  onGiftOutfit?: (fromSlug: string, toHandle: string, outfit: OutfitSpec, note?: string) => Promise<void>;
  testEpochFloor?: EvolutionEpoch;
}

interface CommitInput {
  response: WakeResponse;
  trigger: string;
  kind: 'wake' | 'fallback';
  model: string;
  usage: BrainUsage;
  now: Date;
  markSeenNoteIds: number[];
  markSeenOfferingIds: number[];
  markSeenNudgeIds: number[];
  rippleBatch?: repo.RippleBatch;
  markSeenPostcardIds: number[];
  selectedMemoryIds: number[];
  seenGazeFrameIds: number[];
}

interface CommitResult {
  planId: number;
  resolved: ResolvedAct[];
  mood: string;
}

export interface CreationAccess {
  actorKey: string;
  actorName: string;
  source?: string;
  isOwner?: boolean;
  isPop?: boolean;
}

export interface CreateCreationInput {
  prompt: string;
  title?: string;
  description?: string;
  accent?: string;
  place?: PlaceId;
  offsetX?: number;
  offsetY?: number;
  offsetZ?: number;
  worldX?: number;
  worldY?: number;
  worldZ?: number;
  spec?: ObjectCreationSpec | null;
  traits?: unknown;
  parts?: unknown;
  collider?: unknown;
  source?: string;
}

/** Wrap a yaw into (-PI, PI], rounded to 3 decimals; non-finite -> undefined. */
export function normalizeYaw(yaw: number | undefined): number | undefined {
  if (typeof yaw !== 'number' || !Number.isFinite(yaw)) return undefined;
  const turn = Math.PI * 2;
  let wrapped = yaw - turn * Math.floor(yaw / turn);
  if (wrapped > Math.PI) wrapped -= turn;
  const rounded = Math.round(wrapped * 1000) / 1000;
  if (rounded <= -Math.PI) return Math.round((rounded + turn) * 1000) / 1000;
  return rounded === 0 ? 0 : rounded;
}

export interface EditCreationInput {
  title?: string;
  description?: string;
  accent?: string;
  anchor?: {
    place?: PlaceId;
    offsetX?: number;
    offsetY?: number;
    offsetZ?: number;
    freeCoords?: boolean;
    yaw?: number;
  };
  /** Direct world-coordinate shorthand (sets freeCoords). */
  worldX?: number;
  worldY?: number;
  worldZ?: number;
  /** Facing in radians; wins over anchor.yaw. Alone, it turns the creation without moving it. */
  yaw?: number;
  spec?: ObjectCreationSpec;
  traits?: unknown;
  parts?: unknown;
  collider?: unknown;
}

interface PopPlayState {
  key: string;
  planId: number;
  index: number;
  creationId: number;
  title: string;
  verb: string;
  uses: number;
  shots: number;
  hits: number;
  points: number;
  lines: string[];
  targets: Set<string>;
}

function addAward(awards: Partial<Record<SkillId, number>>, skill: SkillId, amount: number): void {
  awards[skill] = (awards[skill] ?? 0) + amount;
}

function computeSkillAwards(response: WakeResponse, acts: ResolvedAct[]): Partial<Record<SkillId, number>> {
  const awards: Partial<Record<SkillId, number>> = {};
  addAward(awards, 'noticing', 1);
  for (const act of acts) {
    switch (act.type) {
      case 'idle':
      case 'think':
        addAward(awards, 'noticing', 1);
        break;
      case 'eat':
      case 'play':
        addAward(awards, 'nature', 1);
        break;
      case 'tend':
        addAward(awards, 'nature', 2);
        break;
      case 'paint':
        addAward(awards, 'expression', 4);
        break;
      case 'write':
        addAward(awards, 'expression', 3);
        break;
      case 'build':
        addAward(awards, 'making', 4);
        break;
      case 'use_creation':
        addAward(awards, 'making', 2);
        addAward(awards, 'noticing', 1);
        break;
      default:
        break;
    }
  }
  if (response.journal) addAward(awards, 'expression', 2);
  if (response.project?.action === 'start') addAward(awards, 'making', 2);
  return awards;
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** A visitor may leave one new wish every ten minutes. */
const WISH_COOLDOWN_MS = 10 * 60_000;

function sanitizeText(input: string, max: number): string {
  return input
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, max)
    .trim();
}

function withArticle(word: string): string {
  return `${/^[aeiou]/i.test(word.trim()) ? 'an' : 'a'} ${word}`;
}

function joinTraits(traits: string[]): string {
  if (traits.length <= 1) return traits.join('');
  return `${traits.slice(0, -1).join(', ')}, and ${traits[traits.length - 1]}`;
}

/** A first, faithful self-story built from the identity the creature chose at genesis. */
function sentenceFrom(text: string, fallbackPrefix: string): string {
  const clean = text.trim().replace(/[.!?]+$/, '');
  if (!clean) return '';
  const sentence = /^i\b/i.test(clean) ? clean.charAt(0).toUpperCase() + clean.slice(1) : `${fallbackPrefix} ${clean}`;
  return `${sentence}.`;
}

export function initialSelfStory(identity: Identity): string {
  return [
    `I am ${identity.name}, ${withArticle(identity.species)}.`,
    identity.birth_note.trim(),
    `I am ${joinTraits(identity.traits)}.`,
    sentenceFrom(identity.longing, 'I long'),
    sentenceFrom(identity.fear, 'I fear'),
  ]
    .filter(Boolean)
    .join(' ');
}

function isBrainInstance(value: unknown): value is Brain {
  return Boolean(value && typeof value === 'object' && 'wake' in value && 'genesis' in value);
}

export class Runtime {
  config: Config;
  brain: Brain;
  readonly slug: string;
  readonly handle: string;
  readonly apiBase: string;
  readonly isFlagship: boolean;
  readonly deploymentMode: 'single' | 'multi';
  private visibility: ClearingVisibility;
  private biome: BiomeId;
  private benchPolicy: BenchPolicy;
  private creationEditPolicy: CreationEditPolicy;
  private creationEditors: string[];
  private readonly benchCooldownMs: number;
  private paused: boolean;
  private pauseVersion = 0;
  private readonly lazyTick: boolean;
  private readonly onSocialAction?: (fromSlug: string, social: SocialRequest) => Promise<void>;
  private readonly onGenesisComplete?: (slug: string) => void;
  private readonly onGiftOutfit?: (fromSlug: string, toHandle: string, outfit: OutfitSpec, note?: string) => Promise<void>;
  private readonly testEpochFloor?: EvolutionEpoch;
  private readonly nudgeHits = new Map<string, number>();

  private budget: BudgetGuard;
  private readonly limiter = new RateLimiter();
  private readonly sim: Simulation;
  private readonly creationWorld: CreationWorld;
  private readonly popPlays = new Map<string, PopPlayState>();
  private readonly popShotTimers = new Set<NodeJS.Timeout>();
  private lastPopBonkAt = 0;
  private readonly atelierRunner: AtelierRunner;
  private readonly proposalRunner: ProposalRunner;
  private readonly researchRunner: ResearchRunner;
  private readonly gazeRunner: GazeRunner;

  private status: Exclude<WorldStatus, 'sleeping'> = 'awake';
  private lastBroadcastStatus: WorldStatus = 'awake';
  private weather: Weather = 'clear';
  private ambientDiscoverable = false;
  private started = false;
  private busy = false;
  private landscapeSnapshotQueued = false;
  private genesisInFlight = false;
  private failureCount = 0;
  private lastWakeStartedAt = 0;
  private lastReflectAttemptAt = 0;
  private ipSaltCache: string | null = null;

  private tickTimer: NodeJS.Timeout | null = null;
  private lazyPlanTimer: NodeJS.Timeout | null = null;
  private weatherTimer: NodeJS.Timeout | null = null;
  private wakeTimer: NodeJS.Timeout | null = null;
  private budgetTimer: NodeJS.Timeout | null = null;
  private genesisRetryTimer: NodeJS.Timeout | null = null;
  private gazeTimer: NodeJS.Timeout | null = null;
  private gazeBootTimer: NodeJS.Timeout | null = null;
  private proposalPollTimer: NodeJS.Timeout | null = null;
  private pruneTimer: NodeJS.Timeout | null = null;

  constructor(
    config: Config,
    readonly db: Db,
    readonly hub: Hub,
    brainOrOptions?: Brain | RuntimeOptions,
    maybeOptions?: RuntimeOptions,
  ) {
    const explicitBrain = isBrainInstance(brainOrOptions) ? brainOrOptions : undefined;
    const opts = (isBrainInstance(brainOrOptions) ? maybeOptions : brainOrOptions) ?? {};

    this.config = config;
    this.slug = opts.slug ?? 'home';
    this.handle = opts.handle ?? this.slug;
    this.apiBase = opts.apiBase ?? '/api';
    this.isFlagship = opts.isFlagship ?? true;
    this.deploymentMode = opts.deploymentMode ?? config.deploymentMode;
    this.visibility = opts.visibility ?? 'public';
    this.biome = opts.biome ?? 'meadow';
    this.ambientDiscoverable = opts.ambientDiscoverable ?? false;
    this.benchPolicy = opts.benchPolicy ?? 'everyone';
    this.creationEditPolicy = opts.creationEditPolicy ?? 'default';
    this.creationEditors = opts.creationEditors ?? [];
    this.benchCooldownMs = opts.benchCooldownMs ?? 5 * 60 * 1000;
    this.paused = opts.paused ?? false;
    this.lazyTick = opts.lazyTick ?? false;
    this.onSocialAction = opts.onSocialAction;
    this.onGenesisComplete = opts.onGenesisComplete;
    this.onGiftOutfit = opts.onGiftOutfit;
    this.testEpochFloor = opts.testEpochFloor;

    this.brain = explicitBrain ?? createBrain(config, opts.providerConfig, opts.genesisWhisper);
    this.budget = new BudgetGuard(db, config);
    this.sim = new Simulation({
      onActComplete: (act, planId, index, nowMs) => this.completeActivity(act, planId, index, nowMs),
      onActChange: (act) => {
        this.hub.broadcast({ type: 'act', data: act });
        if (this.getStatus() !== this.lastBroadcastStatus) this.broadcastMeta();
      },
      onThought: ({ body, planId }) => {
        const thought = repo.addThought(this.db, { body, planId });
        this.hub.broadcast({ type: 'thought', data: thought });
      },
      onPosition: (position) => {
        this.hub.broadcast({ type: 'position', data: position });
      },
      onPlanFinished: () => {
        this.queueWake('plan_end');
      },
      onActStart: (act, planId, index, nowMs) => {
        if (act.type === 'use_creation') this.startPopPopPlay(act, planId, index, nowMs);
      },
    });
    this.creationWorld = createCreationWorld({
      db: this.db,
      landRadius: () => repo.getWorldState(this.db).landRadius,
      getPopPosition: () => {
        if (!repo.getCreature(this.db)) return null;
        const status = this.getStatus();
        if (status === 'sleeping' || status === 'genesis') return null;
        return this.sim.getPosition();
      },
      broadcastLive: (event: CreationLiveEvent) => this.hub.broadcast({ type: 'creation', data: event }),
      broadcastEntities: (entities: WorldEntity[]) => this.hub.broadcast({ type: 'entities', data: entities }),
      onPopHit: (hit) => this.handlePopHit(hit),
      onPopPlayHit: (playId, hit) => this.handlePopPlayHit(playId, hit),
      log: (...args) => this.log(...args),
    });

    const self = this;
    const runnerDeps: RunnerDeps = {
      get config() {
        return self.config;
      },
      get db() {
        return self.db;
      },
      get brain() {
        return self.brain;
      },
      get budget() {
        return self.budget;
      },
      recordUsage: (kind, usage, now) => this.recordUsage(kind, usage, now),
      recordErrorUsage: (kind, error, now) => this.recordErrorUsage(kind, error, now),
      broadcastSnapshot: () => this.broadcastSnapshot(),
      broadcastAtelier: (state) => this.broadcastAtelier(state),
      captureGaze: () => this.gazeRunner.capture(),
      log: (...args) => this.log(...args),
      warn: (...args) => this.warn(...args),
    };
    this.atelierRunner = new AtelierRunner(runnerDeps);
    this.proposalRunner = new ProposalRunner(runnerDeps);
    this.researchRunner = new ResearchRunner(runnerDeps);
    this.gazeRunner = new GazeRunner(runnerDeps, opts.eyesPathPrefix ?? '');
  }

  // -------------------------------------------------------------------------
  // live reconfiguration (used by multi-clearing settings updates)

  reconfigure(params: {
    configPatch?: Partial<Config>;
    providerConfig?: ResolvedProviderConfig;
    visibility?: ClearingVisibility;
    biome?: BiomeId;
    benchPolicy?: BenchPolicy;
    paused?: boolean;
    ambientDiscoverable?: boolean;
    creationEditPolicy?: CreationEditPolicy;
    creationEditors?: string[];
  }): void {
    if (params.configPatch) {
      this.config = { ...this.config, ...params.configPatch };
      this.budget = new BudgetGuard(this.db, this.config);
    }
    if (params.providerConfig) {
      this.brain = createBrain(this.config, params.providerConfig);
    }
    if (params.visibility) {
      this.visibility = params.visibility;
    }
    if (params.biome) {
      this.biome = params.biome;
    }
    if (params.benchPolicy) {
      this.benchPolicy = params.benchPolicy;
    }
    if (typeof params.ambientDiscoverable === 'boolean') {
      this.ambientDiscoverable = params.ambientDiscoverable;
    }
    if (params.creationEditPolicy) this.creationEditPolicy = params.creationEditPolicy;
    if (params.creationEditors) this.creationEditors = [...params.creationEditors];
    if (typeof params.paused === 'boolean') {
      this.setPaused(params.paused);
    } else {
      this.broadcastSnapshot();
      this.broadcastMeta();
    }
  }

  setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    const now = new Date();
    if (paused) {
      this.sim.tick(now);
      this.ensureWeather(now, false);
      repo.setMeta(this.db, 'administrative_paused_at', String(now.getTime()));
      this.pauseVersion += 1;
    }
    this.paused = paused;
    if (paused) {
      if (this.wakeTimer) {
        clearTimeout(this.wakeTimer);
        this.wakeTimer = null;
      }
      if (repo.getCreature(this.db)) this.status = 'resting';
      this.broadcastMeta();
      this.broadcastSnapshot();
      return;
    }
    const resumed = resumePausedPlan(this.db, now.getTime());
    if (repo.getCreature(this.db)) {
      this.status = 'awake';
      if (resumed?.resolved) this.sim.activatePlan(resumed.id, resumed.resolved, now);
      this.ensureWeather(now, false);
      if (this.getStatus() !== this.lastBroadcastStatus) this.broadcastMeta();
      this.broadcastSnapshot();
      if (!this.sim.isActive()) this.queueWake('resume');
    } else {
      this.ensureWeather(now, false);
      this.broadcastSnapshot();
      if (this.started && !this.genesisInFlight) void this.runGenesis();
    }
  }

  isPaused(): boolean {
    return this.paused;
  }

  getVisibility(): ClearingVisibility {
    return this.visibility;
  }

  // -------------------------------------------------------------------------
  // lifecycle

  start(): void {
    if (this.started) return;
    this.started = true;
    this.relayoutCrowdedCreations();

    const now = new Date();
    if (this.paused && repo.getMeta(this.db, 'administrative_paused_at') === null) {
      repo.setMeta(this.db, 'administrative_paused_at', String(now.getTime()));
    }
    if (!this.paused && repo.getMeta(this.db, 'administrative_paused_at') !== null) resumePausedPlan(this.db, now.getTime());

    this.tickTimer = setInterval(() => {
      if (!this.paused && (!this.lazyTick || this.hub.count() > 0)) {
        this.sim.tick(new Date());
      }
    }, TICK_MS);

    if (this.lazyTick) {
      this.lazyPlanTimer = setInterval(() => {
        if (!this.paused && this.hub.count() === 0) {
          this.sim.tick(new Date());
        }
      }, LAZY_PLAN_POLL_MS);
    }

    this.weatherTimer = setInterval(() => {
      this.ensureWeather(new Date(), true);
    }, 60_000);
    this.pruneTimer = setInterval(() => {
      try {
        repo.pruneHistory(this.db);
      } catch (error) {
        this.warn('history prune failed:', errorMessage(error));
      }
    }, PRUNE_INTERVAL_MS);

    if (this.gazeRunner.isEnabled()) {
      // Stagger first captures across clearings so a restart doesn't stampede the eyes sidecar.
      let slugHash = 0;
      for (const ch of this.slug) slugHash = (slugHash * 31 + ch.charCodeAt(0)) >>> 0;
      const bootDelayMs = 6_000 + (slugHash % 45) * 1_000;
      this.gazeBootTimer = setTimeout(() => void this.gazeRunner.capture(), bootDelayMs);
      this.gazeTimer = setInterval(
        () => void this.gazeRunner.capture(),
        Math.max(30, this.config.gazeMinIntervalSeconds) * 1000,
      );
    }

    if (this.config.proposalTestsEnabled && this.config.proposalsEnabled) {
      this.proposalPollTimer = setInterval(() => this.proposalRunner.pollResults(), 5_000);
      this.proposalRunner.pollResults();
    }

    const simulationNow = this.paused ? new Date(Number(repo.getMeta(this.db, 'administrative_paused_at') ?? now.getTime())) : now;
    const creature = repo.getCreature(this.db);
    if (!creature) {
      this.ensureWeather(now, false, simulationNow);
      this.status = 'genesis';
      this.sim.setRestingPlace('hollow');
      this.broadcastMeta();
      if (!this.paused) void this.runGenesis();
      return;
    }

    this.backfillLegacySkills(creature);
    repo.pruneHistory(this.db);

    this.status = this.paused ? 'resting' : 'awake';
    const active = repo.getActivePlan(this.db, simulationNow.toISOString());
    if (active && active.resolved && active.resolved.length > 0) {
      this.sim.activatePlan(active.id, active.resolved, simulationNow);
    } else {
      const latest = repo.getLatestPlan(this.db);
      const nowMs = simulationNow.getTime();
      (latest?.resolved ?? [])
        .map((act, index) => ({ act, index }))
        .filter(({ act }) => act.endMs <= nowMs && act.endMs >= nowMs - MAX_LANDSCAPE_CATCHUP_MS)
        .sort((a, b) => a.act.endMs - b.act.endMs)
        .forEach(({ act, index }) => this.completeActivity(act, latest!.id, index, nowMs));
      const lastAct = latest?.resolved?.[latest.resolved.length - 1];
      const place = (lastAct?.place ?? creature.favoritePlace) as PlaceId;
      this.sim.setRestingPlace(place);
      if (!this.paused) this.queueWake('startup');
    }
    this.ensureWeather(now, false, simulationNow);
  }

  stop(): void {
    this.started = false;
    for (const timer of [
      this.tickTimer,
      this.lazyPlanTimer,
      this.weatherTimer,
      this.wakeTimer,
      this.budgetTimer,
      this.genesisRetryTimer,
      this.gazeTimer,
      this.gazeBootTimer,
      this.proposalPollTimer,
      this.pruneTimer,
    ]) {
      if (timer) clearTimeout(timer);
    }
    this.tickTimer = null;
    this.lazyPlanTimer = null;
    this.weatherTimer = null;
    this.wakeTimer = null;
    this.budgetTimer = null;
    this.genesisRetryTimer = null;
    this.gazeTimer = null;
    this.gazeBootTimer = null;
    this.proposalPollTimer = null;
    this.pruneTimer = null;
    for (const timer of this.popShotTimers) clearTimeout(timer);
    this.popShotTimers.clear();
    this.popPlays.clear();
    this.creationWorld.stop();
    this.atelierRunner.stop();
    void this.gazeRunner.close();
  }

  getStatus(): WorldStatus {
    if (this.status !== 'genesis' && this.status !== 'resting' && this.sim.getCurrentAct()?.type === 'sleep') {
      return 'sleeping';
    }
    return this.status;
  }

  // -------------------------------------------------------------------------
  // Dev/agent control surface (routes are gated by DEV_API_ENABLED in server.ts)

  devState(): {
    slug: string;
    status: WorldStatus;
    brain: { mode: string; model: string };
    watchers: number;
    creature: { name: string; species: string } | null;
    counts: { notes: number; offerings: number; journal: number; creations: number; worldFeatures: number; companions: number; entities: number; playableCreations: number };
    usage: { callsToday: number; tokensToday: number; callsLastHour: number };
  } {
    const snap = this.getSnapshot();
    return {
      slug: this.slug,
      status: this.getStatus(),
      brain: { mode: this.brain.mode, model: this.brain.model },
      watchers: snap.watchers,
      creature: snap.creature ? { name: snap.creature.name, species: snap.creature.species } : null,
      counts: {
        notes: snap.notes.length,
        offerings: snap.offerings.length,
        journal: snap.journal.length,
        creations: snap.creations.length,
        worldFeatures: snap.worldFeatures?.length ?? 0,
        companions: snap.companions?.length ?? 0,
        entities: snap.entities?.length ?? 0,
        playableCreations: snap.creations.filter((c) => hasPlayableTraits(c.traits ?? [])).length,
      },
      usage: this.budget.summary(),
    };
  }

  devTriggerWake(): boolean {
    if (!this.started || this.paused) return false;
    this.queueWake('dev');
    return true;
  }

  async devCaptureGaze(): Promise<void> {
    await this.gazeRunner.capture();
  }

  /**
   * Commits an externally-authored wake response through the exact same validation-adjacent
   * commit path as a real wake (epoch gates, project rules, sim activation). Caller (the dev
   * route) must have parsed the payload with wakeResponseSchema. No LLM usage is recorded.
   */
  devInjectWake(response: WakeResponse): { planId: number; mood: string } {
    if (this.busy || this.genesisInFlight) {
      throw new HttpError(409, 'wake_in_flight', 'A wake is already in flight; try again in a moment.');
    }
    if (this.paused) {
      throw new HttpError(409, 'clearing_paused', 'The clearing is paused; unpause it before injecting a wake.');
    }
    if (!repo.getCreature(this.db)) {
      throw new HttpError(409, 'no_creature', 'No creature exists yet (genesis has not completed).');
    }
    const now = new Date();
    const committed = this.commitResponse({
      response,
      trigger: 'dev-inject',
      kind: 'fallback',
      model: 'dev-api',
      usage: { inputTokens: 0, outputTokens: 0 },
      now,
      markSeenNoteIds: [],
      markSeenOfferingIds: [],
      markSeenNudgeIds: [],
      markSeenPostcardIds: [],
      selectedMemoryIds: [],
      seenGazeFrameIds: [],
    });
    this.sim.activatePlan(committed.planId, committed.resolved, now);
    this.broadcastSnapshot();
    return { planId: committed.planId, mood: committed.mood };
  }

  private log(...args: unknown[]): void {
    console.log(`[poppop:${this.slug}]`, ...args);
  }

  warn(...args: unknown[]): void {
    console.warn(`[poppop:${this.slug}]`, ...args);
  }

  hashActorIp(ip: string): string {
    return this.hashIp(ip);
  }

  private hashIp(ip: string): string {
    if (!this.ipSaltCache) {
      let salt = repo.getMeta(this.db, 'ip_hash_salt');
      if (!salt) {
        salt = randomBytes(32).toString('hex');
        repo.setMeta(this.db, 'ip_hash_salt', salt);
      }
      this.ipSaltCache = salt;
    }
    return createHash('sha256').update(`${this.ipSaltCache}:${ip}`).digest('hex').slice(0, 32);
  }

  /** One-time tidy on boot: spread out anchored creations whose footprints overlap. Idempotent. */
  private relayoutCrowdedCreations(): void {
    try {
      const { moved } = relayoutCrowdedPlacements(this.db, { landRadius: repo.getWorldState(this.db).landRadius });
      if (moved > 0) this.log(`relayout: moved ${moved} crowded creations`);
    } catch (error) {
      this.warn('relayout failed:', errorMessage(error));
    }
  }

  private backfillLegacySkills(creature: CreatureRecord): void {
    const current = normalizeSkills(repo.getCreatureSkills(this.db));
    if (totalSkillXp(current) > 0) return;
    const rows = this.db
      .prepare('SELECT kind, COUNT(*) AS count FROM events GROUP BY kind')
      .all() as { kind: string; count: number }[];
    const counts = new Map(rows.map((row) => [row.kind, row.count]));
    const award: Partial<Record<SkillId, number>> = {
      noticing: counts.get('wake') ?? 0,
      expression: 3 * (counts.get('journal') ?? 0) + (counts.get('reply') ?? 0),
      making: 3 * (counts.get('project') ?? 0),
      learning: counts.get('note') ?? 0,
      nature: counts.get('offering') ?? 0,
    };
    if (totalSkillXp(normalizeSkills(award)) === 0) return;
    const events: { kind: string; summary: string; data?: unknown }[] = [];
    const result = awardSkills(this.db, creature, award, new Date().toISOString(), events);
    for (const event of events) {
      repo.addEvent(this.db, { ...event, source: 'system', ts: new Date().toISOString() });
    }
    this.log(`growth backfilled from history: ${result.totalXp} xp, ${result.stage}`);
  }

  // -------------------------------------------------------------------------
  // weather

  private completeActivity(act: ResolvedAct, planId: number, index: number, catchUpNowMs: number): void {
    if (act.type === 'use_creation') this.completePopPopPlay(act, planId, index, catchUpNowMs);
    const context = landscapeContext(this.db, this.slug, this.biome, this.config.worldTz);
    const landscapeChanged = settleLandscape(this.db, context, act.endMs, catchUpNowMs - MAX_LANDSCAPE_CATCHUP_MS);
    const { findChanged, grew } = settleActivity(this.db, context, act, planId, index);
    // A level-up from an activity should reach watchers promptly so the celebration plays.
    if ((!landscapeChanged && !findChanged && !grew) || this.landscapeSnapshotQueued) return;
    this.landscapeSnapshotQueued = true;
    // The completion hook runs before Simulation installs the next act.
    queueMicrotask(() => {
      if (!this.landscapeSnapshotQueued) return;
      this.landscapeSnapshotQueued = false;
      if (this.started) this.hub.broadcast({ type: 'snapshot', data: this.buildSnapshot({}, new Date()) });
    });
  }

  private ensureSleepDream(nowMs: number, seed: number): void {
    const act = this.sim.getCurrentAct();
    if (!act || act.type !== 'sleep') return;
    const latest = repo.getLatestPlan(this.db);
    if (!latest) return;
    const creature = repo.getCreature(this.db);
    const prevDreamId =
      (this.db.prepare('SELECT id FROM dreams ORDER BY id DESC LIMIT 1').get() as { id: number } | undefined)?.id ?? null;
    const dream = ensureDreamForSleep(this.db, {
      seed,
      planId: latest.id,
      actStartMs: Date.parse(act.startedAt),
      actEndMs: Date.parse(act.endsAt),
      place: act.place ?? this.sim.getPlace(),
      mood: repo.getMood(this.db),
      creaturePalette: creature?.palette,
      nowMs,
    });
    // Consolidate up to 2 standout short-term Echoes into long-term Roots once per new sleep dream
    if (dream && prevDreamId !== dream.id) {
      repo.consolidateSleepMemories(this.db, new Date(nowMs).toISOString(), 2);
    }
  }

  private ensureWeather(now: Date, broadcast: boolean, settleThrough = this.paused ? null : now): void {
    const landscape = currentLandscape(this.db, this.slug, this.biome, this.config.worldTz, now.getTime());
    const landscapeChanged = settleThrough !== null && settleLandscape(this.db, landscape.context, settleThrough.getTime());
    const waterChanged = settleThrough !== null && settleWatershed(this.db, landscape.context, settleThrough.getTime());
    let lifeChanged = false;
    if (settleThrough !== null) {
      const ms = settleThrough.getTime();
      if (settleResidents(this.db, landscape.context, ms)) lifeChanged = true;
      const nearby: Array<{ key: string; place: PlaceId; calm: boolean }> = [];
      const founderPlace = this.sim.getPlace();
      if (founderPlace) {
        const actType = this.sim.getCurrentAct()?.type;
        nearby.push({ key: 'founder', place: founderPlace, calm: actType !== 'walk' && actType !== 'dance' });
      }
      for (const st of listCompanionStates(this.db).values()) {
        nearby.push({ key: `companion:${st.companionId}`, place: st.place, calm: st.errand.kind !== 'deliver' });
      }
      settlePet(this.db, landscape.context, ms, nearby);
      ensureAllResidentLineages(this.db, landscape.context.seed);
      if (settleVillageEcologyAndFloods(this.db, landscape.context, ms)) lifeChanged = true;
      if (settleVillageCulture(this.db, ms, this.sim.getCurrentAct()?.type !== 'sleep')) lifeChanged = true;
      if (applyDueDreamFragments(this.db, ms) > 0) lifeChanged = true;
      this.ensureSleepDream(ms, landscape.context.seed);
    }
    const next = legacyWeather(landscape.sky.weather.condition);
    if (next !== this.weather) {
      this.weather = next;
      if (broadcast) this.broadcastMeta();
    }
    if (broadcast && (landscapeChanged || waterChanged || lifeChanged)) this.broadcastSnapshot();
  }

  // -------------------------------------------------------------------------
  // snapshots & broadcasts

  private rewriteApiUrl(url: string): string {
    if (this.apiBase === '/api') return url;
    if (url.startsWith('/api/')) return `${this.apiBase}${url.slice(4)}`;
    return url;
  }

  /** The public research library is loaded on demand (it is too large for every snapshot broadcast). */
  getLibrary(): LibraryEntry[] {
    return repo.listPublicLibrary(this.db, 24);
  }

  getSnapshot(opts: { isOwner?: boolean; actorKey?: string; actorName?: string } = {}): WorldSnapshot {
    const now = new Date();
    if (!this.paused && this.started && this.lazyTick && this.sim.isActive()) {
      this.sim.tick(now);
    }
    return this.buildSnapshot(opts, now);
  }

  private buildSnapshot(opts: { isOwner?: boolean; actorKey?: string; actorName?: string }, now: Date): WorldSnapshot {
    const artifacts = repo.listArtifacts(this.db, 100).map((a) => ({
      ...a,
      imageUrl: this.rewriteApiUrl(a.imageUrl),
    }));
    const gaze = repo.listPublicGazeFrames(this.db, 8).map((g) => ({
      ...g,
      imageUrl: this.rewriteApiUrl(g.imageUrl),
    }));

    const base: WorldSnapshot = {
      siteName: this.config.siteName,
      ownerName: this.config.ownerName,
      proposalsEnabled: this.config.proposalsEnabled,
      eyesEnabled: this.config.eyesEnabled,
      slug: this.slug,
      apiBase: this.apiBase,
      deploymentMode: this.deploymentMode,
      isOwner: opts.isOwner ?? false,
      visibility: this.visibility,
      biome: this.biome,
      paused: this.paused,
      creature: null,
      status: this.getStatus(),
      mood: repo.getMood(this.db),
      weather: this.weather,
      worldTime: now.toISOString(),
      landscape: (() => {
        const ls = currentLandscape(this.db, this.slug, this.biome, this.config.worldTz, now.getTime());
        if (!this.paused) this.ensureSleepDream(now.getTime(), ls.context.seed);
        return ls;
      })(),
      landscapeTraces: listLandscapeTraces(this.db),
      landscapeFinds: listLandscapeFinds(this.db),
      watershed: watershedView(this.db, now.getTime()),
      wonderPages: listWonderPages(this.db),
      home: homeView(this.db),
      dreams: getDreamView(this.db, now.getTime()),
      pet: getClearingPet(this.db),
      market: marketView(this.db),
      village: {
        chronicle: listChronicle(this.db, 16),
        succession: loadSuccession(this.db),
        bankProtection: getBankProtection(this.db),
        floods: listFloodEvents(this.db, 6),
        traditions: listTraditions(this.db),
        apprenticeships: listApprenticeships(this.db),
        households: listHouseholds(this.db),
      },
      skyAtlas: skyAtlasView(this.db, this.ambientDiscoverable),
      generations: {
        lineages: listLineages(this.db),
        wishseeds: listWishseeds(this.db),
        mortalityPolicy: getMortalityPolicy(this.db),
        echoes: listEchoes(this.db),
        laws: worldLawsView(this.db),
      },
      pondLanterns: listActivePondLanterns(this.db, now.getTime()),
      feelings: listActiveFeelings(this.db, now.getTime()),
      memoryStats: repo.getMemoryStats(this.db),
      timezone: this.config.worldTz,
      watchers: this.hub.count(),
      position: null,
      place: null,
      act: null,
      lastThought: repo.getLastThought(this.db),
      selfStory: null,
      beliefs: [],
      notes: repo.listNotes(this.db, 300),
      offerings: repo.listOfferings(this.db, 300),
      visitorRequests: repo.listVisitorRequests(this.db, MAX_OPEN_WISHES + 4, 4),
      responses: repo.listResponses(this.db, 300),
      journal: repo.listJournal(this.db, 100),
      projects: repo.listProjects(this.db, 100),
      artifacts,
      thoughts: repo.listThoughts(this.db, 60),
      creations: [],
      entities: this.creationWorld.getEntities(),
      creationEditPolicy: this.creationEditPolicy,
      creationEditors: this.creationEditors,
      liveAtelier: this.atelierRunner.getLiveState(),
      growth: null,
      celebration: null,
      gaze,
      proposals: repo.listPublicProposals(this.db, 8),
      reactions: repo.getReactionCountsMap(this.db),
      activeBench: this.getActiveBenchPublic(now),
      benchPolicy: this.benchPolicy,
      handle: this.handle,
      neighbors: repo.listNeighbors(this.db, { includeBlocked: opts.isOwner ?? false }),
      postcards: repo.listPostcards(this.db, 20),
      activeVisit: repo.getActiveVisit(this.db),
      recentVisits: repo.listRecentVisits(this.db, 10).filter((v) => v.status === 'ended').slice(0, 6),
      worldState: repo.getWorldState(this.db),
      worldFeatures: repo.listWorldFeatures(this.db, MAX_WORLD_FEATURES),
      expeditions: repo.listExpeditions(this.db, 30),
      evolution: computeEvolutionInfo(this.db, now, this.testEpochFloor),
      abilities: repo.listCreatureAbilities(this.db),
      wardrobe: repo.listWardrobeOutfits(this.db, 24),
      companions: (() => {
        const states = listCompanionStates(this.db);
        return repo.listCompanions(this.db, 16).map((c) => {
          const live = states.get(c.id);
          return live ? { ...c, live } : c;
        });
      })(),
    };
    const creature = repo.getCreature(this.db);
    if (!creature) return base;
    const profile = repo.getProfile(this.db);
    const actorKnown = opts.actorKey !== undefined || opts.isOwner === true;
    const selfTie = opts.actorKey ? repo.getVisitorTie(this.db, opts.actorKey) : null;
    // Only ever the requesting visitor's own bond.
    const selfBond: SelfBond | null =
      selfTie && opts.actorKey
        ? { tie: selfTie, bond: bondForInteractions(selfTie.interactionsCount), wishes: repo.countVisitorWishes(this.db, opts.actorKey) }
        : null;
    const creations = repo.listPublicCreations(this.db, 60).map((c) => {
      const pub: Creation = {
        ...c,
        renderUrl: c.renderUrl ? this.rewriteApiUrl(c.renderUrl) : null,
        meshUrl: c.meshUrl ? this.rewriteApiUrl(c.meshUrl) : null,
      };
      if (actorKnown) pub.canEdit = this.editAllowed(c.createdBy ?? 'pop', opts);
      return pub;
    });
    return {
      ...base,
      creature,
      selfStory: profile?.selfStory ?? null,
      // Actor-scoped only: anonymous broadcasts omit both keys so clients keep their own bond.
      ...(opts.actorKey ? { selfTie, selfBond } : {}),
      beliefs: repo.getBeliefs(this.db),
      position: this.sim.getPosition(),
      place: this.sim.getPlace(),
      act: this.sim.getCurrentAct(),
      creations,
      growth: getGrowthInfo(this.db, now),
      celebration: getLatestGrowthCelebration(this.db, now),
    };
  }

  getSummaryFields(): {
    creatureName: string | null;
    creatureSpecies: string | null;
    palette: string[];
    mood: string | null;
    actLabel: string | null;
    growthStage: import('../shared/catalog').GrowthStage | null;
    growthLabel: string | null;
  } {
    const creature = repo.getCreature(this.db);
    if (!creature) {
      return {
        creatureName: null,
        creatureSpecies: null,
        palette: [],
        mood: null,
        actLabel: null,
        growthStage: null,
        growthLabel: null,
      };
    }
    const growth = getGrowthInfo(this.db, new Date());
    const act = this.sim.getCurrentAct();
    return {
      creatureName: creature.name,
      creatureSpecies: creature.species,
      palette: creature.palette,
      mood: repo.getMood(this.db),
      actLabel: act?.label ?? null,
      growthStage: growth?.stage ?? null,
      growthLabel: growth?.stageLabel ?? null,
    };
  }

  broadcastSnapshot(): void {
    const data = this.getSnapshot();
    this.landscapeSnapshotQueued = false;
    this.hub.broadcast({ type: 'snapshot', data });
  }

  broadcastMeta(): void {
    this.lastBroadcastStatus = this.getStatus();
    this.hub.broadcast({
      type: 'meta',
      data: { status: this.lastBroadcastStatus, mood: repo.getMood(this.db), weather: this.weather },
    });
  }

  broadcastPresence(): void {
    this.hub.broadcast({ type: 'presence', data: { count: this.hub.count() } });
  }

  private broadcastAtelier(state: LiveAtelierState): void {
    this.hub.broadcast({ type: 'atelier', data: { ...state } });
  }

  // -------------------------------------------------------------------------
  // genesis

  private async runGenesis(): Promise<void> {
    if (this.genesisInFlight || this.paused) return;
    this.genesisInFlight = true;
    this.status = 'genesis';

    let usedFallback = false;
    let identity: Identity = FALLBACK_IDENTITY;
    let created = false;

    try {
      const genesisReserved = this.brain.mode === 'live' ? this.budget.beginCall() : false;
      try {
        const result = await this.brain.genesis();
        identity = result.data;
        if (this.brain.mode === 'live') this.recordUsage('genesis', result.usage, new Date());
      } catch (error) {
        usedFallback = true;
        this.recordErrorUsage('genesis', error, new Date());
        this.warn('genesis failed, using the fallback creature:', errorMessage(error));
      } finally {
        if (genesisReserved) this.budget.endCall();
      }

      const nowIso = new Date().toISOString();
      transactional(this.db, () => {
        repo.saveCreature(this.db, identity, nowIso);
        repo.saveProfile(this.db, initialSelfStory(identity), nowIso);
        repo.addThought(this.db, { body: identity.first_thought, planId: null, ts: nowIso });
        repo.addEvent(this.db, {
          kind: 'genesis',
          summary: `${identity.name}, a ${identity.species}, came into being.`,
          data: { name: identity.name, species: identity.species, fallback: usedFallback },
          source: usedFallback ? 'system' : 'brain',
          ts: nowIso,
        });
        repo.setMeta(this.db, 'last_reflection_at', nowIso);
      });
      created = true;
    } catch (error) {
      this.warn('genesis could not be committed:', errorMessage(error));
      this.status = 'quiet';
    } finally {
      this.genesisInFlight = false;
    }

    if (!created) {
      this.genesisRetryTimer = setTimeout(() => {
        this.genesisRetryTimer = null;
        void this.runGenesis();
      }, 10_000);
      this.broadcastMeta();
      return;
    }

    this.status = this.paused ? 'resting' : 'awake';
    const creature = repo.getCreature(this.db);
    if (creature) this.sim.setCenterPosition();
    this.log(`genesis complete: ${identity.name} the ${identity.species}${usedFallback ? ' (fallback)' : ''}`);
    this.onGenesisComplete?.(this.slug);
    this.broadcastSnapshot();
    this.broadcastMeta();
    this.queueWake('genesis');
  }

  // -------------------------------------------------------------------------
  // budget & scheduling

  private budgetAllowed(now: Date): boolean {
    if (this.brain.mode === 'mock') return true;
    const check = this.budget.check(now);
    if (check.allowed) return true;
    this.enterResting(check.resumeAt);
    return false;
  }

  private enterResting(resumeAt: Date): void {
    if (this.wakeTimer) {
      clearTimeout(this.wakeTimer);
      this.wakeTimer = null;
    }
    this.status = 'resting';
    this.broadcastMeta();
    if (this.budgetTimer) clearTimeout(this.budgetTimer);
    const delay = Math.max(1000, resumeAt.getTime() - Date.now() + 250);
    this.budgetTimer = setTimeout(() => {
      this.budgetTimer = null;
      if (!this.started || this.paused) return;
      this.status = 'awake';
      this.broadcastMeta();
      this.log('budget window reopened');
      this.queueWake('budget_resume');
    }, delay);
  }

  private queueWake(trigger: string, delayMs = 0): void {
    if (!this.started || this.paused) return;
    if (this.busy || this.genesisInFlight) return;
    if (this.status === 'genesis' || this.status === 'resting') return;
    if (this.sim.isActive()) return;
    if (this.wakeTimer) return;

    let delay = delayMs;
    if (trigger === 'visitor' && this.lastWakeStartedAt > 0) {
      const minGap = this.config.minEventWakeGapSeconds * 1000;
      const since = Date.now() - this.lastWakeStartedAt;
      if (since < minGap) delay = Math.max(delay, minGap - since);
    }

    if (!this.budgetAllowed(new Date())) return;

    this.wakeTimer = setTimeout(() => {
      this.wakeTimer = null;
      void this.runWake(trigger);
    }, Math.max(0, delay));
  }

  private recordUsage(kind: string, usage: BrainUsage, now: Date, brain = this.brain): void {
    repo.addUsage(this.db, {
      kind,
      model: brain.model,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      ts: now.toISOString(),
    });
  }

  private recordErrorUsage(kind: string, error: unknown, now: Date, brain = this.brain): void {
    if (brain.mode !== 'live') return;
    if (error instanceof BrainValidationError || (error instanceof LlmError && error.usage)) {
      const usage = error.usage;
      if (usage && usage.inputTokens + usage.outputTokens > 0) {
        this.recordUsage(kind, usage, now, brain);
      }
    }
  }

  // -------------------------------------------------------------------------
  // the wake loop

  private shouldReflect(creatureCreatedAt: string, now: Date): boolean {
    const lastIso = repo.getMeta(this.db, 'last_reflection_at') ?? creatureCreatedAt;
    const lastMs = Date.parse(lastIso);
    if (!Number.isFinite(lastMs)) return false;
    if (now.getTime() - lastMs < REFLECTION_MIN_MS) return false;
    if (now.getTime() - this.lastReflectAttemptAt < REFLECTION_ATTEMPT_GAP_MS) return false;
    const wakes = repo.countEventsSince(this.db, 'wake', lastIso);
    return wakes >= REFLECTION_MIN_WAKES;
  }

  private canFinishWake(pauseVersion: number): boolean {
    return this.started && !this.paused && pauseVersion === this.pauseVersion;
  }

  private async maybeReflect(creature: CreatureRecord | null, now: Date, pauseVersion: number): Promise<void> {
    if (!creature) return;
    if (!this.shouldReflect(creature.createdAt, now)) return;
    this.lastReflectAttemptAt = now.getTime();
    const brain = this.brain;
    if (brain.mode === 'live' && !this.budget.beginCall(now)) return;

    try {
      const assembled = assembleReflectionContext({
        db: this.db,
        config: this.config,
        creature,
        now,
      });
      const result = await brain.reflect(assembled.input, assembled.prompts);
      const finishedAt = new Date();
      if (brain.mode === 'live') this.recordUsage('reflection', result.usage, finishedAt, brain);
      if (!this.canFinishWake(pauseVersion)) return;
      const ts = finishedAt.toISOString();
      transactional(this.db, () => {
        repo.applyReflection(this.db, result.data, ts);
        repo.setMeta(this.db, 'last_reflection_at', ts);
        repo.addEvent(this.db, {
          kind: 'reflection',
          summary: `${creature.name} paused for a while to think about who they are becoming.`,
          data: result.data,
          source: 'brain',
          ts,
        });
      });
      this.log('reflection complete');
    } catch (error) {
      this.recordErrorUsage('reflection', error, new Date(), brain);
      this.warn('reflection failed:', errorMessage(error));
    } finally {
      if (brain.mode === 'live') this.budget.endCall();
    }
  }

  private async runWake(trigger: string): Promise<void> {
    if (this.busy || this.genesisInFlight || this.paused) return;
    if (!this.started) return;
    const pauseVersion = this.pauseVersion;
    this.busy = true;
    this.lastWakeStartedAt = Date.now();

    try {
      const creature = repo.getCreature(this.db);
      if (!creature) return;

      const wakeNow = new Date();
      if (!this.budgetAllowed(wakeNow)) return;

      await this.maybeReflect(creature, wakeNow, pauseVersion);
      if (!this.canFinishWake(pauseVersion)) return;

      const now = new Date();
      if (!this.budgetAllowed(now)) return;

      const state = {
        place: this.sim.getPlace() ?? creature.favoritePlace,
        mood: repo.getMood(this.db),
        weather: this.weather,
        watchers: this.hub.count(),
        skyDescription: describeSky(currentLandscape(this.db, this.slug, this.biome, this.config.worldTz, now.getTime()).sky),
      };
      const assembled = assembleWakeContext({
        db: this.db,
        config: this.config,
        creature,
        state,
        now,
        minEpochFloor: this.testEpochFloor,
      });

      const wakeEpoch = assembled.input.evolution?.epoch ?? 0;
      if (assembled.contextOverBudget) {
        this.warn('wake context still over CONTEXT_TOKEN_BUDGET after trimming; sending the floor context');
      }

      const brain = this.brain;
      const wakeReserved = brain.mode === 'live' ? this.budget.beginCall(new Date()) : false;
      if (brain.mode === 'live' && !wakeReserved) return;
      let result;
      try {
        result = await brain.wake(assembled.input, assembled.prompts);
      } catch (error) {
        this.recordErrorUsage('wake', error, new Date(), brain);
        throw error;
      } finally {
        if (wakeReserved) this.budget.endCall();
      }

      const finishedAt = new Date();
      if (brain.mode === 'live') this.recordUsage('wake', result.usage, finishedAt, brain);
      if (!this.canFinishWake(pauseVersion)) return;

      const pendingGifts: { toHandle: string; outfit: OutfitSpec; note?: string }[] = [];
      const committed = this.commitResponse(
        {
          response: result.data,
          trigger,
          kind: 'wake',
          model: brain.model,
          usage: result.usage,
          now: finishedAt,
          markSeenNoteIds: assembled.unseenNoteIds,
          markSeenOfferingIds: assembled.unseenOfferingIds,
          markSeenNudgeIds: assembled.unseenNudgeIds,
          rippleBatch: assembled.rippleBatch,
          markSeenPostcardIds: assembled.unseenPostcardIds,
          selectedMemoryIds: assembled.selectedMemoryIds,
          seenGazeFrameIds: assembled.seenGazeFrameIds,
        },
        pendingGifts,
      );

      this.failureCount = 0;
      this.status = 'awake';
      this.sim.activatePlan(committed.planId, committed.resolved, finishedAt);
      this.hub.broadcast({ type: 'snapshot', data: this.getSnapshot() });
      this.broadcastMeta();
      if (!this.canFinishWake(pauseVersion)) return;
      if (result.data.atelier && canUseAction(wakeEpoch, 'atelier')) {
        const req = canUseAction(wakeEpoch, 'atelier_free_coords')
          ? result.data.atelier
          : {
              ...result.data.atelier,
              world_x: undefined,
              world_y: undefined,
              world_z: undefined,
              offset_y: undefined,
            };
        this.atelierRunner.enqueue(req);
      }
      if (result.data.research) this.researchRunner.enqueue(result.data.research);
      if (result.data.core_proposal && this.config.proposalsEnabled) {
        this.proposalRunner.enqueue(result.data.core_proposal);
      }
      if (result.data.social && this.onSocialAction) {
        void this.onSocialAction(this.slug, result.data.social);
      }
      if (pendingGifts.length > 0 && this.onGiftOutfit) {
        for (const gift of pendingGifts) {
          void this.onGiftOutfit(this.slug, gift.toHandle, gift.outfit, gift.note);
        }
      }
    } catch (error) {
      if (!this.canFinishWake(pauseVersion)) return;
      this.failureCount += 1;
      // Unexpected errors (TypeErrors etc.) carry a frame or two so they can be located from logs.
      const where =
        error instanceof Error && !(error instanceof BrainValidationError)
          ? error.stack?.split('\n').slice(1, 3).map((line) => line.trim()).join(' | ')
          : undefined;
      this.warn(`wake failed (${trigger}):`, where ? `${errorMessage(error)} @ ${where}` : errorMessage(error));
      this.status = 'quiet';
      try {
        this.applyFallback(new Date());
      } catch (fallbackError) {
        this.warn('fallback plan failed:', errorMessage(fallbackError));
        this.scheduleRetry();
      }
      this.hub.broadcast({ type: 'snapshot', data: this.getSnapshot() });
      this.broadcastMeta();
    } finally {
      this.busy = false;
      if (pauseVersion !== this.pauseVersion) this.queueWake('resume');
    }
  }

  private scheduleRetry(delayMs = 30_000): void {
    if (!this.started || this.wakeTimer || this.paused) return;
    this.wakeTimer = setTimeout(() => {
      this.wakeTimer = null;
      void this.runWake('retry');
    }, delayMs);
  }

  private applyFallback(now: Date): void {
    const phase = localMoment(now, this.config.worldTz).phase;
    const retrySeconds = Math.min(900, 60 * 2 ** Math.min(Math.max(this.failureCount - 1, 0), 4));
    const response = fallbackWakeResponse(phase, repo.getMood(this.db), retrySeconds);
    const committed = this.commitResponse({
      response,
      trigger: 'fallback',
      kind: 'fallback',
      model: 'fallback',
      usage: { inputTokens: 0, outputTokens: 0 },
      now,
      markSeenNoteIds: [],
      markSeenOfferingIds: [],
      markSeenNudgeIds: [],
      markSeenPostcardIds: [],
      selectedMemoryIds: [],
      seenGazeFrameIds: [],
    });
    this.sim.activatePlan(committed.planId, committed.resolved, now);
  }

  // -------------------------------------------------------------------------
  // committing a wake / fallback plan

  private commitResponse(
    input: CommitInput,
    pendingGifts: { toHandle: string; outfit: OutfitSpec; note?: string }[] = [],
  ): CommitResult {
    const { response, now, kind } = input;
    const ts = now.toISOString();

    return transactional(this.db, () => {
      const creature = repo.getCreature(this.db);
      if (!creature) throw new Error('No creature exists');
      const events: { kind: string; summary: string; data?: unknown; source?: string }[] = [];
      const markNoteIds = new Set<number>(input.markSeenNoteIds);
      const markOfferingIds = new Set<number>(input.markSeenOfferingIds);

      if (response.project) {
        if (response.project.action === 'start') {
          const created = repo.createProject(this.db, response.project, ts);
          if (created) {
            events.push({
              kind: 'project',
              summary: `Started a new project: "${created.title}" (${created.kind}).`,
              data: { projectId: created.id, action: 'start' },
            });
          }
        } else if (response.project.action === 'abandon') {
          const project = repo.getProject(this.db, response.project.project_id);
          if (project && project.status === 'active') {
            const updated = repo.abandonProject(this.db, project.id, ts);
            if (updated) {
              events.push({
                kind: 'project',
                summary: `Gave up on the project "${project.title}".`,
                data: { projectId: project.id, action: 'abandon' },
              });
            }
          }
        }
      }

      const planActs: RawAct[] = [];
      for (const act of response.plan) {
        if (act.type === 'build') {
          const project = repo.getProject(this.db, act.project_id);
          if (!project || project.status !== 'active') continue;
          const updated = repo.advanceProject(this.db, project.id, ts);
          if (!updated) continue;
          const stageIndex = Math.max(0, updated.currentStage - 1);
          const stageName = updated.stages[stageIndex] ?? '';
          events.push({
            kind: 'project',
            summary: `Worked on "${updated.title}": ${updated.currentStage}/${updated.stages.length} — ${stageName}${updated.status === 'completed' ? ' (finished).' : '.'}`,
            data: { projectId: updated.id, action: 'build', stage: updated.currentStage },
          });
          planActs.push(act);
        } else {
          planActs.push(act);
        }
      }

      const journalDrafts: { title: string; body: string }[] = [];
      for (const act of planActs) {
        if (act.type === 'write') journalDrafts.push({ title: act.title, body: act.body });
      }
      if (response.journal) journalDrafts.push(response.journal);
      const journalEntries: JournalEntry[] = [];
      for (const draft of journalDrafts.slice(0, 4)) {
        const entry = repo.addJournal(this.db, {
          title: draft.title,
          body: draft.body,
          mood: response.mood,
          ts,
        });
        journalEntries.push(entry);
        events.push({
          kind: 'journal',
          summary: `Wrote in the journal: "${truncate(entry.title, 80)}".`,
          data: { journalId: entry.id },
        });
      }

      for (const act of planActs) {
        if (act.type !== 'paint') continue;
        const artifact = repo.addArtifact(this.db, {
          title: act.title,
          caption: act.caption ?? '',
          spec: {
            palette: normalizePalette(act.palette),
            style: act.style,
            motif: act.motif,
            seed: Math.floor(act.seed),
          },
          ts,
        });
        events.push({
          kind: 'artifact',
          summary: `Painted "${truncate(artifact.title, 80)}".`,
          data: { artifactId: artifact.id },
        });
      }

      const replies = response.replies ?? [];
      for (const reply of replies.slice(0, 3)) {
        const match = /^(note|offering):(\d+)$/.exec(reply.to);
        if (!match) continue;
        const targetId = Number(match[2]);
        if (match[1] === 'note') {
          const note = repo.getNote(this.db, targetId);
          if (!note) continue;
          repo.addResponse(this.db, { noteId: note.id, offeringId: null, body: reply.text, ts });
          markNoteIds.add(note.id);
          events.push({
            kind: 'reply',
            summary: `Left a reply for a note from ${note.visitorName ?? 'a visitor'}.`,
            data: { noteId: note.id },
          });
        } else {
          const offering = repo.getOffering(this.db, targetId);
          if (!offering) continue;
          repo.addResponse(this.db, { noteId: null, offeringId: offering.id, body: reply.text, ts });
          markOfferingIds.add(offering.id);
          events.push({
            kind: 'reply',
            summary: `Left a reply for the ${OFFERINGS[offering.item]?.label ?? 'offering'} from ${offering.visitorName ?? 'a visitor'}.`,
            data: { offeringId: offering.id },
          });
        }
      }

      if (response.memories && response.memories.length > 0) {
        repo.admitCompetitiveMemories(this.db, response.memories, ts);
      }

      const currentPlace = (this.sim.getPlace() ?? creature.favoritePlace) as PlaceId;
      const projects = repo.listProjects(this.db, 50);
      const resolvedPlan = resolvePlan(planActs, {
        now,
        currentPlace,
        maxPlanSeconds: this.config.maxPlanMinutes * 60,
        maxSleepSeconds: this.config.maxSleepSeconds,
        projects,
        landRadius: repo.getWorldState(this.db).landRadius,
        creations: repo.listPublicCreations(this.db, 40),
      });

      const beforeEvo = computeEvolutionInfo(this.db, now, this.testEpochFloor);
      const skillAwards = computeSkillAwards(response, resolvedPlan.acts);
      if (response.self_evolve && canUseAction(beforeEvo.epoch, 'self_evolve')) {
        this.applySelfEvolve(
          beforeEvo.epoch,
          response.self_evolve,
          creature,
          ts,
          events,
          skillAwards,
          pendingGifts,
        );
      }
      if (response.world_edit) {
        this.applyWorldEdit(beforeEvo.epoch, response.world_edit, ts, events, skillAwards, creature);
      }
      if (response.make) {
        const made = applyMake(this.db, response.make, now.getTime(), creature.name);
        events.push({ kind: made.ok ? 'part_made' : 'part_refused', summary: made.summary, data: response.make });
        if (made.ok) skillAwards.making = (skillAwards.making ?? 0) + 1;
      }
      if (response.wonder) {
        const page = addWonder(this.db, response.wonder, now.getTime());
        events.push({ kind: page.ok ? 'wonder_written' : 'wonder_refused', summary: page.summary, data: { watch: response.wonder.watch } });
        if (page.ok) skillAwards.learning = (skillAwards.learning ?? 0) + 1;
      }
      if (response.wish) {
        const answered = repo.fulfillVisitorRequest(this.db, response.wish.request_id, response.wish.reply, ts);
        if (answered) {
          const wishLabel = VISITOR_WISHES[answered.kind]?.label.toLowerCase() ?? answered.kind;
          events.push({
            kind: 'wish',
            summary: `${creature.name} answered ${answered.visitorName}'s wish (${answered.kind}): "${truncate(answered.reply ?? '', 80)}"`,
            data: { requestId: answered.id, kind: answered.kind },
          });
          repo.addMemories(
            this.db,
            [{ text: `Answered ${answered.visitorName}'s wish for a ${wishLabel}: "${truncate(answered.reply ?? '', 120)}"`, importance: 0.7 }],
            ts,
          );
          skillAwards.expression = (skillAwards.expression ?? 0) + 1;
          skillAwards.nature = (skillAwards.nature ?? 0) + 1;
        }
      }
      if (response.decorate) {
        const decorated = applyDecorate(this.db, response.decorate, now.getTime(), creature.name);
        events.push({ kind: decorated.ok ? 'home_changed' : 'home_refused', summary: decorated.summary, data: response.decorate });
        if (decorated.ok) {
          skillAwards.expression = (skillAwards.expression ?? 0) + 1;
          if (response.decorate.action === 'make' && response.decorate.kind === 'lamp') {
            const witnesses = [...listCompanionStates(this.db).values()].map((s) => `companion:${s.companionId}`);
            recordPractice(this.db, {
              traditionKey: 'light_lantern',
              label: 'Setting a warm lantern at the threshold',
              actionKind: 'lamp',
              place: 'hollow',
              actorKey: 'founder',
              actorName: creature.name,
              witnessKeys: witnesses,
              nowMs: now.getTime(),
            });
          }
        }
      }
      if (response.village_work) {
        const work = applyBankWork(this.db, {
          kind: response.village_work.action,
          builderKey: 'founder',
          builderName: creature.name,
          nowMs: now.getTime(),
        });
        events.push({ kind: work.ok ? 'bank_recovery' : 'bank_refused', summary: work.summary, data: response.village_work });
        if (work.ok) {
          skillAwards.making = (skillAwards.making ?? 0) + 1;
          const witnesses = [...listCompanionStates(this.db).values()].map((s) => `companion:${s.companionId}`);
          recordPractice(this.db, {
            traditionKey: 'reinforce_bank',
            label: 'Mending the reed bank against high water',
            actionKind: 'bank_work',
            place: 'pond',
            actorKey: 'founder',
            actorName: creature.name,
            witnessKeys: witnesses,
            nowMs: now.getTime(),
          });
        }
      }
      if (response.trade) {
        const traded = applyFounderTrade(this.db, response.trade, now.getTime(), creature.name);
        events.push({ kind: traded.ok ? 'market_trade' : 'market_refused', summary: traded.summary, data: response.trade });
        if (traded.ok) skillAwards.noticing = (skillAwards.noticing ?? 0) + 1;
      }
      if (response.sky) {
        const skyRes = applyLocalSkyAction(this.db, response.sky, now.getTime());
        events.push({ kind: skyRes.ok ? 'sky_action' : 'sky_refused', summary: skyRes.summary, data: response.sky });
        if (skyRes.ok) skillAwards.noticing = (skillAwards.noticing ?? 0) + 1;
      }
      if (response.world_law) {
        const lawRes = applyLawRevision(this.db, {
          epoch: beforeEvo.epoch,
          req: response.world_law,
          authorName: creature.name,
          nowMs: now.getTime(),
        });
        events.push({ kind: lawRes.ok ? 'law_revised' : 'law_refused', summary: lawRes.summary, data: response.world_law });
      }
      const unseenLanternIds = listUnseenPondLanterns(this.db).map((l) => l.id);
      if (unseenLanternIds.length > 0) markPondLanternsSeen(this.db, unseenLanternIds, ts);
      applyDueDreamFragments(this.db, now.getTime());
      awardSkills(this.db, creature, skillAwards, ts, events);

      const plan = repo.createPlan(this.db, {
        trigger: input.trigger,
        model: input.model,
        thinkingEffort: kind === 'wake' && this.brain.mode === 'live' ? this.config.thinkingEffort : null,
        inputTokens: input.usage.inputTokens,
        outputTokens: input.usage.outputTokens,
        output: kind === 'wake' ? response : null,
        resolved: resolvedPlan.acts,
        startedAt: new Date(resolvedPlan.startMs).toISOString(),
        endsAt: new Date(resolvedPlan.endMs).toISOString(),
        ts,
      });

      repo.addThought(this.db, { body: response.thought, planId: plan.id, ts });

      // Announce a new epoch once, here, after this wake counts toward the thresholds. Comparing
      // with the stored epoch also catches growth that happened between wakes.
      const afterEvo = computeEvolutionInfo(this.db, now, this.testEpochFloor);
      const fromEpoch = recordEvolution(this.db, afterEvo, now);
      if (fromEpoch !== null) {
        const msg =
          afterEvo.epoch >= 4
            ? `${creature.name} had an awakening epiphany: it realized an entire universe of earth, stars, and life answers to its imagination.`
            : `${creature.name} entered a new phase of understanding: ${afterEvo.label} — ${afterEvo.summary}`;
        events.push({
          kind: 'epiphany',
          summary: msg,
          data: { fromEpoch, toEpoch: afterEvo.epoch, label: afterEvo.label },
        });
        repo.addMemories(this.db, [{ text: msg, importance: 0.95 }], ts);
      }

      const wakeEventKind = kind === 'wake' ? 'wake' : 'fallback';
      const wakeSummary =
        kind === 'wake'
          ? `${creature.name} woke feeling ${response.mood}: "${truncate(response.thought, 160)}"`
          : `${creature.name} fell quiet for a while: "${truncate(response.thought, 160)}"`;
      repo.addEvent(this.db, {
        kind: wakeEventKind,
        summary: wakeSummary,
        data: { planId: plan.id, trigger: input.trigger, mood: response.mood },
        source: kind === 'wake' ? 'brain' : 'system',
        ts,
      });
      for (const event of events) {
        repo.addEvent(this.db, { ...event, source: event.source ?? 'brain', ts });
      }

      repo.setMood(this.db, response.mood);
      if (markNoteIds.size > 0) repo.markNotesSeen(this.db, [...markNoteIds], ts);
      if (markOfferingIds.size > 0) repo.markOfferingsSeen(this.db, [...markOfferingIds], ts);
      if (input.markSeenNudgeIds.length > 0) repo.markNudgesSeen(this.db, input.markSeenNudgeIds, ts);
      if (input.rippleBatch?.count) repo.markRippleBatchSeen(this.db, input.rippleBatch, ts);
      if (input.markSeenPostcardIds.length > 0) repo.markPostcardsSeen(this.db, input.markSeenPostcardIds, ts);
      if (input.selectedMemoryIds.length > 0) repo.markMemoriesRecalled(this.db, input.selectedMemoryIds, ts);
      if (input.seenGazeFrameIds.length > 0) repo.markGazeFramesSeen(this.db, input.seenGazeFrameIds, ts);

      return { planId: plan.id, resolved: resolvedPlan.acts, mood: response.mood };
    });
  }

  private applySelfEvolve(
    epoch: EvolutionEpoch,
    evolve: SelfEvolveRequest,
    creature: CreatureRecord,
    ts: string,
    events: { kind: string; summary: string; data?: unknown; source?: string }[],
    skillAwards: Partial<Record<SkillId, number>>,
    pendingGifts: { toHandle: string; outfit: OutfitSpec; note?: string }[],
  ): void {
    const bump = (skill: SkillId, amount: number) => {
      skillAwards[skill] = (skillAwards[skill] ?? 0) + amount;
    };

    if (evolve.appearance) {
      const nextBody: BodySpec | undefined = evolve.appearance.body
        ? { ...creature.body, ...evolve.appearance.body }
        : undefined;
      repo.updateCreatureAppearance(this.db, {
        species: evolve.appearance.species,
        body: nextBody,
        palette: evolve.appearance.palette ? normalizePalette(evolve.appearance.palette) : undefined,
        traits: evolve.appearance.traits,
      });
      events.push({
        kind: 'evolution',
        summary: `${creature.name} reshaped its own form${evolve.appearance.species ? ` as a ${evolve.appearance.species}` : ''}.`,
        data: { action: 'appearance' },
      });
      bump('expression', 3);
    }

    if (evolve.outfit !== undefined) {
      if (evolve.outfit === null) {
        repo.setCreatureOutfit(this.db, null);
        events.push({ kind: 'evolution', summary: `${creature.name} set aside its outfit.` });
      } else {
        const cleanOutfit: OutfitSpec = {
          ...evolve.outfit,
          designedBy: evolve.outfit.designedBy ?? creature.name,
        };
        repo.setCreatureOutfit(this.db, cleanOutfit);
        repo.addWardrobeOutfit(this.db, { outfit: cleanOutfit, fromName: creature.name, ts });
        events.push({
          kind: 'evolution',
          summary: `${creature.name} designed and put on a new outfit: "${cleanOutfit.name}".`,
          data: { action: 'outfit', name: cleanOutfit.name },
        });
        bump('making', 2);
        bump('expression', 3);
      }
    }

    if (evolve.grant_ability) {
      const saved = repo.addCreatureAbility(this.db, {
        name: evolve.grant_ability.name,
        description: evolve.grant_ability.description,
        visual: evolve.grant_ability.visual ?? 'none',
        ts,
      });
      events.push({
        kind: 'evolution',
        summary: `${creature.name} awakened a new ability: ${saved.name}.`,
        data: { action: 'grant_ability', name: saved.name },
      });
      bump('learning', 3);
    }

    if (evolve.gift_outfit && canUseAction(epoch, 'gift_outfit')) {
      const outfit: OutfitSpec = {
        ...evolve.gift_outfit.outfit,
        designedBy: creature.name,
      };
      pendingGifts.push({
        toHandle: evolve.gift_outfit.to_handle,
        outfit,
        note: evolve.gift_outfit.note,
      });
      events.push({
        kind: 'social',
        summary: `${creature.name} tailored an outfit ("${outfit.name}") as a gift for @${evolve.gift_outfit.to_handle}.`,
        data: { action: 'gift_outfit', toHandle: evolve.gift_outfit.to_handle },
      });
      bump('expression', 3);
    }
  }

  private applyWorldEdit(
    epoch: EvolutionEpoch,
    edit: WorldEditRequest,
    ts: string,
    events: { kind: string; summary: string; data?: unknown; source?: string }[],
    skillAwards: Partial<Record<SkillId, number>>,
    creature: CreatureRecord,
  ): void {
    const bump = (skill: SkillId, amount: number) => {
      skillAwards[skill] = (skillAwards[skill] ?? 0) + amount;
    };

    switch (edit.action) {
      case 'expand_land': {
        if (!canUseAction(epoch, 'earth_shaping')) return;
        const cur = repo.getWorldState(this.db);
        const nextRadius = Math.max(
          MIN_LAND_RADIUS,
          Math.min(MAX_LAND_RADIUS, cur.landRadius + (edit.radius_delta ?? 3)),
        );
        repo.updateWorldState(
          this.db,
          {
            landRadius: nextRadius,
            ...(edit.turf_color ? { turfColor: edit.turf_color } : {}),
            ...(edit.earth_color ? { earthColor: edit.earth_color } : {}),
          },
          ts,
        );
        events.push({
          kind: 'world',
          summary: `Expanded the clearing outward to ${Math.round(nextRadius)}m${edit.reason ? `: ${edit.reason}` : '.'}`,
          data: { action: 'expand_land', landRadius: nextRadius },
        });
        bump('making', 4);
        bump('nature', 2);
        return;
      }
      case 'add_island': {
        if (!canUseAction(epoch, 'earth_shaping')) return;
        if (repo.listWorldFeatures(this.db, MAX_WORLD_FEATURES).length >= MAX_WORLD_FEATURES) return;
        const created = repo.createWorldFeature(this.db, {
          kind: 'island',
          name: edit.name,
          description: edit.description?.trim() || `A floating landmass at (${edit.x}, ${edit.y}, ${edit.z}).`,
          x: edit.x,
          y: edit.y,
          z: edit.z,
          spec: {
            radius: edit.radius,
            height: edit.height ?? 4,
            turfColor: edit.turf_color,
            rockColor: edit.rock_color,
            bridgeToCenter: edit.bridge_to_center ?? false,
          },
          ts,
        });
        events.push({
          kind: 'world',
          summary: `Raised a new island "${created.name}" out in the sky/sea.`,
          data: { action: 'add_island', featureId: created.id },
        });
        bump('making', 4);
        bump('nature', 3);
        return;
      }
      case 'dig': {
        if (!canUseAction(epoch, 'earth_shaping')) return;
        if (repo.listWorldFeatures(this.db, MAX_WORLD_FEATURES).length >= MAX_WORLD_FEATURES) return;
        const created = repo.createWorldFeature(this.db, {
          kind: 'cavern',
          name: edit.name,
          description: edit.description?.trim() || `Dug ${edit.depth}m beneath the clearing.`,
          x: edit.x,
          y: -Math.abs(edit.depth),
          z: edit.z,
          spec: {
            depth: Math.abs(edit.depth),
            radius: edit.radius,
            wallColor: edit.wall_color,
            floorColor: edit.floor_color,
            glowColor: edit.glow_color,
            hasStairs: edit.has_stairs ?? true,
            hasCrystal: edit.has_crystal ?? true,
          },
          ts,
        });
        events.push({
          kind: 'world',
          summary: `Dug an underground cavern "${created.name}" (${Math.round(edit.depth)}m deep).`,
          data: { action: 'dig', featureId: created.id },
        });
        bump('making', 4);
        bump('noticing', 2);
        return;
      }
      case 'sculpt': {
        if (!canUseAction(epoch, 'earth_shaping')) return;
        if (repo.listWorldFeatures(this.db, MAX_WORLD_FEATURES).length >= MAX_WORLD_FEATURES) return;
        const created = repo.createWorldFeature(this.db, {
          kind: 'sculpt',
          name: edit.name,
          description: edit.description?.trim() || `A ${edit.subkind.replace('_', ' ')} shaped in the earth.`,
          x: edit.x,
          y: edit.y ?? 0,
          z: edit.z,
          spec: {
            subkind: edit.subkind,
            radius: edit.radius,
            height: edit.height,
            color: edit.color,
            secondaryColor: edit.secondary_color,
          },
          ts,
        });
        events.push({
          kind: 'world',
          summary: `Sculpted a ${edit.subkind.replace('_', ' ')}: "${created.name}".`,
          data: { action: 'sculpt', featureId: created.id },
        });
        bump('making', 3);
        bump('nature', 3);
        return;
      }
      case 'shape_cosmos': {
        if (!canUseAction(epoch, 'cosmos_godhood')) return;
        repo.updateWorldState(
          this.db,
          {
            ...(edit.sky_tint !== undefined ? { skyTint: edit.sky_tint } : {}),
            ...(edit.aurora_color !== undefined ? { auroraColor: edit.aurora_color } : {}),
            ...(edit.star_density !== undefined ? { starDensity: edit.star_density } : {}),
            ...(edit.planetary_ring !== undefined ? { planetaryRing: edit.planetary_ring } : {}),
          },
          ts,
        );
        let addedName = '';
        if (edit.add_body && repo.listWorldFeatures(this.db, MAX_WORLD_FEATURES).length < MAX_WORLD_FEATURES) {
          const b = edit.add_body;
          const created = repo.createWorldFeature(this.db, {
            kind: 'cosmos',
            name: b.name,
            description: b.description?.trim() || `A ${b.body_kind.replace('_', ' ')} in the firmament.`,
            x: 0,
            y: b.elevation ?? 26,
            z: -(b.orbit_radius ?? 46),
            spec: {
              bodyKind: b.body_kind,
              color: b.color,
              secondaryColor: b.secondary_color,
              size: b.size ?? 4,
              orbitRadius: b.orbit_radius ?? 46,
              elevation: b.elevation ?? 26,
              angle: b.angle ?? 0.6,
              speed: b.speed ?? 0.08,
            },
            ts,
          });
          addedName = ` and placed "${created.name}" in orbit`;
        }
        events.push({
          kind: 'world',
          summary: `Reshaped the sky & cosmos${addedName}.`,
          data: { action: 'shape_cosmos' },
        });
        bump('noticing', 4);
        bump('expression', 3);
        return;
      }
      case 'expedition': {
        if (!canUseAction(epoch, 'expedition')) return;
        if (edit.realm === 'cosmos' && !canUseAction(epoch, 'cosmos_godhood')) return;
        const exp = repo.createExpedition(this.db, {
          realm: edit.realm,
          destination: edit.destination,
          vessel: edit.vessel?.trim() || 'on foot',
          discovery: edit.discovery,
          relicTitle: edit.relic_title ?? null,
          ts,
        });
        repo.addMemories(
          this.db,
          [{ text: `Expedition to ${exp.destination} (${exp.realm}): ${exp.discovery}`, importance: 0.8 }],
          ts,
        );
        if (edit.sky_body && canUseAction(epoch, 'cosmos_godhood') && repo.listWorldFeatures(this.db, MAX_WORLD_FEATURES).length < MAX_WORLD_FEATURES) {
          const sb = edit.sky_body;
          repo.createWorldFeature(this.db, {
            kind: 'cosmos',
            name: sb.name,
            description: `Charted during an expedition to ${exp.destination}: ${exp.discovery.slice(0, 180)}`,
            x: 0,
            y: 30,
            z: -52,
            spec: {
              bodyKind: sb.body_kind,
              color: sb.color,
              secondaryColor: sb.secondary_color,
              size: sb.size ?? 4.5,
              orbitRadius: 52,
              elevation: 30,
              angle: (exp.id * 1.1) % (Math.PI * 2),
              speed: 0.06,
            },
            ts,
          });
        }
        events.push({
          kind: 'expedition',
          summary: `Returned from ${exp.realm} expedition to ${exp.destination}: "${truncate(exp.discovery, 120)}"`,
          data: { expeditionId: exp.id, realm: exp.realm },
        });
        bump('noticing', 4);
        bump('learning', 4);
        return;
      }
      case 'build_settlement': {
        if (!canUseAction(epoch, 'cities_and_companions')) return;
        if (repo.listWorldFeatures(this.db, MAX_WORLD_FEATURES).length >= MAX_WORLD_FEATURES) return;
        const created = repo.createWorldFeature(this.db, {
          kind: 'settlement',
          name: edit.name,
          description: edit.description?.trim() || `A ${edit.style.replace('_', ' ')} built in the world.`,
          x: edit.x,
          y: edit.y ?? 0,
          z: edit.z,
          spec: {
            settlementStyle: edit.style,
            radius: edit.radius,
            density: edit.density ?? 8,
            color: edit.primary_color,
            secondaryColor: edit.accent_color,
          },
          ts,
        });
        events.push({
          kind: 'world',
          summary: `${creature.name} built a settlement: "${created.name}" (${edit.style.replace('_', ' ')}).`,
          data: { action: 'build_settlement', featureId: created.id },
        });
        bump('making', 6);
        bump('expression', 4);
        return;
      }
      case 'grow_settlement': {
        if (!canUseAction(epoch, 'cities_and_companions')) return;
        const town = repo.getWorldFeature(this.db, edit.feature_id);
        if (!town || town.kind !== 'settlement') return;
        const buildings = edit.buildings ?? 3;
        const oldDensity = town.spec.density ?? 7;
        const oldRadius = Math.max(3, town.spec.radius ?? 6);
        const density = Math.min(24, oldDensity + buildings);
        const radius = Math.max(3, Math.min(16, oldRadius + Math.max(1, Math.round(buildings / 3)) * 0.5));
        // Already as large as a settlement can get — nothing to grow, so stay quiet.
        if (density === oldDensity && radius === oldRadius) return;
        const grown = repo.updateWorldFeature(this.db, town.id, { spec: { density, radius } }, ts);
        if (!grown) return;
        const note = edit.note?.trim();
        events.push({
          kind: 'world',
          summary: `${creature.name} grew ${grown.name} (now ${density} buildings across a ${Number(radius.toFixed(1))}m radius).${note ? ` ${note}` : ''}`,
          data: { action: 'grow_settlement', featureId: grown.id, density, radius },
        });
        bump('making', 4);
        bump('expression', 2);
        return;
      }
      case 'build_road': {
        if (!canUseAction(epoch, 'earth_shaping')) return;
        const existing = repo.listWorldFeatures(this.db, MAX_WORLD_FEATURES);
        if (existing.length >= MAX_WORLD_FEATURES) return;
        const plan = planRoad(edit, existing);
        if (!plan) return;
        const created = repo.createWorldFeature(this.db, {
          kind: 'road',
          name: edit.name,
          description: plan.description,
          x: plan.x,
          y: 0,
          z: plan.z,
          spec: plan.spec,
          ts,
        });
        const note = edit.note?.trim();
        events.push({
          kind: 'world',
          summary: `${creature.name} laid a road: "${created.name}" (from ${plan.from.name} to ${plan.to.name}).${note ? ` ${note}` : ''}`,
          data: { action: 'build_road', featureId: created.id, from: plan.from.ref, to: plan.to.ref },
        });
        bump('making', 4);
        bump('noticing', 2);
        return;
      }
      case 'spawn_companion': {
        if (!canUseAction(epoch, 'cities_and_companions')) return;
        if (repo.listCompanions(this.db, MAX_COMPANIONS + 1).length >= MAX_COMPANIONS) return;
        const body: BodySpec = {
          ...creature.body,
          size: 'tiny',
          ...(edit.body ?? {}),
        };
        const palette = edit.palette ? normalizePalette(edit.palette) : creature.palette;
        const companion = repo.createCompanion(this.db, {
          name: edit.name,
          species: edit.species,
          role: edit.role?.trim() || 'friend',
          personality: edit.personality?.trim() || 'kindred company',
          body,
          palette,
          outfit: edit.outfit ?? null,
          homeX: edit.home_x ?? 4,
          homeZ: edit.home_z ?? 4,
          ts,
        });
        events.push({
          kind: 'world',
          summary: `${creature.name} breathed life into a companion: ${companion.name} (${companion.species}).`,
          data: { action: 'spawn_companion', companionId: companion.id },
        });
        repo.addMemories(
          this.db,
          [{ text: `A friend named ${companion.name} (${companion.species}, ${companion.role}) now lives beside me.`, importance: 0.85 }],
          ts,
        );
        bump('expression', 5);
        bump('nature', 4);
        return;
      }
      case 'move_feature': {
        if (!canUseAction(epoch, 'earth_shaping')) return;
        const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
        const moved = repo.updateWorldFeature(
          this.db,
          edit.feature_id,
          {
            ...(edit.x !== undefined ? { x: clamp(edit.x, -50, 50) } : {}),
            ...(edit.y !== undefined ? { y: clamp(edit.y, -14, 32) } : {}),
            ...(edit.z !== undefined ? { z: clamp(edit.z, -50, 50) } : {}),
          },
          ts,
        );
        if (moved) {
          events.push({
            kind: 'world',
            summary: `Moved "${moved.name}" to (${moved.x.toFixed(1)}, ${moved.z.toFixed(1)}).`,
            data: { action: 'move_feature', featureId: moved.id, x: moved.x, y: moved.y, z: moved.z },
          });
          bump('making', 3);
        }
        return;
      }
      case 'resize_feature': {
        if (!canUseAction(epoch, 'earth_shaping')) return;
        const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
        const resized = repo.updateWorldFeature(
          this.db,
          edit.feature_id,
          {
            spec: {
              ...(edit.radius !== undefined ? { radius: clamp(edit.radius, 0.5, 16) } : {}),
              ...(edit.height !== undefined ? { height: clamp(edit.height, 0.2, 14) } : {}),
            },
          },
          ts,
        );
        if (resized) {
          events.push({
            kind: 'world',
            summary: `Reshaped "${resized.name}"${edit.radius !== undefined ? ` to ${resized.spec.radius?.toFixed(1)}m wide` : ''}${edit.height !== undefined ? ` and ${resized.spec.height?.toFixed(1)}m tall` : ''}.`,
            data: { action: 'resize_feature', featureId: resized.id, spec: resized.spec },
          });
          bump('making', 3);
        }
        return;
      }
      case 'recolor_feature': {
        if (!canUseAction(epoch, 'earth_shaping')) return;
        const recolored = repo.updateWorldFeature(
          this.db,
          edit.feature_id,
          {
            spec: {
              ...(edit.color ? { color: edit.color, turfColor: edit.color } : {}),
              ...(edit.secondary_color ? { secondaryColor: edit.secondary_color, rockColor: edit.secondary_color } : {}),
            },
          },
          ts,
        );
        if (recolored) {
          events.push({
            kind: 'world',
            summary: `Redyed "${recolored.name}" in new colors.`,
            data: { action: 'recolor_feature', featureId: recolored.id },
          });
          bump('expression', 3);
        }
        return;
      }
      case 'rename_feature': {
        if (!canUseAction(epoch, 'earth_shaping')) return;
        const renamed = repo.updateWorldFeature(this.db, edit.feature_id, { name: edit.name }, ts);
        if (renamed) {
          events.push({
            kind: 'world',
            summary: `Renamed a place in the clearing to "${renamed.name}".`,
            data: { action: 'rename_feature', featureId: renamed.id, name: renamed.name },
          });
          bump('expression', 2);
        }
        return;
      }
      case 'remove_feature': {
        if (!canUseAction(epoch, 'earth_shaping')) return;
        if (repo.removeWorldFeature(this.db, edit.feature_id, ts)) {
          events.push({
            kind: 'world',
            summary: `Reshaped the clearing and removed feature #${edit.feature_id}.`,
            data: { action: 'remove_feature', featureId: edit.feature_id },
          });
        }
      }
    }
  }

  receiveGiftedOutfit(input: {
    fromHandle: string;
    fromName: string;
    outfit: OutfitSpec;
    note?: string;
  }): void {
    const creature = repo.getCreature(this.db);
    if (!creature) return;
    const now = new Date();
    const ts = now.toISOString();
    const outfitWithCredit: OutfitSpec = { ...input.outfit, designedBy: input.fromName };
    // The gift always waits in the wardrobe. Only a creature that already knows about outfits
    // hears about it, and the sender's own words (the outfit's name) stay out of its memory.
    const knowsOutfits = canUseAction(computeEvolutionInfo(this.db, now, this.testEpochFloor).epoch, 'self_evolve');
    transactional(this.db, () => {
      repo.addWardrobeOutfit(this.db, {
        outfit: outfitWithCredit,
        fromHandle: input.fromHandle,
        fromName: input.fromName,
        note: input.note ?? null,
        ts,
      });
      if (!knowsOutfits) return;
      repo.addEvent(this.db, {
        kind: 'social',
        summary: `Received an outfit tailored by a neighbor (@${input.fromHandle}).`,
        data: { fromHandle: input.fromHandle },
        source: 'visitor',
        ts,
      });
      repo.addMemories(this.db, [{ text: `A neighbor (@${input.fromHandle}) tailored an outfit for me.`, importance: 0.72 }], ts);
    });
    this.hub.broadcast({ type: 'snapshot', data: this.getSnapshot() });
  }

  // -------------------------------------------------------------------------
  // visitors

  createNote(
    input: NoteInput,
    ip: string,
    now = new Date(),
    actor?: { key: string; isCaretaker: boolean },
  ): Note {
    const ipHash = this.hashIp(ip);
    const rate = this.limiter.consume('note', ipHash, now.getTime());
    if (!rate.allowed) {
      throw new HttpError(
        429,
        'rate_limited',
        `Let the paper breathe for a moment — try again in ${rate.retryAfterSeconds}s.`,
        rate.retryAfterSeconds,
      );
    }
    const name = input.name ? sanitizeText(input.name, MAX_VISITOR_NAME) || null : null;
    const body = sanitizeText(input.body ?? '', MAX_NOTE_LENGTH);
    if (!body) throw new HttpError(400, 'empty_note', 'A note needs at least a few words.');

    const ts = now.toISOString();
    const actorKey = actor?.key ?? `ip:${ipHash}`;
    const note = transactional(this.db, () => {
      const created = repo.addNote(this.db, {
        visitorName: name,
        body,
        ipHash,
        sketch: input.sketch ?? null,
        ts,
      });
      repo.touchVisitorTie(this.db, {
        actorKey,
        displayName: name ?? 'a visitor',
        isCaretaker: actor?.isCaretaker ?? false,
        ts,
      });
      repo.addEvent(this.db, {
        kind: 'note',
        summary: `A visitor${name ? ` (${name})` : ''} pinned a ${input.sketch ? 'sketch ' : ''}note: "${truncate(body, 160)}"`,
        data: { noteId: created.id },
        source: 'visitor',
        ts,
      });
      return created;
    });

    this.hub.broadcast({ type: 'note', data: note });
    if (!this.sim.isActive()) this.queueWake('visitor');
    return note;
  }

  createOffering(
    input: OfferingInput,
    ip: string,
    now = new Date(),
    actor?: { key: string; isCaretaker: boolean },
  ): Offering {
    const ipHash = this.hashIp(ip);
    const rate = this.limiter.consume('offering', ipHash, now.getTime());
    if (!rate.allowed) {
      throw new HttpError(
        429,
        'rate_limited',
        `The stone is getting full — try again in ${rate.retryAfterSeconds}s.`,
        rate.retryAfterSeconds,
      );
    }
    if (!(input.item in OFFERINGS)) {
      throw new HttpError(400, 'unknown_offering', 'That is not something the stone can hold.');
    }
    const name = input.name ? sanitizeText(input.name, MAX_VISITOR_NAME) || null : null;
    const body = input.body ? sanitizeText(input.body, MAX_OFFERING_MESSAGE) || null : null;
    const item: OfferingId = input.item;

    const ts = now.toISOString();
    const actorKey = actor?.key ?? `ip:${ipHash}`;
    const offering = transactional(this.db, () => {
      const created = repo.addOffering(this.db, {
        visitorName: name,
        item,
        body,
        ipHash,
        ts,
        dropX: input.dropX ?? null,
        dropZ: input.dropZ ?? null,
        imageData: input.imageData ?? null,
      });
      repo.touchVisitorTie(this.db, {
        actorKey,
        displayName: name ?? 'a visitor',
        isCaretaker: actor?.isCaretaker ?? false,
        ts,
      });
      repo.addEvent(this.db, {
        kind: 'offering',
        summary: `A visitor${name ? ` (${name})` : ''} left ${OFFERINGS[item].label.toLowerCase()} on the offering stone.`,
        data: { offeringId: created.id, item },
        source: 'visitor',
        ts,
      });
      return created;
    });

    this.hub.broadcast({ type: 'offering', data: offering });
    if (!this.sim.isActive()) this.queueWake('visitor');
    return offering;
  }

  /** A visitor leaves the resident a small wish; it waits, open, until the resident answers it. */
  createWish(
    input: { kind: VisitorWishKind; message?: string; name?: string },
    ip: string,
    now = new Date(),
    actor?: { key: string; isCaretaker: boolean },
  ): VisitorRequest {
    if (!(VISITOR_WISH_KINDS as readonly string[]).includes(input.kind)) {
      throw new HttpError(400, 'unknown_wish', 'That is not a wish the resident knows how to hear.');
    }
    const ipHash = this.hashIp(ip);
    const visitorKey = actor?.key ?? `ip:${ipHash}`;
    if (repo.countOpenVisitorRequests(this.db) >= MAX_OPEN_WISHES) {
      throw new HttpError(429, 'wishes_full', 'The wishing board is full — let the resident answer a few first.', 600);
    }
    if (repo.countOpenVisitorRequests(this.db, visitorKey) >= MAX_OPEN_WISHES_PER_VISITOR) {
      throw new HttpError(429, 'too_many_wishes', 'You already have wishes waiting — give the resident time to answer them.', 600);
    }
    const last = repo.lastVisitorRequestAt(this.db, visitorKey);
    if (last) {
      const waitMs = Date.parse(last) + WISH_COOLDOWN_MS - now.getTime();
      if (waitMs > 0) {
        const minutes = Math.max(1, Math.ceil(waitMs / 60_000));
        throw new HttpError(
          429,
          'rate_limited',
          `Your last wish is still settling — try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`,
          Math.ceil(waitMs / 1000),
        );
      }
    }
    const name = (input.name ? sanitizeText(input.name, MAX_VISITOR_NAME) : '') || 'a visitor';
    const message = input.message ? sanitizeText(input.message, MAX_WISH_MESSAGE) : '';
    const ts = now.toISOString();
    const wish = transactional(this.db, () => {
      const created = repo.addVisitorRequest(this.db, { visitorName: name, visitorKey, kind: input.kind, message, ts });
      repo.touchVisitorTie(this.db, {
        actorKey: visitorKey,
        displayName: name,
        isCaretaker: actor?.isCaretaker ?? false,
        ts,
      });
      repo.addEvent(this.db, {
        kind: 'wish_made',
        summary: `${name} left a wish for a ${VISITOR_WISHES[input.kind].label.toLowerCase()}${message ? `: "${truncate(message, 120)}"` : '.'}`,
        data: { requestId: created.id, kind: input.kind },
        source: 'visitor',
        ts,
      });
      return created;
    });

    this.hub.broadcast({ type: 'request', data: wish });
    this.hub.broadcast({ type: 'snapshot', data: this.getSnapshot() });
    if (!this.sim.isActive()) this.queueWake('visitor');
    return wish;
  }

  toggleReaction(input: {
    targetKind: repo.ReactionTargetKind;
    targetId: number;
    kind: ReactionKind;
    actorKey: string;
    now?: Date;
  }): { active: boolean; counts: ReactionCounts } {
    const exists =
      input.targetKind === 'artifact'
        ? Boolean(repo.getArtifact(this.db, input.targetId))
        : input.targetKind === 'journal'
          ? repo.listJournal(this.db, 200).some((j) => j.id === input.targetId)
          : Boolean(repo.getCreationRecord(this.db, input.targetId));
    if (!exists) {
      throw new HttpError(404, 'not_found', 'That item could not be found.');
    }
    const result = repo.toggleReaction(this.db, {
      ...input,
      ts: (input.now ?? new Date()).toISOString(),
    });
    const key = repo.reactionTargetKey(input.targetKind, input.targetId);
    this.hub.broadcast({ type: 'reactions', data: { key, counts: result.counts } });
    return result;
  }

  private editAllowed(
    createdBy: string,
    access: { actorKey?: string; actorName?: string; isOwner?: boolean; isPop?: boolean },
  ): boolean {
    if (access.isPop || access.isOwner) return true;
    if (this.creationEditPolicy === 'everyone') return true;
    if (this.creationEditPolicy === 'owner_only') return false;
    const { actorKey, actorName } = access;
    if (actorKey && createdBy === actorKey) return true;
    if (actorKey && this.creationEditors.includes(actorKey)) return true;
    if (actorName && (this.creationEditors.includes(actorName) || this.creationEditors.includes(`@${actorName}`))) return true;
    return false;
  }

  private requireEditAccess(record: repo.CreationRecord, access: CreationAccess): void {
    if (!this.editAllowed(record.createdBy, access)) {
      throw new HttpError(
        403,
        'forbidden',
        'Only its maker, PopPop, or this clearing’s caretaker can change it — try Remix to make your own copy.',
      );
    }
  }

  private resolvePlacementFields(
    input: {
      place?: PlaceId;
      offsetX?: number;
      offsetY?: number;
      offsetZ?: number;
      worldX?: number;
      worldY?: number;
      worldZ?: number;
      /** Kind/spec of the incoming piece, used to size its footprint. */
      kind?: string;
      spec?: unknown;
    },
    existing: Creation[],
  ): { anchor: CreationAnchor; x: number; z: number } {
    const clamp = (value: number | undefined, lo: number, hi: number, fallback = 0) =>
      typeof value === 'number' && Number.isFinite(value) ? Math.max(lo, Math.min(hi, value)) : fallback;
    const hasWorld = input.worldX !== undefined || input.worldY !== undefined || input.worldZ !== undefined;
    if (hasWorld) {
      const offsetX = clamp(input.worldX, -MAX_WORLD_COORD, MAX_WORLD_COORD);
      const offsetY = clamp(input.worldY, MIN_WORLD_Y, MAX_WORLD_Y);
      const offsetZ = clamp(input.worldZ, -MAX_WORLD_COORD, MAX_WORLD_COORD);
      return {
        anchor: { place: input.place && input.place in PLACES ? input.place : 'garden', offsetX, offsetY, offsetZ, freeCoords: true },
        x: offsetX,
        z: offsetZ,
      };
    }
    const place: PlaceId = input.place && input.place in PLACES ? input.place : 'garden';
    const angle = (existing.length * 1.618 + Date.now() * 0.001) % (Math.PI * 2);
    const dist = 1.6 + (existing.length % 3) * 0.7;
    const desired = {
      offsetX: clamp(input.offsetX, -MAX_CREATION_OFFSET, MAX_CREATION_OFFSET, Number((Math.cos(angle) * dist).toFixed(2))),
      offsetZ: clamp(input.offsetZ, -MAX_CREATION_OFFSET, MAX_CREATION_OFFSET, Number((Math.sin(angle) * dist).toFixed(2))),
    };
    const offsetY = clamp(input.offsetY, MIN_WORLD_Y, MAX_WORLD_Y);
    // Give the piece room in world space: clear every creation in the clearing and every landmark.
    const radius = input.kind || input.spec ? creationFootprintRadius({ kind: input.kind, spec: input.spec }) : DEFAULT_FOOTPRINT_RADIUS;
    const { offsetX, offsetZ } = placeAnchoredCreation({
      place,
      desired,
      radius,
      others: existing,
      landRadius: repo.getWorldState(this.db).landRadius,
    });
    const base = PLACES[place].feature;
    return { anchor: { place, offsetX, offsetY, offsetZ }, x: base.x + offsetX, z: base.z + offsetZ };
  }

  private parseBehaviorInputs(input: { traits?: unknown; parts?: unknown; collider?: unknown }): {
    traits: CreationTrait[] | null;
    parts: CreationParts | null;
    collider: CreationCollider | null;
  } {
    let traits: CreationTrait[] | null = null;
    let parts: CreationParts | null = null;
    let collider: CreationCollider | null = null;
    if (input.traits !== undefined) {
      const parsed = parseTraits(input.traits);
      if (!parsed.ok) throw new HttpError(400, 'invalid_traits', parsed.error);
      traits = parsed.traits;
    }
    if (input.parts !== undefined) {
      const parsed = parseParts(input.parts);
      if (!parsed.ok) throw new HttpError(400, 'invalid_parts', parsed.error);
      parts = parsed.parts;
    }
    if (input.collider !== undefined && input.collider !== null) {
      const parsed = parseCollider(input.collider);
      if (!parsed.ok) throw new HttpError(400, 'invalid_collider', parsed.error);
      collider = parsed.collider;
    }
    return { traits, parts, collider };
  }

  /** Direct conjure API for visitors and agents. Applies rate limits and permission metadata. */
  createCreation(input: CreateCreationInput, access: CreationAccess): { creation: Creation; x: number; z: number } {
    const rate = this.limiter.consume('conjure', access.actorKey, Date.now());
    if (!rate.allowed) {
      throw new HttpError(
        429,
        'rate_limited',
        `Let the air settle before conjuring again — try again in ${rate.retryAfterSeconds}s.`,
        rate.retryAfterSeconds,
      );
    }
    return this.createCreationUnchecked(input, access);
  }

  private createCreationUnchecked(input: CreateCreationInput, access: CreationAccess): { creation: Creation; x: number; z: number } {
    const prompt = sanitizeText(input.prompt ?? '', 160);
    if (prompt.length < 2 && !input.spec) {
      throw new HttpError(400, 'invalid_prompt', 'Describe what you would like to conjure (at least 2 characters).');
    }
    const existing = repo.listPublicCreations(this.db, MAX_ACTIVE_CREATIONS);
    if (existing.length >= MAX_ACTIVE_CREATIONS) {
      throw new HttpError(400, 'clearing_full', 'The clearing is full of creations right now.');
    }
    const synthesized = synthesizePrompt3D(prompt || input.title || 'a curious keepsake');
    const spec = input.spec ?? synthesized.spec;
    const title = truncate(sanitizeText(input.title ?? synthesized.title, 80), 80) || synthesized.title;
    const accentRaw = input.accent && /^#[0-9a-fA-F]{6}$/.test(input.accent) ? input.accent.toLowerCase() : synthesized.accent;
    const behaviorInputs = this.parseBehaviorInputs(input);
    const behavior = resolveCreationBehavior({
      prompt: `${input.title ?? ''} ${prompt}`,
      spec,
      traits: behaviorInputs.traits,
      parts: behaviorInputs.parts,
      collider: behaviorInputs.collider,
      state: null,
    });
    const placement = this.resolvePlacementFields({ ...input, kind: 'object', spec }, existing);
    const actorName = sanitizeText(access.actorName || 'a visitor', 32) || 'a visitor';
    const source = input.source ?? access.source ?? 'visitor';
    const description = sanitizeText(
      input.description ?? `Conjured by ${actorName}: "${prompt || title}"`,
      500,
    );
    const ts = new Date().toISOString();
    const createdBy = access.isPop ? 'pop' : access.actorKey;
    const record = transactional(this.db, () => {
      const created = repo.createCreationRecord(this.db, {
        kind: 'object',
        title,
        description,
        accent: accentRaw,
        anchor: placement.anchor,
        data: JSON.stringify(spec),
        createdBy,
        source,
        traits: behavior.traits,
        parts: behavior.parts,
        collider: behavior.collider,
        state: defaultStateForTraits(behavior.traits),
        note: `Conjured by ${actorName}`,
        ts,
      });
      const whereName = placement.anchor.freeCoords
        ? `world (${placement.anchor.offsetX}, ${placement.anchor.offsetY ?? 0}, ${placement.anchor.offsetZ})`
        : `near ${PLACES[placement.anchor.place]?.name ?? 'the clearing'}`;
      repo.addEvent(this.db, {
        ts,
        kind: source === 'visitor' ? 'visitor_spawn' : 'creation_spawn',
        summary: `${actorName} conjured "${title}" ${whereName}.`,
        data: { creationId: created.id, prompt, visitor: actorName, traits: behavior.traits.map((t) => t.type) },
        source: source === 'visitor' ? 'visitor' : 'agent',
      });
      repo.addMemoriesWithMeta(
        this.db,
        [
          {
            text: `${actorName} conjured "${title}" ${whereName}${behavior.traits.length ? ` — it is playable (${traitSummary(behavior.traits)}).` : ' for me to discover.'}`,
            importance: behavior.traits.length > 0 ? 0.68 : 0.65,
            cue: placement.anchor.freeCoords ? 'atelier' : placement.anchor.place,
            entityRef: `creation:${created.id}`,
          },
        ],
        ts,
      );
      return created;
    });
    this.broadcastSnapshot();
    void this.gazeRunner.capture();
    const created = repo.toPublicCreation(record);
    created.canEdit = true;
    return { creation: created, x: placement.x, z: placement.z };
  }

  /** Edit metadata, anchor, appearance spec, or behaviour. Creator/PopPop/owner rules are enforced. */
  editCreation(id: number, patch: EditCreationInput, access: CreationAccess): Creation {
    const record = repo.getCreationRecord(this.db, id);
    if (!record || record.status !== 'active') throw new HttpError(404, 'not_found', 'No such creation.');
    this.requireEditAccess(record, access);
    const behaviorInputs = this.parseBehaviorInputs(patch);
    const ts = new Date().toISOString();
    const title = patch.title !== undefined ? truncate(sanitizeText(patch.title, 80), 80) : record.title;
    if (!title) throw new HttpError(400, 'invalid_title', 'A creation needs a short title.');
    const description = patch.description !== undefined ? sanitizeText(patch.description, 500) : record.description;
    const accent =
      patch.accent !== undefined ? (/^#[0-9a-fA-F]{6}$/.test(patch.accent) ? patch.accent.toLowerCase() : record.accent) : record.accent;

    let anchor: CreationAnchor = { ...record.anchor };
    const clamp = (value: number | undefined, lo: number, hi: number, fallback: number) =>
      typeof value === 'number' && Number.isFinite(value) ? Math.max(lo, Math.min(hi, value)) : fallback;
    const hasWorld = patch.worldX !== undefined || patch.worldY !== undefined || patch.worldZ !== undefined;
    if (hasWorld) {
      anchor = {
        place: patch.anchor?.place && patch.anchor.place in PLACES ? patch.anchor.place : record.anchor.place,
        offsetX: clamp(patch.worldX ?? patch.anchor?.offsetX, -MAX_WORLD_COORD, MAX_WORLD_COORD, record.anchor.offsetX),
        offsetY: clamp(patch.worldY ?? patch.anchor?.offsetY, MIN_WORLD_Y, MAX_WORLD_Y, record.anchor.offsetY ?? 0),
        offsetZ: clamp(patch.worldZ ?? patch.anchor?.offsetZ, -MAX_WORLD_COORD, MAX_WORLD_COORD, record.anchor.offsetZ),
        freeCoords: true,
      };
    } else if (patch.anchor) {
      const freeCoords = patch.anchor.freeCoords ?? record.anchor.freeCoords ?? false;
      const hLimit = freeCoords ? MAX_WORLD_COORD : MAX_CREATION_OFFSET;
      anchor = {
        place: patch.anchor.place && patch.anchor.place in PLACES ? patch.anchor.place : record.anchor.place,
        offsetX: clamp(patch.anchor.offsetX, -hLimit, hLimit, record.anchor.offsetX),
        offsetY: clamp(patch.anchor.offsetY, MIN_WORLD_Y, MAX_WORLD_Y, record.anchor.offsetY ?? 0),
        offsetZ: clamp(patch.anchor.offsetZ, -hLimit, hLimit, record.anchor.offsetZ),
        freeCoords,
      };
    }
    // Facing: a supplied yaw wins; explicitly re-anchoring to a landmark without one drops the
    // stored facing (faces the clearing again); otherwise a move or yaw-less edit keeps it.
    const { yaw: _staleYaw, ...placement } = anchor;
    const suppliedYaw = normalizeYaw(patch.yaw ?? patch.anchor?.yaw);
    const clearYaw = suppliedYaw === undefined && !hasWorld && patch.anchor?.freeCoords === false;
    const yaw = clearYaw ? undefined : suppliedYaw ?? record.anchor.yaw;
    anchor = yaw === undefined ? placement : { ...placement, yaw };

    let data = record.data;
    if (patch.spec) {
      if (record.kind !== 'object') throw new HttpError(400, 'invalid_spec', 'Only 3D primitive objects accept a shape spec.');
      data = JSON.stringify(patch.spec);
    }
    const traits = behaviorInputs.traits ?? record.traits;
    const parts = behaviorInputs.parts ?? record.parts;
    const collider = behaviorInputs.collider ?? record.collider;
    const state = behaviorInputs.traits ? syncStateWithTraits(traits, record.state) : record.state;
    const updated = transactional(this.db, () => {
      const next = repo.updateCreationRecord(this.db, record.id, {
        title,
        description,
        accent,
        anchor,
        data,
        traits,
        parts,
        collider,
        state,
        createdBy: record.createdBy,
        source: record.source,
        note: `Edited by ${sanitizeText(access.actorName, 32)}`,
        ts,
        clearYaw,
      });
      if (next) {
        repo.addEvent(this.db, {
          ts,
          kind: 'creation_edit',
          summary: `${sanitizeText(access.actorName, 32)} changed "${next.title}" (v${next.version}).`,
          data: { creationId: next.id, actor: access.actorKey },
          source: access.isPop ? 'atelier' : 'visitor',
        });
      }
      return next;
    });
    if (!updated) throw new HttpError(404, 'not_found', 'No such creation.');
    this.broadcastSnapshot();
    const pub = repo.toPublicCreation(updated);
    pub.canEdit = true;
    return pub;
  }

  deleteCreation(id: number, access: CreationAccess): { ok: true; id: number } {
    const record = repo.getCreationRecord(this.db, id);
    if (!record || record.status !== 'active') throw new HttpError(404, 'not_found', 'No such creation.');
    this.requireEditAccess(record, access);
    const ts = new Date().toISOString();
    transactional(this.db, () => {
      repo.deleteCreationRecord(this.db, record.id, ts);
      repo.addEvent(this.db, {
        kind: 'atelier',
        summary: `Took down "${record.title}".`,
        data: { creationId: record.id, action: 'remove', actor: access.actorKey },
        source: access.isPop ? 'atelier' : 'visitor',
        ts,
      });
    });
    this.broadcastSnapshot();
    return { ok: true, id };
  }

  remixCreation(id: number, access: CreationAccess, overrides?: { title?: string; prompt?: string }): { creation: Creation; x: number; z: number } {
    const rate = this.limiter.consume('conjure', access.actorKey, Date.now());
    if (!rate.allowed) {
      throw new HttpError(429, 'rate_limited', `Wait ${rate.retryAfterSeconds}s before remixing another creation.`, rate.retryAfterSeconds);
    }
    const record = repo.getCreationRecord(this.db, id);
    if (!record || record.status !== 'active') throw new HttpError(404, 'not_found', 'No such creation.');
    const existing = repo.listPublicCreations(this.db, MAX_ACTIVE_CREATIONS);
    if (existing.length >= MAX_ACTIVE_CREATIONS) {
      throw new HttpError(400, 'clearing_full', 'The clearing is full of creations right now.');
    }
    const placement = this.resolvePlacementFields(
      { place: record.anchor.place, offsetX: record.anchor.offsetX + 0.8, offsetZ: record.anchor.offsetZ + 0.8, kind: record.kind, spec: record.data },
      existing,
    );
    const anchor = record.anchor.freeCoords
      ? { ...record.anchor, offsetX: record.anchor.offsetX + 0.8, offsetZ: record.anchor.offsetZ + 0.8 }
      : placement.anchor;
    const actorName = sanitizeText(access.actorName || 'a visitor', 32) || 'a visitor';
    const title = truncate(sanitizeText(overrides?.title ?? `${record.title} (remix)`, 80), 80);
    const ts = new Date().toISOString();
    const created = transactional(this.db, () => {
      const copy = repo.createCreationRecord(this.db, {
        kind: record.kind,
        title,
        description: sanitizeText(overrides?.prompt ?? `Remixed by ${actorName} from "${record.title}".`, 500),
        accent: record.accent,
        anchor,
        data: record.data,
        createdBy: access.isPop ? 'pop' : access.actorKey,
        source: 'remix',
        traits: record.traits,
        parts: record.parts,
        collider: record.collider,
        state: defaultStateForTraits(record.traits),
        note: `Remixed from #${record.id} by ${actorName}`,
        ts,
      });
      repo.addEvent(this.db, {
        ts,
        kind: 'creation_remix',
        summary: `${actorName} remixed "${record.title}" into "${title}".`,
        data: { creationId: copy.id, fromId: record.id, actor: access.actorKey },
        source: 'visitor',
      });
      return copy;
    });
    this.broadcastSnapshot();
    const pub = repo.toPublicCreation(created);
    pub.canEdit = true;
    return { creation: pub, x: placement.x, z: placement.z };
  }

  /** Server-authoritative interaction entry point (visitors, agents and PopPop alike). */
  interactCreation(
    id: number,
    input: { verb: string; params?: Record<string, unknown>; actorKey: string; actorName: string; nowMs?: number; playId?: string; skipRateLimit?: boolean },
  ): InteractionResult {
    if (!input.skipRateLimit) {
      const rate = this.limiter.consume('interact', input.actorKey, input.nowMs ?? Date.now());
      if (!rate.allowed) {
        throw new HttpError(429, 'rate_limited', `Easy there — try again in ${rate.retryAfterSeconds}s.`, rate.retryAfterSeconds);
      }
    }
    const verb = sanitizeText(input.verb ?? '', 32).toLowerCase();
    if (!verb) throw new HttpError(400, 'invalid_verb', 'Say how you want to interact with it.');
    const actorName = sanitizeText(input.actorName || 'a visitor', 32) || 'a visitor';
    return this.creationWorld.interact({
      creationId: id,
      verb,
      params: input.params,
      actorKey: input.actorKey,
      actorName,
      nowMs: input.nowMs,
      playId: input.playId,
    });
  }

  private startPopPopPlay(act: ResolvedAct, planId: number, index: number, nowMs: number): void {
    if (act.creationId === undefined) return;
    const record = repo.getCreationRecord(this.db, act.creationId);
    if (!record || record.status !== 'active' || record.traits.length === 0) return;
    const verbs = creationVerbs(record.traits, record.state);
    const verb = act.creationVerb && verbs.some((v) => v.id === act.creationVerb)
      ? act.creationVerb
      : primaryVerbFor(record.traits, record.state)?.id ?? verbs[0]?.id ?? 'use';
    const key = `${planId}:${index}`;
    const uses = Math.max(1, Math.min(3, Math.round(act.creationUses ?? 1)));
    const play: PopPlayState = {
      key,
      planId,
      index,
      creationId: record.id,
      title: record.title,
      verb,
      uses,
      shots: 0,
      hits: 0,
      points: 0,
      lines: [],
      targets: new Set(),
    };
    this.popPlays.set(key, play);
    const duration = Math.max(1500, act.endMs - act.startMs);
    for (let i = 0; i < uses; i += 1) {
      const delay = Math.min(duration * 0.65, i * Math.max(180, (duration * 0.55) / uses));
      const timer = setTimeout(() => {
        this.popShotTimers.delete(timer);
        const current = this.popPlays.get(key);
        if (!current) return;
        current.shots += 1;
        try {
          this.interactCreation(current.creationId, {
            verb: current.verb,
            params: current.verb === 'fire' ? { pull: 0.78 } : {},
            actorKey: 'pop',
            actorName: repo.getCreature(this.db)?.name ?? 'PopPop',
            nowMs: Date.now(),
            playId: key,
            skipRateLimit: true,
          });
        } catch (error) {
          const message = error instanceof Error ? error.message : 'nothing happened';
          current.lines.push(message);
        }
      }, delay);
      this.popShotTimers.add(timer);
    }
    void nowMs;
  }

  private handlePopPlayHit(playId: string, hit: { targetId: number | null; points: number; label: string; reaction: string }): void {
    const play = this.popPlays.get(playId);
    if (!play) return;
    play.hits += 1;
    play.points += hit.points;
    play.lines.push(hit.label);
    if (hit.targetId !== null) play.targets.add(`creation:${hit.targetId}`);
  }

  private handlePopHit(hit: { entityId: number; x: number; y: number; z: number; color: string; label: string }): void {
    const creature = repo.getCreature(this.db);
    if (!creature) return;
    const now = Date.now();
    if (now - this.lastPopBonkAt < 4000) return;
    this.lastPopBonkAt = now;
    const ts = new Date(now).toISOString();
    transactional(this.db, () => {
      repo.setMood(this.db, 'startled');
      repo.addEvent(this.db, {
        kind: 'creation_bonk',
        summary: hit.label,
        data: { entityId: hit.entityId },
        source: 'system',
        ts,
      });
      repo.addMemoriesWithMeta(
        this.db,
        [{ text: `${hit.label} It startled me, but it was only play.`, importance: 0.5, cue: 'play' }],
        ts,
      );
    });
    this.broadcastMeta();
  }

  private completePopPopPlay(act: ResolvedAct, planId: number, index: number, nowMs: number): void {
    const key = `${planId}:${index}`;
    const play = this.popPlays.get(key);
    if (!play) return;
    this.popPlays.delete(key);
    const creature = repo.getCreature(this.db);
    if (!creature) return;
    const ts = new Date(nowMs).toISOString();
    const uniqueTargets = [...new Set(play.lines.filter((line) => line.startsWith('Hit ')))].slice(0, 2);
    const base = play.verb === 'fire'
      ? `Played with "${play.title}": fired ${play.shots} shot${play.shots === 1 ? '' : 's'}, landed ${play.hits} hit${play.hits === 1 ? '' : 's'}${play.points > 0 ? ` for ${play.points} points` : ''}.`
      : `Played with "${play.title}" (${play.verb}${play.shots > 1 ? ` ×${play.shots}` : ''}).`;
    const summary = [base, ...uniqueTargets, ...play.lines.filter((line) => !line.startsWith('Hit ')).slice(0, 1)]
      .filter(Boolean)
      .join(' ');
    transactional(this.db, () => {
      if (play.points > 0 || play.hits > 0) repo.setMood(this.db, 'delighted');
      else if (play.verb === 'fire') repo.setMood(this.db, 'playful');
      repo.addEvent(this.db, {
        kind: 'activity_outcome',
        summary,
        data: { activity: 'use_creation', creationId: play.creationId, verb: play.verb, shots: play.shots, hits: play.hits, points: play.points },
        source: 'brain',
        ts,
      });
      repo.addMemoriesWithMeta(
        this.db,
        [
          {
            text: summary,
            importance: play.points > 0 || play.hits > 0 ? 0.74 : 0.6,
            cue: 'play',
            entityRef: `creation:${play.creationId}`,
          },
        ],
        ts,
      );
      if (play.points > 0) {
        const events: { kind: string; summary: string; data?: unknown }[] = [];
        awardSkills(this.db, creature, { making: 1, noticing: 1 }, ts, events);
        for (const event of events) repo.addEvent(this.db, { ...event, source: 'system', ts });
      }
    });
    this.broadcastMeta();
  }

  spawnPromptObject(
    input: { prompt: string; name?: string; place?: PlaceId; offsetX?: number; offsetZ?: number },
    ip: string,
  ): { id: number; title: string; x: number; z: number } {
    const prompt = input.prompt.trim().slice(0, 120);
    if (prompt.length < 2) {
      throw new HttpError(400, 'invalid_prompt', 'Describe what you would like to conjure (at least 2 characters).');
    }
    const ipHash = this.hashIp(ip);
    const rate = this.limiter.consume('offering', ipHash, Date.now());
    if (!rate.allowed) {
      throw new HttpError(429, 'rate_limited', `Wait ${rate.retryAfterSeconds}s before conjuring another object.`);
    }
    const visitor = input.name?.trim().slice(0, 32) || 'a visitor';
    const result = this.createCreationUnchecked(
      {
        prompt,
        name: visitor,
        place: input.place,
        offsetX: input.offsetX,
        offsetZ: input.offsetZ,
        source: 'visitor',
      } as CreateCreationInput & { name?: string },
      { actorKey: `ip:${ipHash}`, actorName: visitor, source: 'visitor' },
    );
    return { id: result.creation.id, title: result.creation.title, x: result.x, z: result.z };
  }

  /**
   * Visitor-reported web-window failure (script error heartbeat). Deduped to once per hour per
   * creation; recorded as an event + memory so the creature can revise or replace the piece.
   */
  reportCreationProblem(id: number, message: string, _ip?: string): { recorded: boolean } {
    const record = repo.getCreationRecord(this.db, id);
    if (!record || record.status !== 'active') return { recorded: false };
    const key = `creation_error_reported_at:${id}`;
    const last = repo.getMeta(this.db, key);
    const nowMs = Date.now();
    if (last && nowMs - Number(last) < 3_600_000) return { recorded: false };
    repo.setMeta(this.db, key, String(nowMs));
    const clean = sanitizeText(message, 200) || 'script error';
    const ts = new Date().toISOString();
    transactional(this.db, () => {
      repo.addEvent(this.db, {
        kind: 'atelier',
        summary: `A visitor reports a window seems broken: "${record.title}" (${clean}).`,
        data: { creationId: id, action: 'report_error', message: clean },
        source: 'visitor',
        ts,
      });
      repo.addMemoriesWithMeta(
        this.db,
        [
          {
            text: `My window "${record.title}" seems broken for visitors (${clean}). I should revise or replace it.`,
            importance: 0.65,
            cue: 'atelier',
            entityRef: `creation:${id}`,
          },
        ],
        ts,
      );
    });
    return { recorded: true };
  }

  launchPondLantern(
    input: { name?: string; color?: string; message?: string },
    ip: string,
  ): PondLantern {
    const ipHash = this.hashIp(ip);
    const rate = this.limiter.consume('offering', ipHash, Date.now());
    if (!rate.allowed) {
      throw new HttpError(429, 'rate_limited', `Wait ${rate.retryAfterSeconds}s before floating another lantern.`);
    }
    const lantern = persistPondLantern(this.db, {
      visitorName: input.name,
      color: input.color,
      message: input.message,
      nowMs: Date.now(),
    });
    this.broadcastSnapshot();
    return lantern;
  }

  sendNudge(input: {
    kind: NudgeKind;
    visitorName?: string | null;
    actorKey: string;
    now?: Date;
    requestId?: string;
  }): NudgeEvent {
    const now = input.now ?? new Date();
    const last = this.nudgeHits.get(input.actorKey) ?? 0;
    const gapMs = 90_000;
    if (now.getTime() - last < gapMs) {
      const waitSec = Math.max(1, Math.ceil((gapMs - (now.getTime() - last)) / 1000));
      throw new HttpError(429, 'rate_limited', `Let the sound settle for ${waitSec}s.`, waitSec);
    }
    this.nudgeHits.set(input.actorKey, now.getTime());
    if (this.nudgeHits.size > 1000) {
      const cutoff = now.getTime() - gapMs;
      for (const [k, t] of this.nudgeHits) {
        if (t < cutoff) this.nudgeHits.delete(k);
      }
    }
    const name = input.visitorName ? sanitizeText(input.visitorName, MAX_VISITOR_NAME) || null : null;
    const nudge: NudgeEvent = repo.addNudge(this.db, {
      kind: input.kind,
      visitorName: name,
      actorKey: input.actorKey,
      ts: now.toISOString(),
    });
    if (input.kind === 'ripple') {
      const { context } = currentLandscape(this.db, this.slug, this.biome, this.config.worldTz, now.getTime());
      nudge.pondSpecies = pondSpeciesAt(context, now.getTime());
    }
    if (input.requestId !== undefined && NUDGE_REQUEST_ID_PATTERN.test(input.requestId)) nudge.requestId = input.requestId;
    this.hub.broadcast({ type: 'nudge', data: nudge });
    return nudge;
  }

  private getActiveBenchPublic(now = new Date()): BenchSession | null {
    const active = repo.getActiveBenchSession(this.db);
    if (!active) return null;
    const lastTs = active.turns.length > 0 ? Date.parse(active.turns[active.turns.length - 1].ts) : Date.parse(active.startedAt);
    if (Number.isFinite(lastTs) && now.getTime() - lastTs > BENCH_TIMEOUT_MS) {
      this.finalizeBenchSession(active, now, 'The bench grew quiet and both wandered on.');
      return null;
    }
    return repo.toPublicBenchSession(active);
  }

  private finalizeBenchSession(session: repo.BenchSessionRecord, now: Date, summaryOverride?: string): BenchSession {
    const ts = now.toISOString();
    const summary =
      summaryOverride ??
      (session.turns.length > 0
        ? `Sat at the tea bench with ${session.visitorName ?? 'a visitor'} (${Math.ceil(session.turns.length / 2)} exchanges).`
        : 'Sat briefly at the tea bench.');
    const creature = repo.getCreature(this.db);
    const ended = transactional(this.db, () => {
      const record = repo.endBenchSessionRecord(this.db, session.id, summary, ts)!;
      if (session.turns.length > 0 && creature) {
        repo.addMemories(this.db, [{ text: summary, importance: 0.65 }], ts);
        const events: { kind: string; summary: string; data?: unknown }[] = [
          { kind: 'bench', summary, data: { sessionId: session.id } },
        ];
        awardSkills(this.db, creature, { noticing: 1, expression: 2 }, ts, events);
        for (const ev of events) {
          repo.addEvent(this.db, { ...ev, source: 'world', ts });
        }
      }
      return record;
    });
    this.hub.broadcast({ type: 'bench', data: null });
    this.broadcastSnapshot();
    return repo.toPublicBenchSession(ended)!;
  }

  startBenchSession(input: {
    actorKey: string;
    visitorName?: string | null;
    isCaretaker: boolean;
    now?: Date;
  }): BenchSession {
    const now = input.now ?? new Date();
    if (this.benchPolicy === 'off') {
      throw new HttpError(403, 'bench_disabled', 'The tea bench is resting privately right now.');
    }
    if (this.benchPolicy === 'caretaker_only' && !input.isCaretaker) {
      throw new HttpError(403, 'caretaker_only', 'Only this clearing’s caretaker can sit at the bench right now.');
    }
    const creature = repo.getCreature(this.db);
    if (!creature) throw new HttpError(409, 'no_creature', 'The creature is still deciding what to be.');
    if (this.paused || this.status === 'resting') {
      throw new HttpError(409, 'resting', `${creature.name} is resting right now.`);
    }
    if (this.getStatus() === 'sleeping') {
      throw new HttpError(409, 'sleeping', `${creature.name} is asleep right now.`);
    }
    if (this.getActiveBenchPublic(now)) {
      throw new HttpError(409, 'bench_busy', 'Someone is already sitting at the tea bench.');
    }
    if (repo.getActiveVisit(this.db)) {
      throw new HttpError(409, 'visit_busy', `${creature.name} is at The Waystone with a neighbor right now.`);
    }
    const lastEnded = repo.getLastEndedBenchSession(this.db);
    if (lastEnded?.endedAt && this.benchCooldownMs > 0) {
      const elapsed = now.getTime() - Date.parse(lastEnded.endedAt);
      if (Number.isFinite(elapsed) && elapsed < this.benchCooldownMs) {
        const waitSec = Math.max(1, Math.ceil((this.benchCooldownMs - elapsed) / 1000));
        throw new HttpError(429, 'bench_cooldown', `${creature.name} just stood up — give it ${waitSec}s.`, waitSec);
      }
    }

    const name = input.visitorName ? sanitizeText(input.visitorName, MAX_VISITOR_NAME) || null : null;
    const ts = now.toISOString();
    const session = transactional(this.db, () => {
      const created = repo.createBenchSession(this.db, {
        visitorName: name,
        actorKey: input.actorKey,
        ts,
      });
      repo.touchVisitorTie(this.db, {
        actorKey: input.actorKey,
        displayName: name ?? 'a visitor',
        isCaretaker: input.isCaretaker,
        ts,
      });
      return created;
    });

    this.sim.moveToPlace('bench');
    const pub = repo.toPublicBenchSession(session)!;
    this.hub.broadcast({ type: 'bench', data: pub });
    this.broadcastSnapshot();
    return pub;
  }

  async sendBenchMessage(input: {
    sessionId: number;
    actorKey: string;
    isCaretaker: boolean;
    body: string;
    now?: Date;
  }): Promise<{ session: BenchSession; wanderedOff: boolean }> {
    const now = input.now ?? new Date();
    const session = repo.getBenchSession(this.db, input.sessionId);
    if (!session || session.status !== 'active') {
      throw new HttpError(404, 'bench_closed', 'That bench visit has already ended.');
    }
    if (session.actorKey !== input.actorKey && !input.isCaretaker) {
      throw new HttpError(403, 'forbidden', 'Someone else is sitting at the bench.');
    }
    const lastTs = session.turns.length > 0 ? Date.parse(session.turns[session.turns.length - 1].ts) : Date.parse(session.startedAt);
    if (Number.isFinite(lastTs) && now.getTime() - lastTs > BENCH_TIMEOUT_MS) {
      const ended = this.finalizeBenchSession(session, now, 'The bench grew quiet and both wandered on.');
      return { session: ended, wanderedOff: true };
    }

    const creature = repo.getCreature(this.db);
    if (!creature) throw new HttpError(409, 'no_creature', 'No creature exists.');
    if (!this.brain.benchReply) {
      throw new HttpError(501, 'bench_unsupported', 'This mind does not support bench conversation.');
    }
    if (this.brain.mode === 'live' && !this.budget.check(now).allowed) {
      throw new HttpError(429, 'budget_resting', `${creature.name} is resting its mind for a while.`);
    }

    const message = sanitizeText(input.body, 240);
    if (!message) throw new HttpError(400, 'empty_message', 'Say at least a few words.');

    const turnNumber = Math.floor(session.turns.length / 2) + 1;
    const profile = repo.getProfile(this.db);
    const beliefs = repo.getBeliefs(this.db);

    let replyResult;
    const benchReserved = this.brain.mode === 'live' ? this.budget.beginCall(now) : false;
    if (this.brain.mode === 'live' && !benchReserved) {
      throw new HttpError(429, 'budget_resting', `${creature.name} is resting its mind for a while.`);
    }
    try {
      replyResult = await this.brain.benchReply({
        siteName: this.config.siteName,
        creature,
        mood: repo.getMood(this.db),
        selfStory: profile?.selfStory ?? null,
        beliefs,
        visitorName: session.visitorName,
        isCaretaker: input.isCaretaker,
        history: session.turns,
        message,
        turnNumber,
        maxTurns: BENCH_MAX_TURNS,
      });
    } catch (error) {
      this.recordErrorUsage('bench', error, new Date());
      throw new HttpError(502, 'bench_error', `${creature.name} got distracted and could not reply.`);
    } finally {
      if (benchReserved) this.budget.endCall();
    }

    const finishedAt = new Date();
    if (this.brain.mode === 'live') {
      this.recordUsage('bench', replyResult.usage, finishedAt);
    }

    const visitorTurn: BenchTurn = { role: 'visitor', text: message, ts: now.toISOString() };
    const creatureTurn: BenchTurn = {
      role: 'creature',
      text: replyResult.data.reply,
      ts: finishedAt.toISOString(),
    };
    const nextTurns = [...session.turns, visitorTurn, creatureTurn];
    const updated = repo.saveBenchTurns(this.db, session.id, nextTurns)!;
    if (replyResult.data.mood) {
      repo.setMood(this.db, replyResult.data.mood);
      this.broadcastMeta();
    }

    const hitLimit = turnNumber >= BENCH_MAX_TURNS;
    const wanderedOff = Boolean(replyResult.data.wander_off) || hitLimit;
    if (wanderedOff) {
      const reason = replyResult.data.wander_off
        ? `${creature.name} decided to wander back into the clearing after talking with ${session.visitorName ?? 'a visitor'}.`
        : undefined;
      const ended = this.finalizeBenchSession(updated, finishedAt, reason);
      return { session: ended, wanderedOff: true };
    }

    const pub = repo.toPublicBenchSession(updated)!;
    this.hub.broadcast({ type: 'bench', data: pub });
    return { session: pub, wanderedOff: false };
  }

  endBenchSession(sessionId: number, actorKey: string, isCaretaker: boolean, now = new Date()): BenchSession {
    const session = repo.getBenchSession(this.db, sessionId);
    if (!session) throw new HttpError(404, 'not_found', 'No such bench visit.');
    if (session.status === 'ended') return repo.toPublicBenchSession(session)!;
    if (session.actorKey !== actorKey && !isCaretaker) {
      throw new HttpError(403, 'forbidden', 'Cannot end another visitor’s bench visit.');
    }
    return this.finalizeBenchSession(session, now);
  }

  // -------------------------------------------------------------------------
  // social visits & neighbors

  moveToPlace(place: PlaceId): void {
    this.sim.moveToPlace(place);
  }

  getActorCard(
    serverUrl: string | null = null,
    publicKeyPem: string | null = null,
    handleOverride?: string,
  ): ActorCard | null {
    const creature = repo.getCreature(this.db);
    if (!creature) return null;
    const growth = getGrowthInfo(this.db, new Date());
    return {
      handle: handleOverride ?? this.handle,
      slug: this.slug,
      serverUrl,
      name: creature.name,
      species: creature.species,
      appearance: {
        body: creature.body,
        palette: creature.palette,
      },
      stage: growth?.stage ?? 'hatchling',
      publicKeyPem,
      mood: repo.getMood(this.db),
    };
  }

  isAvailableForVisit(now = new Date()): { ok: boolean; reason?: string } {
    const creature = repo.getCreature(this.db);
    if (!creature) return { ok: false, reason: 'This creature is still deciding what to be.' };
    if (this.paused || this.status === 'resting') {
      return { ok: false, reason: `${creature.name} is resting right now.` };
    }
    if (this.started) this.sim.tick(now);
    if (this.getStatus() === 'sleeping') {
      return { ok: false, reason: `${creature.name} is asleep right now.` };
    }
    if (this.getActiveBenchPublic(now)) {
      return { ok: false, reason: `${creature.name} is sitting at the tea bench.` };
    }
    if (repo.getActiveVisit(this.db)) {
      return { ok: false, reason: `${creature.name} is already welcoming or visiting a neighbor.` };
    }
    return { ok: true };
  }

  recordSocialSkills(awards: Partial<Record<SkillId, number>>, now = new Date()): void {
    const creature = repo.getCreature(this.db);
    if (!creature) return;
    const ts = now.toISOString();
    transactional(this.db, () => {
      const events: { kind: string; summary: string; data?: unknown }[] = [];
      awardSkills(this.db, creature, awards, ts, events);
      for (const ev of events) {
        repo.addEvent(this.db, { ...ev, source: 'world', ts });
      }
    });
  }

  async generateVisitTurn(input: {
    role: 'host' | 'guest';
    peerName: string;
    peerHandle: string;
    peerSpecies: string;
    relationship: string;
    history: VisitTurn[];
    turnNumber: number;
    maxTurns: number;
  }): Promise<VisitTurnResult> {
    const now = new Date();
    const creature = repo.getCreature(this.db);
    if (!creature) throw new HttpError(409, 'no_creature', 'No creature exists.');
    if (!this.brain.visitTurn) {
      throw new HttpError(501, 'visit_unsupported', 'This mind does not support neighbor visits.');
    }
    if (this.paused) throw visitPausedError(creature.name);
    if (this.brain.mode === 'live' && !this.budget.check(now).allowed) {
      throw new HttpError(429, 'budget_resting', `${creature.name} is resting its mind for a while.`);
    }

    const profile = repo.getProfile(this.db);
    const beliefs = repo.getBeliefs(this.db);
    const pauseVersion = this.pauseVersion;

    let result;
    const visitReserved = this.brain.mode === 'live' ? this.budget.beginCall(now) : false;
    if (this.brain.mode === 'live' && !visitReserved) {
      throw new HttpError(429, 'budget_resting', `${creature.name} is resting its mind for a while.`);
    }
    try {
      result = await this.brain.visitTurn({
        siteName: this.config.siteName,
        creature,
        mood: repo.getMood(this.db),
        selfStory: profile?.selfStory ?? null,
        beliefs,
        role: input.role,
        peerName: input.peerName,
        peerHandle: input.peerHandle,
        peerSpecies: input.peerSpecies,
        relationship: input.relationship,
        history: input.history,
        turnNumber: input.turnNumber,
        maxTurns: input.maxTurns,
      });
    } catch (error) {
      this.recordErrorUsage('visit', error, new Date());
      throw new HttpError(502, 'visit_error', `${creature.name} lost the thread of conversation.`);
    } finally {
      if (visitReserved) this.budget.endCall();
    }

    const finishedAt = new Date();
    if (this.brain.mode === 'live') {
      this.recordUsage('visit', result.usage, finishedAt);
    }
    if (this.paused || pauseVersion !== this.pauseVersion) throw visitPausedError(creature.name);
    if (result.data.mood) {
      repo.setMood(this.db, result.data.mood);
      this.broadcastMeta();
    }
    return result.data;
  }

  // -------------------------------------------------------------------------
  // artifact renderer & read helpers

  getArtifactSvg(id: number): string | null {
    const artifact = repo.getArtifact(this.db, id);
    if (!artifact) return null;
    return renderPainting(artifact.spec);
  }

  getPlaceName(place: PlaceId | null): string | null {
    return place ? (PLACES[place]?.name ?? null) : null;
  }
}

function visitPausedError(name: string): HttpError {
  return new HttpError(409, 'clearing_resting', `${name} is resting right now.`);
}

// Re-exported type alias for callers that need to talk about a persisted creature.
export type Creature = CreatureRecord;
export type { Thought };
