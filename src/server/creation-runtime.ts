import { z } from 'zod';
import {
  MAX_ACTIVE_ENTITIES,
  MAX_CREATION_TRAITS,
  MAX_ENTITY_TTL_MS,
  MAX_RULE_EFFECTS,
  creationVerbs,
  defaultStateForTraits,
  inferTraitsFromPrompt,
  nextInstrumentNote,
  syncStateWithTraits,
  type CreationCollider,
  type CreationLiveEvent,
  type CreationParts,
  type CreationTrait,
  type InstrumentTimbre,
  type LauncherTrait,
  type ProjectileSpec,
  type RuleTrait,
  type WorldEntity,
} from '../shared/interactive';
import { PLACES, type PlaceId } from '../shared/catalog';
import type { Creation, ObjectCreationSpec } from '../shared/types';
import type { Db } from './db';
import * as repo from './repo';
import { HttpError } from './errors';

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const text = (max: number) => z.string().trim().min(1).max(max);

export const PROJECTILE_SHAPES = ['pebble', 'sphere', 'acorn', 'arrow', 'star', 'box', 'cone', 'gem'] as const;

export const projectileSchema = z.object({
  shape: z.enum(PROJECTILE_SHAPES).catch('sphere'),
  color: hexColor.catch('#8f6544'),
  size: z.number().min(0.08).max(0.8).catch(0.22),
  emissive: hexColor.optional().catch(undefined),
});

const launcherTraitSchema = z.object({
  type: z.literal('launcher'),
  projectile: projectileSchema,
  minSpeed: z.number().min(2).max(14).catch(4.5),
  maxSpeed: z.number().min(4).max(24).catch(15),
  cooldownMs: z.number().min(150).max(10_000).catch(500),
  spread: z.number().min(0).max(35).catch(4),
  gravityScale: z.number().min(0).max(2.2).catch(0.85),
  ammo: z.number().int().min(1).max(999).nullable().catch(null),
  parts: z
    .object({ pouch: z.string().max(32).optional(), band: z.string().max(32).optional(), muzzle: z.string().max(32).optional() })
    .optional(),
});

const targetTraitSchema = z.object({
  type: z.literal('target'),
  reaction: z.enum(['wobble', 'topple', 'ring', 'burst']).catch('wobble'),
  score: z.number().int().min(1).max(100).catch(5),
  resetMs: z.number().int().min(250).max(30_000).catch(1500),
});

const instrumentTraitSchema = z.object({
  type: z.literal('instrument'),
  timbre: z.enum(['chime', 'bell', 'drum', 'harp', 'horn', 'gong']).catch('chime'),
  notes: z.array(z.number().min(80).max(2000)).min(1).max(12).optional(),
});

const toggleTraitSchema = z.object({
  type: z.literal('toggle'),
  initialOn: z.boolean().catch(true),
  lightColor: hexColor.optional(),
  spinSpeed: z.number().min(0).max(4).optional(),
});

const effectSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('score'), amount: z.number().int().min(-50).max(50).catch(1) }),
  z.object({ type: z.literal('sound'), timbre: z.enum(['chime', 'bell', 'drum', 'harp', 'horn', 'gong']).catch('chime') }),
  z.object({
    type: z.literal('burst'),
    color: hexColor.catch('#f1c46b'),
    count: z.number().int().min(1).max(30).catch(10),
    speed: z.number().min(0.4).max(8).optional().catch(2.4),
  }),
  z.object({
    type: z.literal('emit'),
    projectile: projectileSchema,
    speed: z.number().min(2).max(20).catch(8),
    pitch: z.number().min(-1).max(1.5).optional().catch(undefined),
    spread: z.number().min(0).max(70).optional().catch(10),
    gravityScale: z.number().min(0).max(2.2).optional().catch(0.6),
    ttlMs: z.number().int().min(500).max(MAX_ENTITY_TTL_MS).optional().catch(4000),
  }),
  z.object({
    type: z.literal('light'),
    color: hexColor.catch('#ffd584'),
    intensity: z.number().min(0.1).max(8).catch(2),
    durationMs: z.number().int().min(100).max(5000).catch(800),
  }),
  z.object({ type: z.literal('message'), text: text(120).catch('Magic!') }),
]);

const ruleTraitSchema = z.object({
  type: z.literal('rule'),
  on: z.enum(['hit', 'fire', 'use', 'toggle', 'reset']),
  effects: z.array(effectSchema).min(1).max(MAX_RULE_EFFECTS),
});

export const creationTraitSchema = z.discriminatedUnion('type', [
  launcherTraitSchema,
  targetTraitSchema,
  instrumentTraitSchema,
  toggleTraitSchema,
  ruleTraitSchema,
]);

export const creationTraitsSchema = z
  .array(creationTraitSchema)
  .max(MAX_CREATION_TRAITS)
  .superRefine((traits, ctx) => {
    for (const type of ['launcher', 'target', 'instrument', 'toggle'] as const) {
      if (traits.filter((trait) => trait.type === type).length > 1) {
        ctx.addIssue({ code: 'custom', message: `At most one ${type} trait is allowed per creation.` });
      }
    }
  });

export const creationPartsSchema = z
  .record(
    z.string().min(1).max(32),
    z.object({
      shape: z.string().max(32).optional(),
      node: z.string().max(64).optional(),
      socket: z.tuple([z.number().min(-24).max(24), z.number().min(-20).max(36), z.number().min(-24).max(24)]).optional(),
    }),
  )
  .refine((parts) => Object.keys(parts).length <= 24, { message: 'At most 24 named parts are allowed.' });

