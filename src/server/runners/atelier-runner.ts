import { randomUUID } from 'node:crypto';
import { transactional } from '../db';
import * as repo from '../repo';
import { errorMessage } from '../brain/errors';
import { placeDisplayName, validateCreation } from '../atelier';
import { resolveCreationBehavior } from '../creation-runtime';
import { creationFootprintRadius, placeAnchoredCreation, resolveFreeWorldPlacement } from '../placement';
import { awardSkills } from '../growth';
import {
  MAX_ACTIVE_CREATIONS,
  MAX_CREATION_OFFSET,
  MAX_WORLD_COORD,
  MAX_WORLD_Y,
  MIN_WORLD_Y,
  PLACES,
  type CreationKind,
  type PlaceId,
} from '../../shared/catalog';
import type { AtelierRequest, BrainUsage, LiveAtelierState } from '../../shared/types';
import type { BudgetCheck, BudgetReason } from '../budget';
import type { RunnerDeps } from './types';

/** How many times a build may wait for the hourly budget to reopen before it gives up. */
const MAX_BUDGET_DEFERRALS = 2;
const MIN_DEFER_MS = 5000;
const HOURLY_BUDGET_MESSAGE = 'The atelier has no budget left for this hour.';
const DAILY_BUDGET_MESSAGES: Record<Exclude<BudgetReason, 'hourly'>, string> = {
  'daily-calls': 'The atelier has no budget left today.',
  'daily-tokens': "The atelier has reached today's token budget.",
};

