import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createTwoFilesPatch } from 'diff';
import { DateTime } from 'luxon';
import type { Config } from './config';
import type { Db } from './db';
import { transactional } from './db';
import * as repo from './repo';
import { BudgetGuard } from './budget';
import { RateLimiter } from './rate-limit';
import { Hub } from './hub';
import { Simulation, resolvePlan } from './sim';
import { assembleReflectionContext, assembleWakeContext, localMoment } from './brain/context';
import { createBrain } from './brain/index';
import type { Brain } from './brain/types';
import { BrainValidationError, errorMessage } from './brain/errors';
import { FALLBACK_IDENTITY, fallbackWakeResponse } from './brain/fallback';
import { normalizePalette } from './brain/schema';
import { renderPainting } from './painting';
import { HttpError } from './errors';
import { awardSkills, getGrowthInfo, normalizeSkills, totalSkillXp } from './growth';
import { runResearch } from './research';
import { validateCreation, placeDisplayName } from './atelier';
import { GazeService } from './gaze';
import { collectSourceFiles, normalizeProposalPath } from './proposal';
import {
  MAX_ACTIVE_CREATIONS,
  MAX_CREATION_OFFSET,
  MAX_GAZE_FRAMES,
  MAX_NOTE_LENGTH,
  MAX_OFFERING_MESSAGE,
  MAX_VISITOR_NAME,
  OFFERINGS,
  PLACES,
  type CreationKind,
  type OfferingId,
  type PlaceId,
  type SkillId,
} from '../shared/catalog';
import type {
  AtelierRequest,
  BrainUsage,
  CoreProposalRequest,
  CreatureRecord,
  Identity,
  JournalEntry,
  LibraryEntry,
  LiveAtelierState,
  Note,
  NoteInput,
  Offering,
  OfferingInput,
  RawAct,
  ResearchRequest,
  ResolvedAct,
  Thought,
  WakeResponse,
  Weather,
  WorldSnapshot,
  WorldStatus,
} from '../shared/types';

const TICK_MS = 250;
const REFLECTION_MIN_WAKES = 8;
const REFLECTION_MIN_MS = 6 * 3600 * 1000;
const REFLECTION_ATTEMPT_GAP_MS = 30 * 60 * 1000;

interface CommitInput {
  response: WakeResponse;
  trigger: string;
  kind: 'wake' | 'fallback';
  model: string;
  usage: BrainUsage;
  now: Date;
  markSeenNoteIds: number[];
  markSeenOfferingIds: number[];
  selectedMemoryIds: number[];
}