export const creationColliderSchema = z.object({
  type: z.enum(['sphere', 'box', 'cylinder']).catch('sphere'),
  radius: z.number().min(0.15).max(3).optional(),
  height: z.number().min(0.2).max(8).optional(),
  size: z.tuple([z.number().min(0.1).max(6), z.number().min(0.1).max(8), z.number().min(0.1).max(6)]).optional(),
});

export function parseTraits(raw: unknown): { ok: true; traits: CreationTrait[] } | { ok: false; error: string } {
  const parsed = creationTraitsSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues.map((i) => `${i.path.join('.') || 'traits'}: ${i.message}`).join('; ') };
  }
  return { ok: true, traits: parsed.data as CreationTrait[] };
}

export function parseParts(raw: unknown): { ok: true; parts: CreationParts } | { ok: false; error: string } {
  const parsed = creationPartsSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues.map((i) => `${i.path.join('.') || 'parts'}: ${i.message}`).join('; ') };
  }
  return { ok: true, parts: parsed.data as CreationParts };
}

export function parseCollider(raw: unknown): { ok: true; collider: CreationCollider } | { ok: false; error: string } {
  const parsed = creationColliderSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues.map((i) => `${i.path.join('.') || 'collider'}: ${i.message}`).join('; ') };
  }
  return { ok: true, collider: parsed.data as CreationCollider };
}

function colliderFromSpec(spec: ObjectCreationSpec | null): CreationCollider {
  if (!spec || spec.shapes.length === 0) return { type: 'sphere', radius: 0.6 };
  let maxR = 0.3;
  let maxY = 0.4;
  for (const shape of spec.shapes) {
    const [sx, sy, sz] = shape.scale;
    const [px, py, pz] = shape.position;
    const r = Math.hypot(px, pz) + Math.max(sx, sz) * 0.5;
    maxR = Math.max(maxR, r);
    maxY = Math.max(maxY, py + sy * 0.5);
  }
  return { type: 'sphere', radius: Math.max(0.35, Math.min(2.4, Math.max(maxR * 0.7, Math.min(1.2, maxY * 0.5)))) };
}

export function resolveCreationBehavior(input: {
  prompt?: string;
  spec?: ObjectCreationSpec | null;
  traits?: CreationTrait[] | null;
  parts?: CreationParts | null;
  collider?: CreationCollider | null;
  state?: Record<string, unknown> | null;
}): { traits: CreationTrait[]; parts: CreationParts; collider: CreationCollider; state: Record<string, unknown> } {
  const inferred = inferTraitsFromPrompt(input.prompt ?? '');
  const traits = input.traits ?? inferred.traits;
  const parts: CreationParts = { ...inferred.parts, ...(input.parts ?? {}) };
  for (const shape of input.spec?.shapes ?? []) {
    if (shape.part && !parts[shape.part]) parts[shape.part] = { shape: shape.part };
  }
  const collider =
    input.collider ??
    (inferred.traits.length > 0 && (input.traits == null || input.traits.length > 0)
      ? inferred.collider
      : colliderFromSpec(input.spec ?? null));
  const state = syncStateWithTraits(traits, input.state);
  return { traits, parts, collider, state };
}

export function creationWorldPosition(creation: Pick<Creation, 'anchor'> | Pick<repo.CreationRecord, 'anchor'>): { x: number; y: number; z: number } {
  const anchor = creation.anchor;
  const place = PLACES[anchor.place as PlaceId];
  return {
    x: anchor.freeCoords ? anchor.offsetX : (place?.feature.x ?? 0) + anchor.offsetX,
    y: anchor.offsetY ?? 0,
    z: anchor.freeCoords ? anchor.offsetZ : (place?.feature.z ?? 0) + anchor.offsetZ,
  };
}

function colliderCenterOffset(collider: CreationCollider): number {
  if (collider.type === 'sphere') return collider.radius ?? 0.7;
  if (collider.type === 'box') return (collider.size?.[1] ?? 1.2) * 0.5;
  return (collider.height ?? 1.2) * 0.5;
}

function colliderRadius(collider: CreationCollider): number {
  if (collider.type === 'sphere') return collider.radius ?? 0.7;
  if (collider.type === 'box') {
    const s = collider.size ?? [1.2, 1.2, 1.2];
    return Math.max(s[0], s[2]) * 0.5;
  }
  return Math.max(0.25, collider.radius ?? 0.65);
}

function vec3Normalize(x: number, y: number, z: number): [number, number, number] {
  const len = Math.hypot(x, y, z);
  if (!Number.isFinite(len) || len < 1e-6) return [0, 0.18, 1];
  return [x / len, y / len, z / len];
}

function segmentSphereHit(
  p0: { x: number; y: number; z: number },
  p1: { x: number; y: number; z: number },
  center: { x: number; y: number; z: number },
  radius: number,
): number | null {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const dz = p1.z - p0.z;
  const fx = p0.x - center.x;
  const fy = p0.y - center.y;
  const fz = p0.z - center.z;
  const a = dx * dx + dy * dy + dz * dz;
  const c = fx * fx + fy * fy + fz * fz - radius * radius;
  if (a < 1e-10) return c <= 0 ? 0 : null;
  const b = 2 * (fx * dx + fy * dy + fz * dz);
  const disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const sq = Math.sqrt(disc);
  const t1 = (-b - sq) / (2 * a);
  const t2 = (-b + sq) / (2 * a);
  if (t1 >= 0 && t1 <= 1) return t1;
  if (t2 >= 0 && t2 <= 1) return t2;
  return null;
}

