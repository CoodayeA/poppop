import path from 'node:path';
import { DateTime } from 'luxon';
import type { Config } from '../config';
import type { Db } from '../db';
import * as repo from '../repo';
import type { MemoryRow } from '../repo';
import { getGrowthInfo } from '../growth';
import { computeEvolutionInfo } from '../evolution';
import { hasPlayableTraits } from '../../shared/interactive';
import { bondForInteractions } from '../../shared/bonds';
import { MAX_ACTIVE_PROJECTS, PLACES, type EvolutionEpoch, type PlaceId } from '../../shared/catalog';
import type { CreatureRecord, Weather } from '../../shared/types';
import {
  buildReflectionSystemPrompt,
  buildReflectionUserPrompt,
  buildWakeSystemPrompt,
  buildWakeUserPrompt,
} from './prompts';
import type { BrainPrompts, ReflectionInput, WakeInput } from './types';
import { listLandscapeFinds } from '../landscape';
import { describeWatershedForWake, listParts } from '../watershed';
import { describeHomeForWake, homeView } from '../home';
import { describePetForWake } from '../pet';
import { describeMarketForWake } from '../market';
import { describeCompanionsForWake } from '../residents';
import { describeVillageForWake } from '../culture';
import { describeSkyAtlasForWake } from '../other-skies';
import { describeActiveFeelingsForWake } from '../emotions';
import { listUnseenPondLanterns } from '../pond-lanterns';

export interface WakeState {
  place: PlaceId | null;
  mood: string | null;
  weather: Weather;
  skyDescription?: string;
  watchers: number;
}

export interface AssembledWake {
  input: WakeInput;
  prompts: BrainPrompts;
  /** True when even the trimmed floor exceeds CONTEXT_TOKEN_BUDGET (system prompt + describe blocks). */
  contextOverBudget: boolean;
  unseenNoteIds: number[];
  unseenOfferingIds: number[];
  unseenNudgeIds: number[];
  rippleBatch: repo.RippleBatch;
  unseenPostcardIds: number[];
  selectedMemoryIds: number[];
  seenGazeFrameIds: number[];
}

export interface AssembledReflection {
  input: ReflectionInput;
  prompts: BrainPrompts;
}

