import { randomUUID } from 'node:crypto';
import { transactional } from '../db';
import * as repo from '../repo';
import { errorMessage } from '../brain/errors';
import { placeDisplayName, validateCreation } from '../atelier';
import { awardSkills } from '../growth';
import { MAX_ACTIVE_CREATIONS, MAX_CREATION_OFFSET, type CreationKind, type PlaceId } from '../../shared/catalog';
import type { AtelierRequest, BrainUsage, LiveAtelierState } from '../../shared/types';
import type { RunnerDeps } from './types';

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function clampOffset(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.min(MAX_CREATION_OFFSET, Math.max(-MAX_CREATION_OFFSET, value));
}

function safeAccent(value: string | undefined, fallback: string): string {
  if (value && /^#[0-9a-fA-F]{6}$/.test(value)) return value.toLowerCase();
  return /^#[0-9a-fA-F]{6}$/.test(fallback) ? fallback.toLowerCase() : '#c98a3c';
}

export class AtelierRunner {
  private liveAtelier: LiveAtelierState | null = null;
  private queue: AtelierRequest[] = [];
  private running = false;

  constructor(private readonly deps: RunnerDeps) {}

  getLiveState(): LiveAtelierState | null {
    return this.liveAtelier;
  }

  enqueue(request: AtelierRequest): void {
    this.queue.push(request);
    void this.pump();
  }

  private async pump(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      while (this.queue.length > 0) {
        const request = this.queue.shift();
        if (!request) continue;
        try {
          await this.process(request);
        } catch (error) {
          this.deps.warn('atelier request failed:', errorMessage(error));
        }
      }
    } finally {
      this.running = false;
    }
  }

  private async process(request: AtelierRequest): Promise<void> {
    const creature = repo.getCreature(this.deps.db);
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
      this.deps.broadcastAtelier(session);
    };
    const fail = (message: string) => {
      session.status = 'error';
      session.message = message;
      session.finishedAt = new Date().toISOString();
      publish();
      this.deps.log('atelier:', message);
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
    let offsetZ: number;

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
      const activeCount = repo.listCreationRecords(this.deps.db, { limit: 200 }).length;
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

    if (!this.deps.brain.streamBuild) {
      fail('This brain has no atelier yet.');
      return;
    }
    if (this.deps.brain.mode === 'live' && !this.deps.budget.check(new Date()).allowed) {
      fail('The atelier has no budget left for this hour.');
      return;
    }

    session.status = 'writing';
    session.message = 'The atelier is writing…';
    publish();

    let lastBroadcast = Date.now();
    let result: { data: string; usage: BrainUsage };
    try {
      result = await this.deps.brain.streamBuild(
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
      this.deps.recordErrorUsage('atelier', error, new Date());
      fail(`The atelier could not finish: ${truncate(errorMessage(error), 160)}`);
      return;
    }

    if (this.deps.brain.mode === 'live') this.deps.recordUsage('atelier', result.usage, new Date());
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
      saved = transactional(this.deps.db, () => {
        const description = existing ? existing.description : idea;
        const record = existing
          ? repo.updateCreationRecord(this.deps.db, existing.id, {
              title,
              description,
              accent,
              anchor: { place, offsetX, offsetZ },
              data: checked.data,
              note: idea,
              ts,
            })
          : repo.createCreationRecord(this.deps.db, {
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
    session.code = checked.data;
    session.creationId = saved.id;
    session.finishedAt = new Date().toISOString();
    publish();
    this.deps.broadcastSnapshot();
    void this.deps.captureGaze();
  }
}