/** Low-arc ballistic launch direction from `from` to `to` for a given speed and gravity. */
export function autoAimDirection(
  from: { x: number; y: number; z: number },
  to: { x: number; y: number; z: number },
  speed: number,
  gravity: number,
): [number, number, number] {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const d = Math.hypot(dx, dz);
  if (d < 0.05) return [0, 0.25, 1];
  if (gravity <= 0.01) return vec3Normalize(dx, (to.y - from.y) / Math.max(d, 1), dz);
  const h = to.y - from.y;
  const v2 = speed * speed;
  const disc = v2 * v2 - gravity * (gravity * d * d + 2 * h * v2);
  let tanTheta: number;
  if (disc < 0) {
    tanTheta = 0.65;
  } else {
    tanTheta = (v2 - Math.sqrt(disc)) / (gravity * d);
    if (!Number.isFinite(tanTheta) || tanTheta < -0.25 || tanTheta > 2.2) tanTheta = 0.55;
  }
  const invD = 1 / d;
  return vec3Normalize(dx * invD, tanTheta, dz * invD);
}

export interface CreationWorldDeps {
  db: Db;
  landRadius(): number;
  getPopPosition(): { x: number; z: number } | null;
  broadcastLive(event: CreationLiveEvent): void;
  broadcastEntities(entities: WorldEntity[]): void;
  onPopHit(hit: { entityId: number; x: number; y: number; z: number; color: string; label: string }): void;
  onPopPlayHit?(playId: string, hit: { targetId: number | null; points: number; label: string; reaction: string }): void;
  log?(...args: unknown[]): void;
}

export interface InteractionInput {
  creationId: number;
  verb: string;
  params?: Record<string, unknown>;
  actorKey: string;
  actorName: string;
  nowMs?: number;
  playId?: string;
}

export interface InteractionResult {
  ok: true;
  id: number;
  verb: string;
  label: string;
  message?: string;
  state: Record<string, unknown>;
  creation: Creation;
  spawned?: WorldEntity[];
  hit?: boolean;
}

export interface HitOutcome {
  targetId: number;
  title: string;
  points: number;
  score: number;
  reaction: 'wobble' | 'topple' | 'ring' | 'burst';
  label: string;
  messages: string[];
}

export class CreationWorld {
  private entities: WorldEntity[] = [];
  private nextEntityId = 1;
  private readonly entityAge = new Map<number, number>();
  private readonly attribution = new Map<number, string>();
  private timer: NodeJS.Timeout | null = null;
  private tickCount = 0;
  private stopped = false;

  constructor(
    private readonly deps: CreationWorldDeps,
    private readonly rng: () => number = Math.random,
  ) {}

  stop(): void {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.entities = [];
    this.entityAge.clear();
    this.attribution.clear();
  }

  getEntities(): WorldEntity[] {
    return this.entities.map((entity) => ({ ...entity, visual: { ...entity.visual } }));
  }

  getEntityCount(): number {
    return this.entities.length;
  }

  private ensureTimer(): void {
    if (this.timer || this.stopped) return;
    this.timer = setInterval(() => this.tick(), 33);
    this.timer.unref?.();
  }