interface QueuedAtelierRequest {
  request: AtelierRequest;
  deferrals: number;
  /** The live session carried across budget deferrals so viewers see one continuous build. */
  session: LiveAtelierState | null;
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function clampRange(value: number | undefined, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.min(max, Math.max(min, value));
}

function clampOffset(value: number | undefined): number {
  return clampRange(value, -MAX_CREATION_OFFSET, MAX_CREATION_OFFSET);
}

function safeAccent(value: string | undefined, fallback: string): string {
  if (value && /^#[0-9a-fA-F]{6}$/.test(value)) return value.toLowerCase();
  return /^#[0-9a-fA-F]{6}$/.test(fallback) ? fallback.toLowerCase() : '#c98a3c';
}

export class AtelierRunner {
  private liveAtelier: LiveAtelierState | null = null;
  private queue: QueuedAtelierRequest[] = [];
  private running = false;
  private stopped = false;
  private readonly retryTimers = new Map<ReturnType<typeof setTimeout>, QueuedAtelierRequest>();

  constructor(private readonly deps: RunnerDeps) {}

  getLiveState(): LiveAtelierState | null {
    return this.liveAtelier;
  }

  enqueue(request: AtelierRequest): void {
    // A runtime can be stopped and started again; new work re-arms the runner.
    this.stopped = false;
    this.queue.push({ request, deferrals: 0, session: null });
    void this.pump();
  }

  /** Cancel pending budget retries; parked sessions are closed out as failed. */
  stop(): void {
    this.stopped = true;
    for (const [timer, entry] of this.retryTimers) {
      clearTimeout(timer);
      const session = entry.session;
      if (!session || session.status !== 'thinking' || session.finishedAt) continue;
      session.status = 'error';
      session.message = 'The atelier stopped while waiting for the model budget.';
      session.finishedAt = new Date().toISOString();
      this.liveAtelier = session;
      this.deps.broadcastAtelier(session);
      this.deps.log('atelier:', 'stopped while waiting for the budget window');
    }
    this.retryTimers.clear();
  }

  private scheduleRetry(entry: QueuedAtelierRequest, delayMs: number): void {
    if (this.stopped) return;
    const timer = setTimeout(() => {
      this.retryTimers.delete(timer);
      if (this.stopped) return;
      this.queue.push(entry);
      void this.pump();
    }, delayMs);
    this.retryTimers.set(timer, entry);
  }

  private async pump(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      while (this.queue.length > 0) {
        const entry = this.queue.shift();
        if (!entry) continue;
        try {
          await this.process(entry);
        } catch (error) {
          this.deps.warn('atelier request failed:', errorMessage(error));
        }
      }
    } finally {
      this.running = false;
    }
  }

  private async process(entry: QueuedAtelierRequest): Promise<void> {
    const { request } = entry;
    const creature = repo.getCreature(this.deps.db);
    if (!creature) return;
    const session: LiveAtelierState = entry.session ?? {
      sessionId: randomUUID(),
      action: request.action,
      kind: request.kind ?? 'object',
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
      this.deps.broadcastAtelier(session);
    };
    const fail = (message: string) => {
      session.status = 'error';
      session.message = message;
      session.finishedAt = new Date().toISOString();
      publish();
      this.deps.log('atelier:', message);
    };
    /**
     * Budget refused: daily limits fail fast; the hourly window parks the request until it reopens,
     * up to MAX_BUDGET_DEFERRALS times. A check that passes here means beginCall() lost a race, so
     * it is treated as a short hourly wait.
     *
     * The retry deliberately resumes with the original sessionId/startedAt (one continuous build for
     * viewers) but re-joins the back of the queue: it does not keep its queue position, so newer
     * requests are not blocked behind a parked one.
     */
    const handleBudgetRefusal = (check: BudgetCheck): void => {
      if (!check.allowed && check.reason !== 'hourly') {
        fail(DAILY_BUDGET_MESSAGES[check.reason]);
        return;
      }
      if (entry.deferrals >= MAX_BUDGET_DEFERRALS || this.stopped) {
        fail(HOURLY_BUDGET_MESSAGE);
        return;
      }
      const resumeAt = check.allowed ? new Date(Date.now() + MIN_DEFER_MS) : check.resumeAt;
      const delayMs = Math.max(MIN_DEFER_MS, resumeAt.getTime() - Date.now() + 500);
      const minutes = Math.max(1, Math.ceil(delayMs / 60_000));
      session.status = 'thinking';
      session.message = `The atelier is resting until the model budget reopens (about ${minutes} min).`;
      session.code = '';
      publish();
      this.scheduleRetry({ request, deferrals: entry.deferrals + 1, session }, delayMs);
    };

    if (request.action === 'remove') {
      const id = Number(request.creation_id);
      const existing = Number.isInteger(id) ? repo.getCreationRecord(this.deps.db, id) : null;
      if (!existing || existing.status !== 'active') {
        fail('There is no such creation to take down.');
        return;
      }
      session.kind = existing.kind;
      session.title = existing.title;
      session.creationId = existing.id;
      const ts = new Date().toISOString();
      transactional(this.deps.db, () => {
        repo.deleteCreationRecord(this.deps.db, existing.id, ts);
        repo.addEvent(this.deps.db, {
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
      this.deps.broadcastSnapshot();
      return;
    }

    let existing: repo.CreationRecord | null = null;
    let kind: CreationKind;
    let title: string;
    let idea: string;
    let accent: string;
    let place: PlaceId;
    let offsetX: number;
    let offsetY: number;
    let offsetZ: number;
    let freeCoords: boolean;

    if (request.action === 'revise') {
      const id = Number(request.creation_id);
      existing = Number.isInteger(id) ? repo.getCreationRecord(this.deps.db, id) : null;
      if (!existing || existing.status !== 'active') {
        fail('That creation could not be found for revision.');
        return;
      }
      kind = existing.kind;
      title = request.title?.trim() || existing.title;
      idea = request.idea?.trim() || `Refine and improve "${existing.title}" while keeping its spirit.`;
      accent = safeAccent(request.accent, existing.accent);
      const hasWorldCoords =
        request.world_x !== undefined || request.world_y !== undefined || request.world_z !== undefined;
      freeCoords = hasWorldCoords ? true : Boolean(existing.anchor.freeCoords);
      place = request.place ?? existing.anchor.place;
      if (hasWorldCoords) {
        offsetX = clampRange(request.world_x ?? existing.anchor.offsetX, -MAX_WORLD_COORD, MAX_WORLD_COORD);
        offsetY = clampRange(request.world_y ?? existing.anchor.offsetY ?? 0, MIN_WORLD_Y, MAX_WORLD_Y);
        offsetZ = clampRange(request.world_z ?? existing.anchor.offsetZ, -MAX_WORLD_COORD, MAX_WORLD_COORD);
      } else if (freeCoords) {
        offsetX = clampRange(request.offset_x ?? existing.anchor.offsetX, -MAX_WORLD_COORD, MAX_WORLD_COORD);
        offsetY = clampRange(request.offset_y ?? existing.anchor.offsetY ?? 0, MIN_WORLD_Y, MAX_WORLD_Y);
        offsetZ = clampRange(request.offset_z ?? existing.anchor.offsetZ, -MAX_WORLD_COORD, MAX_WORLD_COORD);
      } else {
        offsetX = clampOffset(request.offset_x ?? existing.anchor.offsetX);
        offsetY = clampRange(request.offset_y ?? existing.anchor.offsetY ?? 0, MIN_WORLD_Y, MAX_WORLD_Y);
        offsetZ = clampOffset(request.offset_z ?? existing.anchor.offsetZ);
      }
    } else if (request.action === 'create') {
      if (request.kind !== 'web' && request.kind !== 'object' && request.kind !== 'mesh') {
        fail('The atelier needs to know whether this is a web window or a 3D object.');
        return;
      }
      const hasWorldCoords =
        request.world_x !== undefined || request.world_y !== undefined || request.world_z !== undefined;
      if ((!request.place && !hasWorldCoords) || !request.title?.trim() || !request.idea?.trim()) {
        fail('A new creation needs a title, an idea, and a place or coordinates in the world.');
        return;
      }
      const activeCount = repo.listCreationRecords(this.deps.db, { limit: 200 }).length;
      if (activeCount >= MAX_ACTIVE_CREATIONS) {
        fail('The atelier is full. Take something down before making more.');
        return;
      }
      kind = request.kind;
      title = request.title.trim();
      idea = request.idea.trim();
      accent = safeAccent(request.accent, creature.palette[1] ?? '#c98a3c');
      place = request.place ?? 'hollow';
      freeCoords = hasWorldCoords;
      if (hasWorldCoords) {
        offsetX = clampRange(request.world_x ?? 0, -MAX_WORLD_COORD, MAX_WORLD_COORD);
        offsetY = clampRange(request.world_y ?? 0, MIN_WORLD_Y, MAX_WORLD_Y);
        offsetZ = clampRange(request.world_z ?? 0, -MAX_WORLD_COORD, MAX_WORLD_COORD);
      } else {
        offsetX = clampOffset(request.offset_x ?? 0);
        offsetY = clampRange(request.offset_y ?? 0, MIN_WORLD_Y, MAX_WORLD_Y);
        offsetZ = clampOffset(request.offset_z ?? 0);
      }
    } else {
      fail('Unknown atelier action.');
      return;
    }

    // Mesh generation needs a configured AI3D provider AND an owner-granted daily allowance;
    // otherwise PopPop transparently falls back to free primitives.
    const meshDayKey = `ai3d_mesh_used:${new Date().toISOString().slice(0, 10)}`;
    const meshAllowance = Math.max(0, this.deps.config.meshDailyAllowance ?? 0);
    const meshUsedToday = Number(repo.getMeta(this.deps.db, meshDayKey) ?? 0);
    const canUseMesh =
      kind === 'mesh' &&
      Boolean(this.deps.brain.generateMesh) &&
      meshAllowance > 0 &&
      meshUsedToday < meshAllowance;
    if (kind === 'mesh' && !canUseMesh) {
      kind = 'object';
    }
    session.kind = kind;
    session.title = title;
    session.creationId = existing?.id ?? null;
    publish();

    // Call brain methods through the receiver: LiveBrain methods read `this.llm`, so a detached
    // reference would throw once the live brain runs a build.
    if (!this.deps.brain.streamBuild && !(kind === 'mesh' && this.deps.brain.generateMesh)) {
      fail('This brain has no atelier yet.');
      return;
    }
    if (this.deps.brain.mode === 'live') {
      const budgetCheck = this.deps.budget.check(new Date());
      if (!budgetCheck.allowed) {
        handleBudgetRefusal(budgetCheck);
        return;
      }
    }

    session.status = 'writing';
    session.message = 'The atelier is writing…';
    publish();

    let lastBroadcast = Date.now();
    let result: { data: string; usage: BrainUsage };
    const atelierReserved = this.deps.brain.mode === 'live' ? this.deps.budget.beginCall() : false;
    if (this.deps.brain.mode === 'live' && !atelierReserved) {
      handleBudgetRefusal(this.deps.budget.check(new Date()));
      return;
    }
    try {
      if (kind === 'mesh' && this.deps.brain.generateMesh) {
        session.message = 'Sculpting a real model from the idea… (this can take a minute)';
        publish();
        repo.setMeta(this.deps.db, meshDayKey, String(meshUsedToday + 1));
        result = await this.deps.brain.generateMesh({ prompt: idea, title });
      } else {
      result = await this.deps.brain.streamBuild!(
        {
          creatureName: creature.name,
          species: creature.species,
          palette: creature.palette,
          action: request.action,
          kind,
          title,
          idea,
          accent,
          placeName: freeCoords
            ? `world coordinates (${offsetX.toFixed(1)}, ${offsetY.toFixed(1)}, ${offsetZ.toFixed(1)})`
            : `${placeDisplayName(place)}${offsetY !== 0 ? ` (elevation y=${offsetY.toFixed(1)})` : ''}`,
          existing: existing
            ? {
                title: existing.title,
                description: existing.description,
                data: existing.data,
                version: existing.version,
                traits: existing.traits,
                parts: existing.parts,
                collider: existing.collider,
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
      }
    } catch (error) {
      this.deps.recordErrorUsage('atelier', error, new Date());
      fail(`The atelier could not finish: ${truncate(errorMessage(error), 160)}`);
      return;
    } finally {
      if (atelierReserved) this.deps.budget.endCall();
    }

    if (this.deps.brain.mode === 'live') this.deps.recordUsage('atelier', result.usage, new Date());
    // Mesh payloads are base64megabytes — never stream them to live viewers.
    session.code = kind === 'mesh' ? '' : result.data;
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
    const existingSpec = existing ? repo.toPublicCreation(existing).spec : null;
    const checkedSpec = 'spec' in checked ? checked.spec ?? null : null;
    const behavior = resolveCreationBehavior({
      prompt: `${title} ${idea}`,
      spec: checkedSpec ?? existingSpec,
      traits:
        ('traits' in checked ? checked.traits : undefined) ??
        (existing && existing.traits.length > 0 ? existing.traits : null),
      parts: { ...(existing?.parts ?? {}), ...(('parts' in checked ? checked.parts : undefined) ?? {}) },
      collider: ('collider' in checked ? checked.collider : undefined) ?? existing?.collider ?? null,
      state: existing?.state ?? null,
    });
    if (!existing && !freeCoords) {
      // New anchored works get room in the shared clearing instead of stacking on the model's offset.
      const spot = placeAnchoredCreation({
        place,
        desired: { offsetX, offsetZ },
        radius: creationFootprintRadius({ kind, data: checked.data }),
        others: repo.listCreationRecords(this.deps.db, { limit: 200 }),
        landRadius: repo.getWorldState(this.deps.db).landRadius,
      });
      offsetX = spot.offsetX;
      offsetZ = spot.offsetZ;
    } else if (!existing) {
      // New free-coordinate works keep the requested world spot when it's clear, else the nearest clear one.
      const spot = resolveFreeWorldPlacement({
        desired: { x: offsetX, z: offsetZ },
        radius: creationFootprintRadius({ kind, data: checked.data }),
        others: repo.listCreationRecords(this.deps.db, { limit: 200 }),
      });
      offsetX = spot.x;
      offsetZ = spot.z;
    }
    try {
      saved = transactional(this.deps.db, () => {
        const description = existing ? existing.description : idea;
        const anchor = { place, offsetX, offsetY, offsetZ, freeCoords };
        const record = existing
          ? repo.updateCreationRecord(this.deps.db, existing.id, {
              title,
              description,
              accent,
              anchor,
              data: checked.data,
              createdBy: existing.createdBy,
              source: existing.source,
              traits: behavior.traits,
              parts: behavior.parts,
              collider: behavior.collider,
              state: behavior.state,
              note: idea,
              ts,
            })
          : repo.createCreationRecord(this.deps.db, {
              kind,
              title,
              description,
              accent,
              anchor,
              data: checked.data,
              createdBy: 'pop',
              source: 'atelier',
              traits: behavior.traits,
              parts: behavior.parts,
              collider: behavior.collider,
              state: behavior.state,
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
          this.deps.db,
          creature,
          kind === 'web' ? { coding: existing ? 4 : 7 } : { making: existing ? 4 : 7 },
          ts,
          events,
        );
        for (const event of events) {
          repo.addEvent(this.deps.db, { ...event, source: 'atelier', ts });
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
    session.code = kind === 'mesh' ? '' : checked.data;
    session.creationId = saved.id;
    session.finishedAt = new Date().toISOString();
    publish();
    this.deps.broadcastSnapshot();
    void this.deps.captureGaze();
  }
}