function ageLabel(fromIso: string, nowMs: number): string {
  const minutes = Math.max(0, Math.round((nowMs - Date.parse(fromIso)) / 60_000));
  if (!Number.isFinite(minutes) || minutes < 60) return 'just now';
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

/** Compact text of the newest open visitor wishes (at most 5), or undefined when none wait. */
export function describeVisitorRequestsForWake(db: Db, nowMs: number): string | undefined {
  const open = repo.listOpenVisitorRequestsWithKeys(db, 5);
  if (open.length === 0) return undefined;
  // Visitor text sits inside an untrusted block: flatten it and strip angle brackets so it can never close the tag.
  const clean = (text: string) => text.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
  // Names also lose square brackets so nobody can spoof the server-added [familiar visitor] marker.
  const cleanName = (name: string) => clean(name.replace(/[[\]]/g, ''));
  const lines = open.map(({ request: w, visitorKey }) => {
    // The key only looks up the bond; it never appears in the text.
    const tie = repo.getVisitorTie(db, visitorKey);
    const bond = tie ? bondForInteractions(tie.interactionsCount) : null;
    const familiar = bond && bond.level >= 2 ? ` [familiar visitor — ${bond.name}, ${bond.interactions} visits]` : '';
    return `- #${w.id} (${w.kind}) ${cleanName(w.visitorName)}${familiar}: ${JSON.stringify(clean(w.message))} (${ageLabel(w.createdAt, nowMs)})`;
  });
  return `Visitors have left wishes for you:\n${lines.join('\n')}`;
}

export function worldPhase(hour: number): WakeInput['phase'] {
  if (hour < 5) return 'night';
  if (hour < 8) return 'dawn';
  if (hour < 12) return 'morning';
  if (hour < 17) return 'afternoon';
  if (hour < 20) return 'dusk';
  return 'night';
}

export function calendarNoteFor(createdAt: string, now: Date): string | undefined {
  const created = Date.parse(createdAt);
  if (Number.isFinite(created)) {
    const days = Math.floor((now.getTime() - created) / 86_400_000);
    if (days > 0 && days % 30 === 0) {
      return `Today marks ${days} days since you first woke — a small hatch-day milestone worth noticing in your own way.`;
    }
  }
  const month = now.getUTCMonth() + 1;
  const day = now.getUTCDate();
  if (month === 6 && day === 21) return 'Today is the summer solstice, the longest turning of the year.';
  if (month === 12 && day === 21) return 'Today is the winter solstice, the longest night of the year.';
  return undefined;
}

export function localMoment(now: Date, timezone: string): { label: string; phase: WakeInput['phase'] } {
  const dt = DateTime.fromJSDate(now, { zone: timezone }).setLocale('en');
  return {
    label: dt.toFormat('cccc d LLLL yyyy, h:mm a'),
    phase: worldPhase(dt.hour + dt.minute / 60),
  };
}

function tokenize(text: string): string[] {
  return text.toLowerCase().match(/[a-z]{4,}/g) ?? [];
}

/** Salience-ranked recall: importance, recency, keyword overlap with what is on its mind, and novelty.
 *  When `cueMemories` are supplied, reserves one bounded slot for a cue-triggered memory outside the top list. */
export function selectMemories(
  memories: MemoryRow[],
  focus: string,
  nowMs: number,
  limit = 10,
  cueMemories: MemoryRow[] = [],
): MemoryRow[] {
  const focusTokens = new Set(tokenize(focus));
  const scored = memories.map((memory) => {
    const ts = Date.parse(memory.ts);
    const ageDays = Number.isFinite(ts) ? Math.max(0, (nowMs - ts) / 86_400_000) : 30;
    const recency = Math.exp(-ageDays / 7);
    const overlap = tokenize(memory.text).filter((t) => focusTokens.has(t)).length;
    const novelty = memory.lastRecalledAt ? 0 : 0.25;
    const score =
      memory.importance * 2.5 + recency * 1.2 + Math.min(overlap, 4) * 0.35 + novelty;
    return { memory, score };
  });
  scored.sort((a, b) => b.score - a.score || b.memory.importance - a.memory.importance);
  const top = scored.slice(0, limit).map((s) => s.memory);
  const topIds = new Set(top.map((m) => m.id));
  const cueHit = cueMemories.find((m) => !topIds.has(m.id));
  if (cueHit && limit >= 2) {
    return [...top.slice(0, limit - 1), cueHit];
  }
  return top;
}

export function assembleWakeContext(params: {
  db: Db;
  config: Config;
  creature: CreatureRecord;
  state: WakeState;
  now?: Date;
  minEpochFloor?: EvolutionEpoch;
}): AssembledWake {
  const { db, config, creature, state } = params;
  const now = params.now ?? new Date();
  const nowIso = now.toISOString();

  const selfStory = repo.getProfile(db)?.selfStory ?? null;
  const beliefs = repo.getBeliefs(db);
  const projects = repo.listProjects(db, 8);
  const activeProjects = projects.filter((p) => p.status === 'active');
  const unseenNotes = repo.unseenNotes(db, 20);
  const unseenOfferings = repo.unseenOfferings(db, 20);
  const journal = repo.listJournal(db, 3);
  const events = repo.listRecentEvents(db, 24).filter(event => event.kind !== 'landscape_trace');
  const creationsAll = repo.listPublicCreations(db, 40);
  const creations = [
    ...creationsAll.filter((c) => hasPlayableTraits(c.traits ?? [])),
    ...creationsAll.filter((c) => !hasPlayableTraits(c.traits ?? [])),
  ].slice(0, 14);
  const library = repo.listPublicLibrary(db, 10);
  const growth = getGrowthInfo(db, now);
  const coreProposals = config.proposalsEnabled ? repo.listPublicProposals(db, 5) : [];
  const unseenNudges = repo.listUnseenNudges(db, 8, nowIso);
  const rippleBatch = repo.getUnseenRippleBatch(db, nowIso);
  const visitorTies = repo.listTopVisitorTies(db, 8);
  const reactionSummary = repo.listRecentReactionSummary(db, 6);
  const neighbors = repo.listNeighbors(db, { includeBlocked: false });
  const unseenPostcards = repo.listUnseenPostcards(db, 6);
  const worldState = repo.getWorldState(db);
  const worldFeatures = repo.listWorldFeatures(db, 40);
  const expeditions = repo.listExpeditions(db, 10);
  const evolution = computeEvolutionInfo(db, now, params.minEpochFloor);
  const abilities = repo.listCreatureAbilities(db);
  const wardrobe = repo.listWardrobeOutfits(db, 12);
  const companions = repo.listCompanions(db, 16);
  const recentGaze = repo.listUnseenGazeRecords(db, 4);
  const latestGazeAt = recentGaze[0]?.createdAt;
  const latestBatch = recentGaze.filter((frame) => frame.createdAt === latestGazeAt).reverse();
  const gazeFrames = latestBatch.map((frame) => ({
    angle: frame.angle,
    caption: frame.caption,
    createdAt: frame.createdAt,
    filePath: path.resolve(config.dataDir, frame.filePath),
  }));
  const seenGazeFrameIds = latestBatch.map((frame) => frame.id);

  const placeDef = state.place ? PLACES[state.place] : null;
  const focus = [
    placeDef ? `${placeDef.name} ${placeDef.description}` : '',
    ...projects.map((p) => `${p.title} ${p.intention} ${p.kind}`),
    ...unseenNotes.map((n) => `${n.visitorName ?? ''} ${n.body}`),
    ...unseenOfferings.map((o) => `${o.visitorName ?? ''} ${o.item} ${o.body ?? ''}`),
    ...creations.map((c) => `${c.title} ${c.description} ${(c.traits ?? []).map((t) => t.type).join(' ')}`),
    ...library.map((entry) => `${entry.title} ${entry.summary}`),
  ].join(' ');

  const activeCues = [
    state.place ?? '',
    ...unseenNudges.map((n) => n.kind),
    ...(rippleBatch.count > 0 ? ['ripple', 'pond'] : []),
    ...unseenOfferings.map((o) => o.item),
    ...homeView(db).items.filter((i) => i.spot !== null).map((i) => i.label),
  ].filter(Boolean);
  const cueMemories = repo.findCueMemories(db, activeCues, [], 2);
  const memories = selectMemories(repo.listBoundedMemories(db), focus, now.getTime(), 10, cueMemories);
  const moment = localMoment(now, config.worldTz);

  const input: WakeInput = {
    siteName: config.siteName,
    ownerName: config.ownerName,
    proposalsEnabled: config.proposalsEnabled,
    timezone: config.worldTz,
    nowIso,
    localTimeLabel: moment.label,
    phase: moment.phase,
    weather: state.weather,
    skyDescription: state.skyDescription,
    calendarNote: calendarNoteFor(creature.createdAt, now),
    watchers: state.watchers,
    place: state.place,
    mood: state.mood,
    creature,
    selfStory,
    beliefs,
    projects,
    activeProjects,
    unseenNotes,
    unseenOfferings,
    memories,
    events,
    journal,
    maxActiveProjects: MAX_ACTIVE_PROJECTS,
    maxPlanSeconds: config.maxPlanMinutes * 60,
    maxSleepSeconds: config.maxSleepSeconds,
    creations,
    creationCount: creationsAll.length,
    webWindows: creationsAll
      .filter((c) => c.kind === 'web')
      .slice(0, 12)
      .map((c) => ({ id: c.id, title: c.title, version: c.version })),
    library,
    growth,
    gazeFrames,
    coreProposals,
    unseenNudges,
    unseenRippleCount: rippleBatch.count,
    visitorTies,
    reactionSummary,
    neighbors,
    unseenPostcards,
    worldState,
    worldFeatures,
    expeditions,
    evolution,
    abilities,
    wardrobe,
    companions,
    nearbyFinds: listLandscapeFinds(db).filter(find => find.ownerId === null && find.place === state.place).slice(0, 3),
    watershed: describeWatershedForWake(db, now.getTime()),
    partIds: listParts(db).map(p => p.id),
    home: describeHomeForWake(db),
    looseKeepsakes: homeView(db).loose.map(k => k.source),
    homeKinds: homeView(db).items.map(i => i.kind),
    pet: describePetForWake(db),
    market: describeMarketForWake(db),
    companionLives: describeCompanionsForWake(db),
    village: describeVillageForWake(db),
    skyAtlas: describeSkyAtlasForWake(db, false),
    activeFeelings: describeActiveFeelingsForWake(db, now.getTime()),
    unseenLanterns: listUnseenPondLanterns(db).map((l) => ({
      id: l.id,
      visitorName: l.visitorName,
      message: l.message,
    })),
    visitorRequests: describeVisitorRequestsForWake(db, now.getTime()),
  };

  const system = buildWakeSystemPrompt(input);
  let user = buildWakeUserPrompt(input);
  const estimateTokens = (sys: string, usr: string) => Math.ceil((sys.length + usr.length) / 4);

  // Enforce CONTEXT_TOKEN_BUDGET by trimming lower-priority recall first.
  while (estimateTokens(system, user) > config.contextTokenBudget) {
    if (input.memories.length > 2) {
      input.memories = input.memories.slice(0, input.memories.length - 1);
    } else if (input.events.length > 6) {
      input.events = input.events.slice(1);
    } else if (input.library.length > 0) {
      input.library = input.library.slice(0, input.library.length - 1);
    } else if (input.journal.length > 1) {
      input.journal = input.journal.slice(0, input.journal.length - 1);
    } else if (input.creations.length > 3) {
      input.creations = input.creations.slice(0, input.creations.length - 1);
    } else if (input.expeditions && input.expeditions.length > 0) {
      input.expeditions = input.expeditions.slice(1);
    } else if (input.worldFeatures && input.worldFeatures.length > 10) {
      input.worldFeatures = input.worldFeatures.slice(0, input.worldFeatures.length - 1);
    } else if (input.companions && input.companions.length > 4) {
      input.companions = input.companions.slice(0, input.companions.length - 1);
    } else {
      break;
    }
    user = buildWakeUserPrompt(input);
  }

  return {
    input,
    prompts: { system, user },
    contextOverBudget: estimateTokens(system, user) > config.contextTokenBudget,
    unseenNoteIds: unseenNotes.map((n) => n.id),
    unseenOfferingIds: unseenOfferings.map((o) => o.id),
    unseenNudgeIds: unseenNudges.map((n) => n.id),
    rippleBatch,
    unseenPostcardIds: unseenPostcards.map((p) => p.id),
    selectedMemoryIds: input.memories.map((m) => m.id),
    seenGazeFrameIds,
  };
}

export function assembleReflectionContext(params: {
  db: Db;
  config: Config;
  creature: CreatureRecord;
  now?: Date;
}): AssembledReflection {
  const { db, config, creature } = params;
  const now = params.now ?? new Date();
  const nowIso = now.toISOString();

  const selfStory = repo.getProfile(db)?.selfStory ?? null;
  const beliefs = repo.getBeliefs(db);
  const journal = repo.listJournal(db, 5);
  const events = repo.listRecentEvents(db, 30).filter(event => event.kind !== 'landscape_trace');
  const memories = selectMemories(repo.listMemories(db), journal.map((j) => j.title).join(' '), now.getTime(), 12);

  const input: ReflectionInput = {
    siteName: config.siteName,
    timezone: config.worldTz,
    nowIso,
    creature,
    selfStory,
    beliefs,
    memories,
    events,
    journal,
  };

  return {
    input,
    prompts: {
      system: buildReflectionSystemPrompt(input),
      user: buildReflectionUserPrompt(input),
    },
  };
}