  private stopTimerIfIdle(): void {
    if (this.entities.length === 0 && this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private tick(): void {
    if (this.entities.length === 0) {
      this.stopTimerIfIdle();
      return;
    }
    this.step(1 / 30);
    this.tickCount += 1;
    if (this.entities.length === 0) {
      this.deps.broadcastEntities([]);
      this.stopTimerIfIdle();
    } else if (this.tickCount % 2 === 0) {
      this.deps.broadcastEntities(this.getEntities());
    }
  }

  private spawnEntity(input: {
    ownerCreationId: number | null;
    visual: ProjectileSpec;
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    radius: number;
    gravity: number;
    ttlMs: number;
    playId?: string;
  }): WorldEntity | null {
    if (this.entities.length >= MAX_ACTIVE_ENTITIES) return null;
    const entity: WorldEntity = {
      id: this.nextEntityId++,
      kind: 'projectile',
      ownerCreationId: input.ownerCreationId,
      visual: input.visual,
      x: Number(input.x.toFixed(3)),
      y: Number(input.y.toFixed(3)),
      z: Number(input.z.toFixed(3)),
      vx: Number(input.vx.toFixed(3)),
      vy: Number(input.vy.toFixed(3)),
      vz: Number(input.vz.toFixed(3)),
      radius: Math.max(0.08, Math.min(0.6, input.radius)),
      gravity: Number(input.gravity.toFixed(3)),
      ttlMs: Math.max(200, Math.min(MAX_ENTITY_TTL_MS, Math.round(input.ttlMs))),
    };
    this.entities.push(entity);
    this.entityAge.set(entity.id, 0);
    if (input.playId) this.attribution.set(entity.id, input.playId);
    this.ensureTimer();
    return entity;
  }

  private removeEntity(id: number, reason: 'hit' | 'ground' | 'ttl' | 'bounds'): void {
    const index = this.entities.findIndex((entity) => entity.id === id);
    if (index >= 0) this.entities.splice(index, 1);
    this.entityAge.delete(id);
    this.attribution.delete(id);
    if (reason === 'ground') {
      // Lingering puffs are represented as a tiny burst FX rather than persisted entities.
      const entity = this.entities.find((e) => e.id === id);
      if (entity) this.deps.broadcastLive({ kind: 'fx', id: entity.ownerCreationId ?? 0, fx: 'burst', x: entity.x, y: entity.y + 0.08, z: entity.z, color: entity.visual.color, count: 4 });
    }
  }

  private applyEffects(
    record: repo.CreationRecord,
    state: Record<string, unknown>,
    effects: Extract<CreationTrait, { type: 'rule' }>['effects'],
    nowMs: number,
    opts: { dir?: [number, number, number]; playId?: string; ownerCreationId?: number },
  ): { changed: boolean; messages: string[]; sounds: InstrumentTimbre[]; spawned: WorldEntity[] } {
    let changed = false;
    const messages: string[] = [];
    const sounds: InstrumentTimbre[] = [];
    const spawned: WorldEntity[] = [];
    const pos = creationWorldPosition(record);
    let baseYaw = 0;
    let basePitch = 0.45;
    if (opts.dir) {
      baseYaw = Math.atan2(opts.dir[0], opts.dir[2]);
      basePitch = Math.asin(Math.max(-1, Math.min(1, opts.dir[1])));
    }
    for (const effect of effects) {
      switch (effect.type) {
        case 'score':
          state.score = (typeof state.score === 'number' ? state.score : 0) + effect.amount;
          changed = true;
          break;
        case 'sound':
          sounds.push(effect.timbre);
          this.deps.broadcastLive({
            kind: 'fx',
            id: record.id,
            fx: 'sound',
            x: pos.x,
            y: pos.y + 0.9,
            z: pos.z,
            timbre: effect.timbre,
            color: record.accent,
          });
          break;
        case 'burst':
          this.deps.broadcastLive({
            kind: 'fx',
            id: record.id,
            fx: 'burst',
            x: pos.x,
            y: pos.y + 0.9,
            z: pos.z,
            color: effect.color,
            count: effect.count,
          });
          break;
        case 'light':
          this.deps.broadcastLive({
            kind: 'fx',
            id: record.id,
            fx: 'light',
            x: pos.x,
            y: pos.y + 1.0,
            z: pos.z,
            color: effect.color,
            intensity: effect.intensity,
          });
          break;
        case 'message':
          messages.push(effect.text);
          this.deps.broadcastLive({
            kind: 'fx',
            id: record.id,
            fx: 'message',
            x: pos.x,
            y: pos.y + 1.2,
            z: pos.z,
            text: effect.text,
            color: record.accent,
          });
          break;
        case 'emit': {
          const yaw = baseYaw + ((this.rng() - 0.5) * 2 * ((effect.spread ?? 12) * Math.PI)) / 180;
          const pitch = effect.pitch ?? basePitch + 0.35;
          const cp = Math.cos(pitch);
          const dir = vec3Normalize(Math.sin(yaw) * cp, Math.sin(pitch), Math.cos(yaw) * cp);
          const start = { x: pos.x + dir[0] * 0.5, y: pos.y + 1.0, z: pos.z + dir[2] * 0.5 };
          const created = this.spawnEntity({
            ownerCreationId: opts.ownerCreationId ?? record.id,
            visual: effect.projectile,
            x: start.x,
            y: start.y,
            z: start.z,
            vx: dir[0] * effect.speed,
            vy: dir[1] * effect.speed,
            vz: dir[2] * effect.speed,
            radius: Math.max(0.08, effect.projectile.size * 0.55),
            gravity: 9.8 * (effect.gravityScale ?? 0.6),
            ttlMs: effect.ttlMs ?? 4000,
            playId: opts.playId,
          });
          if (created) spawned.push(created);
          break;
        }
      }
    }
    return { changed, messages, sounds, spawned };
  }

  private applyRules(
    record: repo.CreationRecord,
    state: Record<string, unknown>,
    trigger: RuleTrait['on'],
    nowMs: number,
    opts: { dir?: [number, number, number]; playId?: string; ownerCreationId?: number },
  ) {
    let changed = false;
    const messages: string[] = [];
    const sounds: InstrumentTimbre[] = [];
    const spawned: WorldEntity[] = [];
    for (const trait of record.traits) {
      if (trait.type !== 'rule' || trait.on !== trigger) continue;
      const result = this.applyEffects(record, state, trait.effects, nowMs, opts);
      if (result.changed) changed = true;
      messages.push(...result.messages);
      sounds.push(...result.sounds);
      spawned.push(...result.spawned);
    }
    return { changed, messages, sounds, spawned };
  }

  private partOrigin(record: repo.CreationRecord, trait: LauncherTrait, anchor: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
    const fallback = { x: anchor.x, y: anchor.y + 0.95, z: anchor.z };
    let spec: ObjectCreationSpec | null = null;
    if (record.kind === 'object') {
      try {
        spec = JSON.parse(record.data) as ObjectCreationSpec;
      } catch {
        spec = null;
      }
    }
    if (!spec) return fallback;
    const names = [trait.parts?.muzzle, trait.parts?.pouch, trait.parts?.band].filter(Boolean) as string[];
    for (const name of names) {
      const shape = spec.shapes.find((s) => s.part === name);
      if (shape) {
        return { x: anchor.x + shape.position[0], y: anchor.y + shape.position[1], z: anchor.z + shape.position[2] };
      }
      const socket = record.parts[name]?.socket;
      if (socket) return { x: anchor.x + socket[0], y: anchor.y + socket[1], z: anchor.z + socket[2] };
    }
    return fallback;
  }

  private findAutoTarget(record: repo.CreationRecord, from: { x: number; y: number; z: number }): { x: number; y: number; z: number } | null {
    const all = repo.listPublicCreations(this.deps.db, 80).filter((c) => c.id !== record.id);
    let best: { x: number; y: number; z: number } | null = null;
    let bestScore = Infinity;
    for (const creation of all) {
      const pos = creationWorldPosition(creation);
      const collider = creation.collider ?? { type: 'sphere' as const, radius: 0.6 };
      const centerY = pos.y + colliderCenterOffset(collider);
      const d = Math.hypot(pos.x - from.x, pos.z - from.z);
      const isTarget = (creation.traits ?? []).some((t) => t.type === 'target');
      const score = d + (isTarget ? 0 : 12);
      if (d > 0.8 && score < bestScore) {
        bestScore = score;
        best = { x: pos.x, y: centerY, z: pos.z };
      }
    }
    return best;
  }

  interact(input: InteractionInput): InteractionResult {
    const nowMs = input.nowMs ?? Date.now();
    const record = repo.getCreationRecord(this.deps.db, input.creationId);
    if (!record || record.status !== 'active') {
      throw new HttpError(404, 'not_found', 'No such creation.');
    }
    const traits = record.traits;
    const state = syncStateWithTraits(traits, record.state);
    const params = input.params ?? {};
    const pos = creationWorldPosition(record);
    const persist = (extraLive: CreationLiveEvent[] = []) => {
      repo.updateCreationStateRecord(this.deps.db, record.id, state);
      const published: CreationLiveEvent[] = [{ kind: 'state', id: record.id, state: { ...state } }, ...extraLive];
      for (const event of published) this.deps.broadcastLive(event);
    };
    const updatedRecord = (): Creation => {
      const fresh = repo.getCreationRecord(this.deps.db, record.id)!;
      return repo.toPublicCreation(fresh);
    };

    if (input.verb === 'reset') {
      const fresh = defaultStateForTraits(traits);
      for (const key of Object.keys(state)) delete state[key];
      Object.assign(state, fresh);
      const rules = this.applyRules(record, state, 'reset', nowMs, {});
      persist();
      const label = `Reset "${record.title}".`;
      repo.addEvent(this.deps.db, {
        kind: 'creation_use',
        summary: `${input.actorName} reset "${record.title}".`,
        data: { creationId: record.id, verb: 'reset', actor: input.actorKey },
        source: input.actorKey === 'pop' ? 'brain' : 'visitor',
        ts: new Date(nowMs).toISOString(),
      });
      return { ok: true, id: record.id, verb: 'reset', label, message: rules.messages.join(' '), state: { ...state }, creation: updatedRecord(), spawned: rules.spawned };
    }

    if (input.verb === 'reload') {
      const launcher = traits.find((t): t is LauncherTrait => t.type === 'launcher');
      if (!launcher) throw new HttpError(400, 'unsupported_verb', 'This creation is not a launcher.');
      state.ammoRemaining = launcher.ammo;
      state.cooldownUntil = 0;
      persist();
      return { ok: true, id: record.id, verb: 'reload', label: `Reloaded "${record.title}".`, state: { ...state }, creation: updatedRecord() };
    }

    if (input.verb === 'fire' || input.verb === 'pull' || input.verb === 'release') {
      const launcher = traits.find((t): t is LauncherTrait => t.type === 'launcher');
      if (!launcher) throw new HttpError(400, 'unsupported_verb', 'This creation cannot be fired.');
      const cooldownUntil = typeof state.cooldownUntil === 'number' ? state.cooldownUntil : 0;
      if (cooldownUntil > nowMs) {
        const wait = Math.max(1, Math.ceil((cooldownUntil - nowMs) / 1000));
        throw new HttpError(429, 'cooldown', `Still winding back — try again in ${wait}s.`, wait);
      }
      if (typeof state.ammoRemaining === 'number' && state.ammoRemaining <= 0) {
        throw new HttpError(409, 'empty', 'It is out of ammunition. Reset it to reload.');
      }
      if (this.entities.length >= MAX_ACTIVE_ENTITIES) {
        throw new HttpError(429, 'too_busy', 'Too many things are flying right now — try again in a moment.', 1);
      }
      const pullRaw = typeof params.pull === 'number' && Number.isFinite(params.pull) ? params.pull : 0.75;
      const pull = Math.max(0.1, Math.min(1, pullRaw));
      const speed = launcher.minSpeed + (launcher.maxSpeed - launcher.minSpeed) * pull;
      const origin = this.partOrigin(record, launcher, pos);
      let dir: [number, number, number];
      const hasDir = ['dirX', 'dirY', 'dirZ'].every((key) => typeof params[key] === 'number' && Number.isFinite(params[key] as number));
      if (hasDir) {
        dir = vec3Normalize(params.dirX as number, params.dirY as number, params.dirZ as number);
      } else if (typeof params.yaw === 'number' || typeof params.pitch === 'number') {
        const yaw = typeof params.yaw === 'number' && Number.isFinite(params.yaw) ? params.yaw : 0;
        const pitch = typeof params.pitch === 'number' && Number.isFinite(params.pitch) ? Math.max(-0.6, Math.min(1.2, params.pitch)) : 0.25;
        dir = vec3Normalize(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
      } else {
        const target = this.findAutoTarget(record, origin);
        if (target) {
          dir = autoAimDirection(origin, target, speed, 9.8 * launcher.gravityScale);
        } else {
          // Aim roughly toward the middle of the clearing, with a gentle arc.
          const len = Math.hypot(pos.x, pos.z);
          const ox = len > 0.5 ? -pos.x / len : 0;
          const oz = len > 0.5 ? -pos.z / len : 1;
          dir = vec3Normalize(ox, 0.22, oz);
        }
      }
      if (launcher.spread > 0) {
        const spreadRad = (launcher.spread * Math.PI) / 180;
        const yaw = Math.atan2(dir[0], dir[2]) + (this.rng() - 0.5) * 2 * spreadRad;
        const horizontal = Math.hypot(dir[0], dir[2]);
        dir = vec3Normalize(Math.sin(yaw) * horizontal, dir[1], Math.cos(yaw) * horizontal);
      }
      const entity = this.spawnEntity({
        ownerCreationId: record.id,
        visual: launcher.projectile,
        x: origin.x + dir[0] * 0.55,
        y: origin.y + 0.12,
        z: origin.z + dir[2] * 0.55,
        vx: dir[0] * speed,
        vy: dir[1] * speed,
        vz: dir[2] * speed,
        radius: Math.max(0.1, launcher.projectile.size * 0.55),
        gravity: 9.8 * launcher.gravityScale,
        ttlMs: 5200,
        playId: input.playId,
      });
      if (!entity) throw new HttpError(429, 'too_busy', 'Too many things are flying right now — try again in a moment.', 1);
      state.cooldownUntil = nowMs + launcher.cooldownMs;
      state.shots = (typeof state.shots === 'number' ? state.shots : 0) + 1;
      if (typeof state.ammoRemaining === 'number') state.ammoRemaining = Math.max(0, state.ammoRemaining - 1);
      const rules = this.applyRules(record, state, 'fire', nowMs, { dir, playId: input.playId, ownerCreationId: record.id });
      repo.updateCreationStateRecord(this.deps.db, record.id, state);
      const label = `${input.actorName} fired "${record.title}" (${launcher.projectile.shape}).`;
      this.deps.broadcastLive({ kind: 'state', id: record.id, state: { ...state } });
      this.deps.broadcastLive({
        kind: 'use',
        id: record.id,
        verb: input.verb,
        actorName: input.actorName,
        label,
        sound: 'twang',
        text: rules.messages.join(' ') || undefined,
        x: origin.x,
        y: origin.y,
        z: origin.z,
      });
      this.deps.broadcastEntities(this.getEntities());
      repo.addEvent(this.deps.db, {
        kind: 'creation_use',
        summary: label,
        data: { creationId: record.id, verb: 'fire', actor: input.actorKey, pull: Number(pull.toFixed(2)), entityId: entity.id },
        source: input.actorKey === 'pop' ? 'brain' : 'visitor',
        ts: new Date(nowMs).toISOString(),
      });
      return {
        ok: true,
        id: record.id,
        verb: input.verb,
        label,
        message: rules.messages.join(' ') || undefined,
        state: { ...state },
        creation: updatedRecord(),
        spawned: [entity, ...rules.spawned],
      };
    }

    if (input.verb === 'play') {
      const instrument = traits.find((t) => t.type === 'instrument');
      if (!instrument || instrument.type !== 'instrument') {
        throw new HttpError(400, 'unsupported_verb', 'This creation is not an instrument.');
      }
      state.plays = (typeof state.plays === 'number' ? state.plays : 0) + 1;
      const noteSeed = (typeof state.plays === 'number' ? state.plays : 1) + Math.floor(nowMs / 1000);
      const notes = instrument.notes && instrument.notes.length > 0 ? instrument.notes : undefined;
      const rules = this.applyRules(record, state, 'use', nowMs, {});
      persist();
      const label = `${input.actorName} played "${record.title}" (${instrument.timbre}).`;
      this.deps.broadcastLive({
        kind: 'use',
        id: record.id,
        verb: 'play',
        actorName: input.actorName,
        label,
        sound: 'instrument',
        timbre: instrument.timbre,
        notes: notes ?? [nextInstrumentNote(instrument.timbre, noteSeed)],
        text: rules.messages.join(' ') || undefined,
        x: pos.x,
        y: pos.y + 0.9,
        z: pos.z,
      });
      repo.addEvent(this.deps.db, {
        kind: 'creation_use',
        summary: label,
        data: { creationId: record.id, verb: 'play', actor: input.actorKey },
        source: input.actorKey === 'pop' ? 'brain' : 'visitor',
        ts: new Date(nowMs).toISOString(),
      });
      return { ok: true, id: record.id, verb: 'play', label, message: rules.messages.join(' ') || undefined, state: { ...state }, creation: updatedRecord(), spawned: rules.spawned };
    }

    if (input.verb === 'toggle') {
      const toggle = traits.find((t) => t.type === 'toggle');
      if (!toggle || toggle.type !== 'toggle') {
        throw new HttpError(400, 'unsupported_verb', 'This creation cannot be switched on or off.');
      }
      const nextOn = !(state.on ?? toggle.initialOn);
      state.on = nextOn;
      const rules = this.applyRules(record, state, 'toggle', nowMs, {});
      persist();
      const label = `${input.actorName} switched ${nextOn ? 'on' : 'off'} "${record.title}".`;
      this.deps.broadcastLive({
        kind: 'use',
        id: record.id,
        verb: 'toggle',
        actorName: input.actorName,
        label,
        sound: nextOn ? 'on' : 'off',
        timbre: nextOn ? 'chime' : 'bell',
        text: rules.messages.join(' ') || undefined,
        x: pos.x,
        y: pos.y + 0.9,
        z: pos.z,
      });
      if (toggle.lightColor) {
        this.deps.broadcastLive({
          kind: 'fx',
          id: record.id,
          fx: 'light',
          x: pos.x,
          y: pos.y + 1.0,
          z: pos.z,
          color: toggle.lightColor,
          intensity: nextOn ? 2.2 : 0.3,
        });
      }
      repo.addEvent(this.deps.db, {
        kind: 'creation_use',
        summary: label,
        data: { creationId: record.id, verb: 'toggle', actor: input.actorKey, on: nextOn },
        source: input.actorKey === 'pop' ? 'brain' : 'visitor',
        ts: new Date(nowMs).toISOString(),
      });
      return { ok: true, id: record.id, verb: 'toggle', label, message: rules.messages.join(' ') || undefined, state: { ...state }, creation: updatedRecord(), spawned: rules.spawned };
    }

    if (input.verb === 'use') {
      const hasUseRule = traits.some((t) => t.type === 'rule' && t.on === 'use');
      if (!hasUseRule) throw new HttpError(400, 'unsupported_verb', 'This creation has nothing to use.');
      const rules = this.applyRules(record, state, 'use', nowMs, {});
      if (rules.changed) repo.updateCreationStateRecord(this.deps.db, record.id, state);
      persist();
      const label = `${input.actorName} used "${record.title}".${rules.messages.length ? ` ${rules.messages.join(' ')}` : ''}`;
      this.deps.broadcastLive({
        kind: 'use',
        id: record.id,
        verb: 'use',
        actorName: input.actorName,
        label,
        x: pos.x,
        y: pos.y + 0.9,
        z: pos.z,
      });
      if (rules.spawned.length > 0) this.deps.broadcastEntities(this.getEntities());
      repo.addEvent(this.deps.db, {
        kind: 'creation_use',
        summary: label,
        data: { creationId: record.id, verb: 'use', actor: input.actorKey },
        source: input.actorKey === 'pop' ? 'brain' : 'visitor',
        ts: new Date(nowMs).toISOString(),
      });
      return { ok: true, id: record.id, verb: 'use', label, message: rules.messages.join(' ') || undefined, state: { ...state }, creation: updatedRecord(), spawned: rules.spawned };
    }

    const available = creationVerbs(traits, state).map((verb) => verb.id);
    throw new HttpError(400, 'unsupported_verb', `"${input.verb}" is not something this creation can do${available.length ? ` (try ${available.join(', ')})` : ''}.`);
  }

  private hitCreation(record: repo.CreationRecord, entity: WorldEntity, nowMs: number, hitPoint: { x: number; y: number; z: number }, playId?: string): HitOutcome {
    const traits = record.traits;
    const state = syncStateWithTraits(traits, record.state);
    const target = traits.find((t) => t.type === 'target');
    let points = 0;
    let reaction: HitOutcome['reaction'] = 'wobble';
    const messages: string[] = [];
    const sounds: InstrumentTimbre[] = [];
    const spawned: WorldEntity[] = [];
    let changed = false;
    if (target && target.type === 'target') {
      points = target.score;
      reaction = target.reaction;
      state.hits = (typeof state.hits === 'number' ? state.hits : 0) + 1;
      state.score = (typeof state.score === 'number' ? state.score : 0) + target.score;
      state.toppledUntil = nowMs + Math.max(600, Math.min(3000, target.resetMs));
      changed = true;
    }
    // Hit rules on targets and reactive objects.
    const rules = traits.some((t) => t.type === 'rule' && t.on === 'hit')
      ? this.applyRules(record, state, 'hit', nowMs, { dir: [-entity.vx, -entity.vy, -entity.vz], playId, ownerCreationId: entity.ownerCreationId ?? undefined })
      : { changed: false, messages: [], sounds: [], spawned: [] };
    if (rules.changed) changed = true;
    messages.push(...rules.messages);
    sounds.push(...rules.sounds);
    spawned.push(...rules.spawned);
    if (target) changed = true;
    if (changed) repo.updateCreationStateRecord(this.deps.db, record.id, state);
    const label = target
      ? `Hit "${record.title}" (+${points})`
      : rules.messages.length > 0
        ? `Hit "${record.title}" — ${rules.messages.join(' ')}`
        : `Tapped "${record.title}"`;
    const score = typeof state.score === 'number' ? state.score : 0;
    if (points > 0 || (target && target.type === 'target')) {
      this.deps.broadcastLive({ kind: 'state', id: record.id, state: { ...state } });
    }
    this.deps.broadcastLive({
      kind: 'hit',
      id: record.id,
      targetKind: 'creation',
      entityId: entity.id,
      x: hitPoint.x,
      y: hitPoint.y,
      z: hitPoint.z,
      color: entity.visual.color,
      reaction,
      points,
      score,
      label,
    });
    const ts = new Date(nowMs).toISOString();
    repo.addEvent(this.deps.db, {
      kind: 'creation_hit',
      summary: `${label}.`,
      data: { creationId: record.id, points, score, entityId: entity.id, reaction },
      source: 'system',
      ts,
    });
    if (playId) {
      this.deps.onPopPlayHit?.(playId, { targetId: record.id, points, label, reaction });
    }
    if (spawned.length > 0) this.deps.broadcastEntities(this.getEntities());
    return { targetId: record.id, title: record.title, points, score, reaction, label, messages };
  }

  /** Advance projectiles by a fixed step (public so unit tests can drive deterministic physics). */
  step(dtSeconds: number): void {
    if (this.entities.length === 0) return;
    const nowMs = Date.now();
    const landRadius = this.deps.landRadius();
    const creations = repo.listPublicCreations(this.deps.db, 80).map((creation) => ({
      creation,
      pos: creationWorldPosition(creation),
      collider: creation.collider ?? { type: 'sphere' as const, radius: 0.65 },
    }));
    const pop = this.deps.getPopPosition();
    const list = [...this.entities];
    const existingIds = new Set(list.map((entity) => entity.id));
    const survivors = new Set<number>();
    for (const entity of list) {
      entity.ttlMs -= dtSeconds * 1000;
      const age = (this.entityAge.get(entity.id) ?? 0) + dtSeconds * 1000;
      this.entityAge.set(entity.id, age);
      if (entity.ttlMs <= 0) {
        this.removeEntity(entity.id, 'ttl');
        continue;
      }
      const p0 = { x: entity.x, y: entity.y, z: entity.z };
      entity.vy -= entity.gravity * dtSeconds;
      const next = {
        x: entity.x + entity.vx * dtSeconds,
        y: entity.y + entity.vy * dtSeconds,
        z: entity.z + entity.vz * dtSeconds,
      };

      // Swept collisions against creation colliders, nearest hit first.
      let hit: { index: number; t: number; point: { x: number; y: number; z: number } } | null = null;
      for (let i = 0; i < creations.length; i += 1) {
        const item = creations[i];
        if (entity.ownerCreationId === item.creation.id && age < 350) continue;
        const center = {
          x: item.pos.x,
          y: item.pos.y + colliderCenterOffset(item.collider),
          z: item.pos.z,
        };
        const radius = colliderRadius(item.collider) + entity.radius;
        const t = segmentSphereHit(p0, next, center, radius);
        if (t !== null && (!hit || t < hit.t)) {
          hit = {
            index: i,
            t,
            point: {
              x: p0.x + (next.x - p0.x) * t,
              y: p0.y + (next.y - p0.y) * t,
              z: p0.z + (next.z - p0.z) * t,
            },
          };
        }
      }

      // PopPop can be bonked too (unless the projectile was just launched on top of it).
      let popHit = false;
      if (pop && age > 140) {
        const center = { x: pop.x, y: 0.75, z: pop.z };
        const t = segmentSphereHit(p0, next, center, 0.72 + entity.radius);
        if (t !== null && (!hit || t < hit.t)) {
          popHit = true;
          hit = {
            index: -1,
            t,
            point: {
              x: p0.x + (next.x - p0.x) * t,
              y: p0.y + (next.y - p0.y) * t,
              z: p0.z + (next.z - p0.z) * t,
            },
          };
          // Keep index -1 to mark the PopPop hit.
        }
      }

      if (hit) {
        const playId = this.attribution.get(entity.id);
        if (hit.index === -1) {
          this.removeEntity(entity.id, 'hit');
          const label = `A ${entity.visual.shape} from "${creations.find((c) => c.creation.id === entity.ownerCreationId)?.creation.title ?? 'a launcher'}" bonked PopPop!`;
          if (playId) this.deps.onPopPlayHit?.(playId, { targetId: null, points: 0, label, reaction: 'startle' });
          this.deps.broadcastLive({
            kind: 'hit',
            id: null,
            targetKind: 'pop',
            entityId: entity.id,
            x: hit.point.x,
            y: hit.point.y,
            z: hit.point.z,
            color: entity.visual.color,
            reaction: 'startle',
            points: 0,
            label,
          });
          this.deps.onPopHit({
            entityId: entity.id,
            x: hit.point.x,
            y: hit.point.y,
            z: hit.point.z,
            color: entity.visual.color,
            label,
          });
        } else {
          const record = repo.getCreationRecord(this.deps.db, creations[hit.index].creation.id);
          this.removeEntity(entity.id, 'hit');
          if (record && record.status === 'active') {
            this.hitCreation(record, entity, nowMs, hit.point, playId ?? undefined);
          }
        }
        continue;
      }

      // Ground bounce / roll.
      if (next.y <= entity.radius) {
        next.y = entity.radius;
        if (entity.vy < -0.8) {
          entity.vy = -entity.vy * 0.32;
          entity.vx *= 0.72;
          entity.vz *= 0.72;
        } else {
          entity.vy = 0;
          entity.vx *= 0.9;
          entity.vz *= 0.9;
          if (Math.hypot(entity.vx, entity.vz) < 0.25 && entity.ttlMs > 450) entity.ttlMs = 450;
        }
      }
      if (next.y < -2 || Math.hypot(next.x, next.z) > landRadius + 10) {
        this.removeEntity(entity.id, 'bounds');
        continue;
      }
      entity.x = Number(next.x.toFixed(3));
      entity.y = Number(next.y.toFixed(3));
      entity.z = Number(next.z.toFixed(3));
      survivors.add(entity.id);
    }
    // Keep survivors in order and preserve any entities spawned re-entrantly by hit rules.
    this.entities = this.entities.filter((entity) => !existingIds.has(entity.id) || survivors.has(entity.id));
  }
}

/** Convenience wrapper matching the fields the runtime has on hand. */
export function createCreationWorld(deps: CreationWorldDeps, rng?: () => number): CreationWorld {
  return new CreationWorld(deps, rng);
}