interface CommitResult {
  planId: number;
  resolved: ResolvedAct[];
  mood: string;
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


function clampOffset(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.min(MAX_CREATION_OFFSET, Math.max(-MAX_CREATION_OFFSET, value));
}

function safeAccent(value: string | undefined, fallback: string): string {
  if (value && /^#[0-9a-fA-F]{6}$/.test(value)) return value.toLowerCase();
  return /^#[0-9a-fA-F]{6}$/.test(fallback) ? fallback.toLowerCase() : '#c98a3c';
}

function hashIp(ip: string): string {
  return createHash('sha256').update(`poppop:${ip}`).digest('hex').slice(0, 32);
}

export class Runtime {
  readonly brain: Brain;
  private readonly budget: BudgetGuard;
  private readonly limiter = new RateLimiter();
  private readonly sim: Simulation;
  private readonly gazeService: GazeService | null;

  private status: WorldStatus = 'awake';
  private weather: Weather = 'clear';
  private started = false;
  private busy = false;
  private genesisInFlight = false;
  private failureCount = 0;
  private lastWakeStartedAt = 0;
  private lastReflectAttemptAt = 0;
  private liveAtelier: LiveAtelierState | null = null;
  private atelierQueue: AtelierRequest[] = [];
  private atelierRunning = false;
  private proposalQueue: CoreProposalRequest[] = [];
  private proposalRunning = false;
  private proposalPollTimer: NodeJS.Timeout | null = null;

  private tickTimer: NodeJS.Timeout | null = null;
  private weatherTimer: NodeJS.Timeout | null = null;
  private wakeTimer: NodeJS.Timeout | null = null;
  private budgetTimer: NodeJS.Timeout | null = null;
  private genesisRetryTimer: NodeJS.Timeout | null = null;
  private gazeTimer: NodeJS.Timeout | null = null;
  private gazeBootTimer: NodeJS.Timeout | null = null;
  private gazeBusy = false;

  constructor(
    readonly config: Config,
    readonly db: Db,
    readonly hub: Hub,
    brain?: Brain,
  ) {
    this.brain = brain ?? createBrain(config);
    this.gazeService = config.eyesEnabled ? new GazeService(config) : null;
    this.budget = new BudgetGuard(db, config);
    this.sim = new Simulation({
      onActChange: (act) => {
        this.hub.broadcast({ type: 'act', data: act });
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
    });
  }

  // -------------------------------------------------------------------------
  // lifecycle

  start(): void {
    if (this.started) return;
    this.started = true;

    const now = new Date();
    this.ensureWeather(now, false);

    this.tickTimer = setInterval(() => {
      this.sim.tick(new Date());
    }, TICK_MS);
    this.weatherTimer = setInterval(() => {
      this.ensureWeather(new Date(), true);
    }, 60_000);

    if (this.gazeService) {
      // Open the creature's eyes shortly after boot and then at a steady, unhurried cadence.
      this.gazeBootTimer = setTimeout(() => void this.captureGaze(), 6_000);
      this.gazeTimer = setInterval(
        () => void this.captureGaze(),
        Math.max(30, this.config.gazeMinIntervalSeconds) * 1000,
      );
    }

    if (this.config.proposalTestsEnabled) {
      this.proposalPollTimer = setInterval(() => this.pollProposalResults(), 5_000);
      this.pollProposalResults();
    }

    const creature = repo.getCreature(this.db);
    if (!creature) {
      this.status = 'genesis';
      this.sim.setRestingPlace('hollow');
      this.broadcastMeta();
      void this.runGenesis();
      return;
    }

    this.backfillLegacySkills(creature);

    this.status = 'awake';
    const active = repo.getActivePlan(this.db, now.toISOString());
    if (active && active.resolved && active.resolved.length > 0) {
      this.sim.activatePlan(active.id, active.resolved, now);
      return;
    }

    const latest = repo.getLatestPlan(this.db);
    const lastAct = latest?.resolved?.[latest.resolved.length - 1];
    const place = (lastAct?.place ?? creature.favoritePlace) as PlaceId;
    this.sim.setRestingPlace(place);
    this.queueWake('startup');
  }

  stop(): void {
    this.started = false;
    for (const timer of [
      this.tickTimer,
      this.weatherTimer,
      this.wakeTimer,
      this.budgetTimer,
      this.genesisRetryTimer,
      this.gazeTimer,
      this.gazeBootTimer,
      this.proposalPollTimer,
    ]) {
      if (timer) clearTimeout(timer);
    }
    this.tickTimer = null;
    this.weatherTimer = null;
    this.wakeTimer = null;
    this.budgetTimer = null;
    this.genesisRetryTimer = null;
    this.gazeTimer = null;
    this.gazeBootTimer = null;
    this.proposalPollTimer = null;
    void this.gazeService?.close();
  }

  getStatus(): WorldStatus {
    return this.status;
  }

  private log(...args: unknown[]): void {
    // A tiny, deliberately boring logger. Request bodies (visitor text) are never logged.
    console.log('[poppop]', ...args);
  }

  private warn(...args: unknown[]): void {
    console.warn('[poppop]', ...args);
  }

  /** Older worlds predate the growth system; let their existing history count once. */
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

  private ensureWeather(now: Date, broadcast: boolean): void {
    const day = DateTime.fromJSDate(now, { zone: this.config.worldTz }).toISODate() ?? '';
    const storedDay = repo.getMeta(this.db, 'weather_day');
    let stored = repo.getMeta(this.db, 'weather') as Weather | null;
    if (storedDay !== day || !stored) {
      stored = Math.random() < 0.22 ? 'rain' : 'clear';
      repo.setMeta(this.db, 'weather_day', day);
      repo.setMeta(this.db, 'weather', stored);
    }
    const next = stored === 'rain' ? 'rain' : 'clear';
    if (next !== this.weather) {
      this.weather = next;
      if (broadcast) this.broadcastMeta();
    }
  }

  // -------------------------------------------------------------------------
  // snapshots & broadcasts

  getSnapshot(): WorldSnapshot {
    const now = new Date();
    const base: WorldSnapshot = {
      siteName: this.config.siteName,
      creature: null,
      status: this.status,
      mood: repo.getMood(this.db),
      weather: this.weather,
      worldTime: now.toISOString(),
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
      responses: repo.listResponses(this.db, 300),
      journal: repo.listJournal(this.db, 100),
      projects: repo.listProjects(this.db, 100),
      artifacts: repo.listArtifacts(this.db, 100),
      thoughts: repo.listThoughts(this.db, 60),
      creations: [],
      liveAtelier: this.liveAtelier,
      library: repo.listPublicLibrary(this.db, 24),
      growth: null,
      gaze: repo.listPublicGazeFrames(this.db, 8),
      proposals: repo.listPublicProposals(this.db, 8),
    };
    const creature = repo.getCreature(this.db);
    if (!creature) return base;
    const profile = repo.getProfile(this.db);
    return {
      ...base,
      creature,
      selfStory: profile?.selfStory ?? null,
      beliefs: repo.getBeliefs(this.db),
      position: this.sim.getPosition(),
      place: this.sim.getPlace(),
      act: this.sim.getCurrentAct(),
      creations: repo.listPublicCreations(this.db, 60),
      growth: getGrowthInfo(this.db, now),
    };
  }

  broadcastSnapshot(): void {
    this.hub.broadcast({ type: 'snapshot', data: this.getSnapshot() });
  }

  broadcastMeta(): void {
    this.hub.broadcast({
      type: 'meta',
      data: { status: this.status, mood: repo.getMood(this.db), weather: this.weather },
    });
  }

  broadcastPresence(): void {
    this.hub.broadcast({ type: 'presence', data: { count: this.hub.count() } });
  }

  // -------------------------------------------------------------------------
  // genesis

  private async runGenesis(): Promise<void> {
    if (this.genesisInFlight) return;
    this.genesisInFlight = true;
    this.status = 'genesis';

    let usedFallback = false;
    let identity: Identity = FALLBACK_IDENTITY;
    let created = false;

    try {
      try {
        const result = await this.brain.genesis();
        identity = result.data;
        if (this.brain.mode === 'live') this.recordUsage('genesis', result.usage, new Date());
      } catch (error) {
        usedFallback = true;
        this.recordErrorUsage('genesis', error, new Date());
        this.warn('genesis failed, using the fallback creature:', errorMessage(error));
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

    this.status = 'awake';
    const creature = repo.getCreature(this.db);
    if (creature) this.sim.setRestingPlace(creature.favoritePlace);
    this.log(`genesis complete: ${identity.name} the ${identity.species}${usedFallback ? ' (fallback)' : ''}`);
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
      if (!this.started) return;
      this.status = 'awake';
      this.broadcastMeta();
      this.log('budget window reopened');
      this.queueWake('budget_resume');
    }, delay);
  }

  private queueWake(trigger: string, delayMs = 0): void {
    if (!this.started) return;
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

  private recordUsage(kind: string, usage: BrainUsage, now: Date): void {
    repo.addUsage(this.db, {
      kind,
      model: this.brain.model,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      ts: now.toISOString(),
    });
  }

  private recordErrorUsage(kind: string, error: unknown, now: Date): void {
    if (this.brain.mode !== 'live') return;
    if (error instanceof BrainValidationError) {
      const total = error.usage.inputTokens + error.usage.outputTokens;
      if (total > 0) this.recordUsage(kind, error.usage, now);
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

  private async maybeReflect(creature: CreatureRecord | null, now: Date): Promise<void> {
    if (!creature) return;
    if (!this.shouldReflect(creature.createdAt, now)) return;
    this.lastReflectAttemptAt = now.getTime();
    if (this.brain.mode === 'live' && !this.budget.check(now).allowed) return;

    try {
      const assembled = assembleReflectionContext({
        db: this.db,
        config: this.config,
        creature,
        now,
      });
      const result = await this.brain.reflect(assembled.input, assembled.prompts);
      const finishedAt = new Date();
      if (this.brain.mode === 'live') this.recordUsage('reflection', result.usage, finishedAt);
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
      this.recordErrorUsage('reflection', error, new Date());
      this.warn('reflection failed:', errorMessage(error));
    }
  }

  private async runWake(trigger: string): Promise<void> {
    if (this.busy || this.genesisInFlight) return;
    if (!this.started) return;
    this.busy = true;
    this.lastWakeStartedAt = Date.now();

    try {
      const creature = repo.getCreature(this.db);
      if (!creature) return;

      const wakeNow = new Date();
      if (!this.budgetAllowed(wakeNow)) return;

      await this.maybeReflect(creature, new Date());

      const now = new Date();
      if (!this.budgetAllowed(now)) return;

      const state = {
        place: this.sim.getPlace() ?? creature.favoritePlace,
        mood: repo.getMood(this.db),
        weather: this.weather,
        watchers: this.hub.count(),
      };
      const assembled = assembleWakeContext({
        db: this.db,
        config: this.config,
        creature,
        state,
        now,
      });

      let result;
      try {
        result = await this.brain.wake(assembled.input, assembled.prompts);
      } catch (error) {
        this.recordErrorUsage('wake', error, new Date());
        throw error;
      }

      const finishedAt = new Date();
      if (this.brain.mode === 'live') this.recordUsage('wake', result.usage, finishedAt);

      const committed = this.commitResponse({
        response: result.data,
        trigger,
        kind: 'wake',
        model: this.brain.model,
        usage: result.usage,
        now: finishedAt,
        markSeenNoteIds: assembled.unseenNoteIds,
        markSeenOfferingIds: assembled.unseenOfferingIds,
        selectedMemoryIds: assembled.selectedMemoryIds,
      });

      this.failureCount = 0;
      this.status = 'awake';
      this.sim.activatePlan(committed.planId, committed.resolved, finishedAt);
      this.hub.broadcast({ type: 'snapshot', data: this.getSnapshot() });
      this.broadcastMeta();
      if (result.data.atelier) this.enqueueAtelier(result.data.atelier);
      if (result.data.research) this.enqueueResearch(result.data.research);
      if (result.data.core_proposal) this.enqueueProposal(result.data.core_proposal);
    } catch (error) {
      this.failureCount += 1;
      this.warn(`wake failed (${trigger}):`, errorMessage(error));
      this.status = 'quiet';
      try {
        await this.applyFallback(new Date());
      } catch (fallbackError) {
        this.warn('fallback plan failed:', errorMessage(fallbackError));
        this.scheduleRetry();
      }
      this.hub.broadcast({ type: 'snapshot', data: this.getSnapshot() });
      this.broadcastMeta();
    } finally {
      this.busy = false;
    }
  }

  private scheduleRetry(delayMs = 30_000): void {
    if (!this.started || this.wakeTimer) return;
    this.wakeTimer = setTimeout(() => {
      this.wakeTimer = null;
      void this.runWake('retry');
    }, delayMs);
  }

  private async applyFallback(now: Date): Promise<void> {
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
      selectedMemoryIds: [],
    });
    this.sim.activatePlan(committed.planId, committed.resolved, now);
  }

  // -------------------------------------------------------------------------
  // committing a wake / fallback plan

  private commitResponse(input: CommitInput): CommitResult {
    const { response, now, kind } = input;
    const ts = now.toISOString();

    return transactional(this.db, () => {
      const creature = repo.getCreature(this.db);
      if (!creature) throw new Error('No creature exists');
      const events: { kind: string; summary: string; data?: unknown; source?: string }[] = [];
      const markNoteIds = new Set<number>(input.markSeenNoteIds);
      const markOfferingIds = new Set<number>(input.markSeenOfferingIds);

      // Projects: start/abandon first, then apply build acts.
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

      // Journal entries: write acts plus the optional top-level journal.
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

      // Paintings.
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

      // Replies to visitor notes/offerings.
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

      // Memories.
      if (response.memories && response.memories.length > 0) {
        repo.addMemories(this.db, response.memories, ts);
      }

      // Resolve the act plan with the projects that now exist.
      const currentPlace = (this.sim.getPlace() ?? creature.favoritePlace) as PlaceId;
      const projects = repo.listProjects(this.db, 50);
      const resolvedPlan = resolvePlan(planActs, {
        now,
        currentPlace,
        maxPlanSeconds: this.config.maxPlanMinutes * 60,
        maxSleepSeconds: this.config.maxSleepSeconds,
        projects,
      });

      const skillAwards = computeSkillAwards(response, resolvedPlan.acts);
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
      if (input.selectedMemoryIds.length > 0) repo.markMemoriesRecalled(this.db, input.selectedMemoryIds, ts);

      return { planId: plan.id, resolved: resolvedPlan.acts, mood: response.mood };
    });
  }


  // -------------------------------------------------------------------------
  // eyes

  /** Captures fresh screenshots of the clearing from Wick's viewpoint(s) and makes them public. */
  private async captureGaze(): Promise<void> {
    if (!this.gazeService || this.gazeBusy) return;
    if (!repo.getCreature(this.db)) return;
    this.gazeBusy = true;
    try {
      const captures = await this.gazeService.capture();
      if (captures.length === 0) return;
      const ts = new Date().toISOString();
      for (const capture of captures) {
        repo.addGazeFrame(this.db, {
          angle: capture.angle,
          filePath: capture.filePath,
          caption: capture.caption,
          ts,
        });
      }
      // Keep only the most recent frames; old screenshots would otherwise grow the data directory forever.
      for (const frame of repo.listGazeRecords(this.db, 200).slice(MAX_GAZE_FRAMES)) {
        repo.deleteGazeRecord(this.db, frame.id);
        rmSync(path.join(this.config.dataDir, frame.filePath), { force: true });
      }
      this.broadcastSnapshot();
    } catch (error) {
      this.warn('eyes failed:', errorMessage(error));
    } finally {
      this.gazeBusy = false;
    }
  }

  // -------------------------------------------------------------------------
  // core proposals (drafted in a separate sandbox; never applied automatically)

  private updateProposalError(id: number, message: string): void {
    repo.updateProposalRecord(this.db, id, {
      status: 'error',
      testStatus: 'not_run',
      testOutput: truncate(message, 4000),
    });
    this.broadcastSnapshot();
  }

  private enqueueProposal(request: CoreProposalRequest): void {
    this.proposalQueue.push(request);
    void this.pumpProposals();
  }

  private async pumpProposals(): Promise<void> {
    if (this.proposalRunning) return;
    this.proposalRunning = true;
    try {
      while (this.proposalQueue.length > 0) {
        const request = this.proposalQueue.shift();
        if (request) await this.processProposal(request);
      }
    } finally {
      this.proposalRunning = false;
    }
  }

  private async processProposal(request: CoreProposalRequest): Promise<void> {
    const creature = repo.getCreature(this.db);
    if (!creature) return;
    if (!this.brain.proposeCore) return;
    const source = collectSourceFiles();
    const created = repo.createProposalRecord(this.db, {
      title: request.title,
      summary: request.idea,
      idea: request.idea,
      filePath: request.file ?? '',
    });
    this.broadcastSnapshot();
    if (this.brain.mode === 'live' && !this.budget.check(new Date()).allowed) {
      this.updateProposalError(created.id, 'The proposal could not be drafted because the model budget is exhausted.');
      return;
    }
    let draft;
    try {
      draft = await this.brain.proposeCore({
        creatureName: creature.name,
        species: creature.species,
        request,
        source,
      });
    } catch (error) {
      this.updateProposalError(created.id, `The proposal hand could not finish: ${errorMessage(error)}`);
      return;
    }
    if (this.brain.mode === 'live') this.recordUsage('proposal', draft.usage, new Date());
    const filePath = normalizeProposalPath(draft.data.file);
    const base = source.find((file) => file.path === filePath);
    if (!filePath || !base) {
      this.updateProposalError(created.id, `The proposed file "${draft.data.file}" is not an existing file under src/.`);
      return;
    }
    if (!draft.data.content.trim() || draft.data.content === base.content) {
      this.updateProposalError(created.id, 'The proposal hand returned no actual change to the file.');
      return;
    }
    if (draft.data.content.length > 160_000) {
      this.updateProposalError(created.id, 'The proposed file is too large to review safely.');
      return;
    }
    const diff = createTwoFilesPatch(filePath, filePath, base.content, draft.data.content, 'current', 'proposed');
    const testing = this.config.proposalTestsEnabled;
    repo.updateProposalRecord(this.db, created.id, {
      title: draft.data.title.slice(0, 120),
      summary: draft.data.summary.slice(0, 1600),
      filePath,
      baseContent: base.content,
      proposedContent: draft.data.content,
      diff,
      status: testing ? 'testing' : 'ready',
      testStatus: testing ? 'running' : 'not_run',
      testOutput: testing ? 'Waiting for the isolated test sandbox…' : 'Automatic sandbox tests are disabled on this instance.',
    });
    this.broadcastSnapshot();

    if (testing) {
      try {
        const jobsDir = path.join(this.config.sandboxDir, 'jobs');
        mkdirSync(jobsDir, { recursive: true });
        writeFileSync(
          path.join(jobsDir, `${created.id}.json`),
          JSON.stringify(
            {
              id: created.id,
              filePath,
              content: draft.data.content,
              submittedAt: new Date().toISOString(),
            },
            null,
            2,
          ),
        );
      } catch (error) {
        repo.updateProposalRecord(this.db, created.id, {
          status: 'error',
          testStatus: 'error',
          testOutput: `Could not submit the proposal to the test sandbox: ${errorMessage(error)}`,
        });
        this.broadcastSnapshot();
      }
    }
  }

  private pollProposalResults(): void {
    if (!this.config.proposalTestsEnabled) return;
    const resultsDir = path.join(this.config.sandboxDir, 'results');
    let names: string[];
    try {
      names = readdirSync(resultsDir).filter((name) => name.endsWith('.json'));
    } catch {
      return;
    }
    for (const name of names) {
      const absolute = path.join(resultsDir, name);
      try {
        const result = JSON.parse(readFileSync(absolute, 'utf8')) as {
          id?: number;
          status?: string;
          output?: string;
        };
        if (typeof result.id === 'number' && repo.getProposalRecord(this.db, result.id)) {
          const passed = result.status === 'passed';
          repo.updateProposalRecord(this.db, result.id, {
            status: result.status === 'error' ? 'error' : passed ? 'ready' : 'tests_failed',
            testStatus: result.status === 'error' ? 'error' : passed ? 'passed' : 'failed',
            testOutput: (result.output ?? '').slice(0, 8000),
          });
          this.broadcastSnapshot();
        }
        rmSync(absolute, { force: true });
      } catch (error) {
        this.warn('could not read a proposal test result:', errorMessage(error));
      }
    }
  }

  // -------------------------------------------------------------------------
  // atelier (creation studio) & research

  private broadcastAtelier(): void {
    if (this.liveAtelier) {
      this.hub.broadcast({ type: 'atelier', data: { ...this.liveAtelier } });
    }
  }

  private enqueueAtelier(request: AtelierRequest): void {
    this.atelierQueue.push(request);
    void this.pumpAtelier();
  }

  private async pumpAtelier(): Promise<void> {
    if (this.atelierRunning) return;
    this.atelierRunning = true;
    try {
      while (this.atelierQueue.length > 0) {
        const request = this.atelierQueue.shift();
        if (!request) continue;
        try {
          await this.processAtelier(request);
        } catch (error) {
          this.warn('atelier request failed:', errorMessage(error));
        }
      }
    } finally {
      this.atelierRunning = false;
    }
  }

  private async processAtelier(request: AtelierRequest): Promise<void> {
    const creature = repo.getCreature(this.db);
    if (!creature) return;
    const session: LiveAtelierState = {
      sessionId: randomUUID(),
      action: request.action,
      kind: request.kind === 'object' ? 'object' : 'web',
      title: request.title?.trim() || 'Untitled creation',
      status: 'thinking',
      message: 'The atelier is considering the idea…',
      code: '',
      creationId: request.creation_id ?? null,
      startedAt: new Date().toISOString(),
      finishedAt: null,
    };
    const publish = () => {
      this.liveAtelier = session;
      this.broadcastAtelier();
    };
    const fail = (message: string) => {
      session.status = 'error';
      session.message = message;
      session.finishedAt = new Date().toISOString();
      publish();
      this.log('atelier:', message);
    };

    if (request.action === 'remove') {
      const id = Number(request.creation_id);
      const existing = Number.isInteger(id) ? repo.getCreationRecord(this.db, id) : null;
      if (!existing || existing.status !== 'active') {
        fail('There is no such creation to take down.');
        return;
      }
      session.kind = existing.kind;
      session.title = existing.title;
      session.creationId = existing.id;
      const ts = new Date().toISOString();
      transactional(this.db, () => {
        repo.deleteCreationRecord(this.db, existing.id, ts);
        repo.addEvent(this.db, {
          kind: 'atelier',
          summary: `Took down "${existing.title}".`,
          data: { creationId: existing.id, action: 'remove' },
          source: 'atelier',
          ts,
        });
      });
      session.status = 'done';
      session.message = 'Taken down and kept in the version history.';
      session.finishedAt = new Date().toISOString();
      publish();
      this.broadcastSnapshot();
      return;
    }

    let existing: repo.CreationRecord | null = null;
    let kind: CreationKind;
    let title: string;
    let idea: string;
    let accent: string;
    let place: PlaceId;
    let offsetX: number;
    let offsetZ: number;

    if (request.action === 'revise') {
      const id = Number(request.creation_id);
      existing = Number.isInteger(id) ? repo.getCreationRecord(this.db, id) : null;
      if (!existing || existing.status !== 'active') {
        fail('That creation could not be found for revision.');
        return;
      }
      kind = existing.kind;
      title = request.title?.trim() || existing.title;
      idea = request.idea?.trim() || `Refine and improve "${existing.title}" while keeping its spirit.`;
      accent = safeAccent(request.accent, existing.accent);
      place = request.place ?? existing.anchor.place;
      offsetX = clampOffset(request.offset_x ?? existing.anchor.offsetX);
      offsetZ = clampOffset(request.offset_z ?? existing.anchor.offsetZ);
    } else if (request.action === 'create') {
      if (request.kind !== 'web' && request.kind !== 'object') {
        fail('The atelier needs to know whether this is a web window or a 3D object.');
        return;
      }
      if (!request.place || !request.title?.trim() || !request.idea?.trim()) {
        fail('A new creation needs a title, an idea, and a place in the clearing.');
        return;
      }
      const activeCount = repo.listCreationRecords(this.db, { limit: 200 }).length;
      if (activeCount >= MAX_ACTIVE_CREATIONS) {
        fail('The atelier is full. Take something down before making more.');
        return;
      }
      kind = request.kind;
      title = request.title.trim();
      idea = request.idea.trim();
      accent = safeAccent(request.accent, creature.palette[1] ?? '#c98a3c');
      place = request.place;
      offsetX = clampOffset(request.offset_x ?? 0);
      offsetZ = clampOffset(request.offset_z ?? 0);
    } else {
      fail('Unknown atelier action.');
      return;
    }

    session.kind = kind;
    session.title = title;
    session.creationId = existing?.id ?? null;
    publish();

    if (!this.brain.streamBuild) {
      fail('This brain has no atelier yet.');
      return;
    }
    if (this.brain.mode === 'live' && !this.budget.check(new Date()).allowed) {
      fail('The atelier has no budget left for this hour.');
      return;
    }

    session.status = 'writing';
    session.message = 'The atelier is writing…';
    publish();

    let lastBroadcast = Date.now();
    let result: { data: string; usage: BrainUsage };
    try {
      result = await this.brain.streamBuild(
        {
          creatureName: creature.name,
          species: creature.species,
          palette: creature.palette,
          action: request.action,
          kind,
          title,
          idea,
          accent,
          placeName: placeDisplayName(place),
          existing: existing
            ? {
                title: existing.title,
                description: existing.description,
                data: existing.data,
                version: existing.version,
              }
            : null,
        },
        (delta) => {
          session.code += delta;
          const now = Date.now();
          if (now - lastBroadcast >= 150) {
            lastBroadcast = now;
            publish();
          }
        },
      );
    } catch (error) {
      fail(`The atelier could not finish: ${truncate(errorMessage(error), 160)}`);
      return;
    }

    if (this.brain.mode === 'live') this.recordUsage('atelier', result.usage, new Date());
    session.code = result.data;
    session.status = 'validating';
    session.message = 'Checking the work…';
    publish();

    const checked = validateCreation(kind, result.data);
    if (!checked.ok) {
      fail(checked.error);
      return;
    }

    const ts = new Date().toISOString();
    let saved: repo.CreationRecord | null = null;
    try {
      saved = transactional(this.db, () => {
        const description = existing ? existing.description : idea;
        const record = existing
          ? repo.updateCreationRecord(this.db, existing.id, {
              title,
              description,
              accent,
              anchor: { place, offsetX, offsetZ },
              data: checked.data,
              note: idea,
              ts,
            })
          : repo.createCreationRecord(this.db, {
              kind,
              title,
              description,
              accent,
              anchor: { place, offsetX, offsetZ },
              data: checked.data,
              note: idea,
              ts,
            });
        if (!record) return null;
        const events: { kind: string; summary: string; data?: unknown }[] = [
          {
            kind: 'atelier',
            summary: existing
              ? `Reworked "${title}" (version ${record.version}).`
              : `Made "${title}" near ${placeDisplayName(place)}.`,
            data: { creationId: record.id, kind, action: request.action },
          },
        ];
        awardSkills(
          this.db,
          creature,
          kind === 'web' ? { coding: existing ? 4 : 7 } : { making: existing ? 4 : 7 },
          ts,
          events,
        );
        for (const event of events) {
          repo.addEvent(this.db, { ...event, source: 'atelier', ts });
        }
        return record;
      });
    } catch (error) {
      fail(`The atelier could not hang it up: ${truncate(errorMessage(error), 160)}`);
      return;
    }
    if (!saved) {
      fail('The atelier could not save that creation.');
      return;
    }

    session.status = 'done';
    session.message = existing ? 'Reworked and hung back in the clearing.' : 'Made and hung in the clearing.';
    session.code = checked.data;
    session.creationId = saved.id;
    session.finishedAt = new Date().toISOString();
    publish();
    this.broadcastSnapshot();
    if (this.gazeService) void this.captureGaze();
  }

  private enqueueResearch(request: ResearchRequest): void {
    void this.processResearch(request);
  }

  private async processResearch(request: ResearchRequest): Promise<void> {
    const creature = repo.getCreature(this.db);
    if (!creature) return;
    try {
      const entries = await runResearch(this.config, request);
      if (entries.length === 0) return;
      const ts = new Date().toISOString();
      transactional(this.db, () => {
        const events: { kind: string; summary: string; data?: unknown }[] = [];
        for (const entry of entries) {
          const saved = repo.addLibraryEntry(this.db, {
            kind: entry.kind,
            title: entry.title,
            url: entry.url,
            summary: entry.summary,
            content: entry.content,
            query: entry.query,
            sourcePath: entry.sourcePath,
            ts,
          });
          events.push({
            kind: 'research',
            summary: `Read ${entry.kind === 'search' ? 'search results' : entry.kind === 'page' ? 'a page' : 'a file'} about "${truncate(entry.title, 80)}".`,
            data: { libraryId: saved.id, kind: entry.kind },
          });
        }
        awardSkills(this.db, creature, { learning: Math.min(6, entries.length * 2) }, ts, events);
        for (const event of events) {
          repo.addEvent(this.db, { ...event, source: 'tools', ts });
        }
      });
      this.hub.broadcast({ type: 'snapshot', data: this.getSnapshot() });
    } catch (error) {
      const message = errorMessage(error);
      this.warn('research failed:', message);
      repo.addEvent(this.db, {
        kind: 'research',
        summary: `An attempt to read failed: ${truncate(message, 200)}`,
        source: 'tools',
        ts: new Date().toISOString(),
      });
      this.hub.broadcast({ type: 'snapshot', data: this.getSnapshot() });
    }
  }

  // -------------------------------------------------------------------------
  // visitors

  createNote(input: NoteInput, ip: string, now = new Date()): Note {
    const rate = this.limiter.consume('note', hashIp(ip), now.getTime());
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
    const note = transactional(this.db, () => {
      const created = repo.addNote(this.db, {
        visitorName: name,
        body,
        ipHash: hashIp(ip),
        ts,
      });
      repo.addEvent(this.db, {
        kind: 'note',
        summary: `A visitor${name ? ` (${name})` : ''} pinned a note: "${truncate(body, 160)}"`,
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

  createOffering(input: OfferingInput, ip: string, now = new Date()): Offering {
    const rate = this.limiter.consume('offering', hashIp(ip), now.getTime());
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
    const offering = transactional(this.db, () => {
      const created = repo.addOffering(this.db, {
        visitorName: name,
        item,
        body,
        ipHash: hashIp(ip),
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

  // -------------------------------------------------------------------------
  // artifact renderer & read helpers

  getArtifactSvg(id: number): string | null {
    const artifact = repo.getArtifact(this.db, id);
    if (!artifact) return null;
    return renderPainting(artifact.spec);
  }

  getPlaceName(place: PlaceId | null): string | null {
    return place ? PLACES[place].name : null;
  }
}

// Re-exported type alias for callers that need to talk about a persisted creature.
export type Creature = CreatureRecord;
export type { Thought };
