import { PLACES, PROJECT_KINDS, type PlaceId } from '../shared/catalog';
import { findPath, NAV_NODES, pathLength, pointAlongPath } from '../shared/nav';
import type { Creation, Project, PublicAct, RawAct, ResolvedAct, Vec2 } from '../shared/types';
import { MAX_LANDSCAPE_CATCHUP_MS } from '../shared/world-clock';
import { activityEventKey } from '../shared/activity-result';

const WALK_SPEED_UNITS_PER_SECOND = 1.3;

const DEFAULT_DURATION: Record<string, number> = {
  idle: 25,
  think: 25,
  sleep: 600,
  eat: 25,
  play: 45,
  fish: 60,
  forage: 45,
  dance: 35,
  tend: 50,
  paint: 60,
  write: 45,
  build: 60,
  use_creation: 18,
};

export function clamp(value: number, lo: number, hi: number): number {
  if (!Number.isFinite(value)) return lo;
  return Math.min(hi, Math.max(lo, value));
}

function actLabel(act: ResolvedAct): string {
  const placeName = (act.place ? PLACES[act.place]?.name : undefined) ?? 'the clearing';
  switch (act.type) {
    case 'walk':
      return `wandering to ${placeName}`;
    case 'idle':
      if (act.place === 'pond') return 'watching the water';
      if (act.place === 'old_tree') return 'sitting under the old tree';
      if (act.place === 'garden') return 'pottering in the garden';
      if (act.place === 'workshop') return 'puttering about the workshop';
      if (act.place === 'notice_post') return 'reading the notes';
      if (act.place === 'offering_stone') return 'studying the offerings';
      if (act.place === 'hollow') return 'resting by home';
      if (act.place === 'bench') return 'sitting by the tea bench';
      return 'looking around';
    case 'think':
      return 'lost in thought';
    case 'sleep':
      return 'sleeping';
    case 'eat':
      return 'having a snack';
    case 'play':
      return 'playing';
    case 'fish':
      return 'fishing by the pond';
    case 'forage':
      return `looking for small finds at ${placeName}`;
    case 'dance':
      return 'dancing a little dance';
    case 'tend':
      return 'tending the garden';
    case 'paint':
      return 'painting at the easel';
    case 'write':
      return 'writing in its journal';
    case 'build':
      return 'building';
    case 'use_creation':
      return `playing with ${act.creationTitle ?? 'a creation'}`;
  }
}

function targetPlaceFor(raw: RawAct, currentPlace: PlaceId, projects: Project[]): PlaceId | null {
  switch (raw.type) {
    case 'go_to':
      return raw.place;
    case 'paint':
      return 'workshop';
    case 'tend':
      return 'garden';
    case 'fish':
      return 'pond';
    case 'forage':
      return raw.at ?? 'garden';
    case 'dance':
      return raw.at ?? null;
    case 'build': {
      const project = projects.find((p) => p.id === raw.project_id);
      return project ? (PROJECT_KINDS[project.kind]?.place ?? null) : null;
    }
    case 'write':
      return raw.at ?? null;
    case 'idle':
    case 'think':
    case 'sleep':
    case 'eat':
    case 'play':
      return raw.at ?? null;
    case 'use_creation':
      return null;
    default:
      return currentPlace;
  }
}

export interface ResolveOptions {
  now: Date;
  currentPlace: PlaceId;
  maxPlanSeconds: number;
  maxSleepSeconds: number;
  projects: Project[];
  /** Current land radius (m); wander_to destinations clamp inside it. Defaults to 14. */
  landRadius?: number;
  /** Playable creations the creature can walk up to with a use_creation act. */
  creations?: Creation[];
}

export interface ResolvedPlan {
  acts: ResolvedAct[];
  startMs: number;
  endMs: number;
}

/**
 * Turns a model-authored list of raw acts into absolute timings, inserting walks and clamping
 * durations. Invalid builds (unknown/abandoned project) are dropped by the caller before this.
 */
export function resolvePlan(rawActs: RawAct[], opts: ResolveOptions): ResolvedPlan {
  const startMs = opts.now.getTime();
  let cursor = startMs;
  let awakeMs = 0;
  const maxAwakeMs = opts.maxPlanSeconds * 1000;
  // A stale/unknown place (old DB row, renamed place) must not crash every lookup below.
  let place: PlaceId = NAV_NODES[opts.currentPlace] && PLACES[opts.currentPlace] ? opts.currentPlace : 'hollow';
  const acts: ResolvedAct[] = [];

  const push = (act: Omit<ResolvedAct, 'label'>): void => {
    const full: ResolvedAct = { ...act, label: actLabel({ ...act, label: '' } as ResolvedAct) };
    acts.push(full);
  };

  for (const raw of rawActs) {
    if (acts.length >= 24) break;
    if (raw.type === 'wander_to') {
      const maxR = Math.max(4, (opts.landRadius ?? 14) * 0.92);
      const mag = Math.hypot(raw.x, raw.z);
      const scale = mag > maxR && mag > 0 ? maxR / mag : 1;
      const dest = { x: raw.x * scale, z: raw.z * scale };
      const from = NAV_NODES[place];
      const path = [{ x: from.x, z: from.z }, dest];
      const remainingW = maxAwakeMs - awakeMs;
      if (remainingW <= 0) break;
      const walkWanted = Math.max(1000, Math.round((pathLength(path) / WALK_SPEED_UNITS_PER_SECOND) * 1000));
      const walkMsW = Math.min(walkWanted, remainingW);
      let nearest: PlaceId = place;
      let best = Infinity;
      for (const id of Object.keys(NAV_NODES) as PlaceId[]) {
        const n = NAV_NODES[id];
        const d = Math.hypot(n.x - dest.x, n.z - dest.z);
        if (d < best) { best = d; nearest = id; }
      }
      push({ type: 'walk', startMs: cursor, endMs: cursor + walkMsW, place: nearest, path, thought: null });
      cursor += walkMsW;
      awakeMs += walkMsW;
      place = nearest;
      continue;
    }
    if (raw.type === 'use_creation') {
      const creation = opts.creations?.find((c) => c.id === raw.creation_id);
      if (!creation) continue;
      const maxR = Math.max(4, (opts.landRadius ?? 14) * 0.92);
      const anchor = creation.anchor;
      const baseX = anchor.freeCoords ? 0 : PLACES[anchor.place]?.feature.x ?? 0;
      const baseZ = anchor.freeCoords ? 0 : PLACES[anchor.place]?.feature.z ?? 0;
      const cx = baseX + anchor.offsetX;
      const cz = baseZ + anchor.offsetZ;
      const fromCenter = Math.hypot(cx, cz);
      const stand = 1.35;
      let sx = cx;
      let sz = cz;
      if (fromCenter > 0.25) {
        sx = cx - (cx / fromCenter) * stand;
        sz = cz - (cz / fromCenter) * stand;
      } else {
        sz = cz + stand;
      }
      const standMag = Math.hypot(sx, sz);
      if (standMag > maxR && standMag > 0) {
        sx = (sx / standMag) * maxR;
        sz = (sz / standMag) * maxR;
      }
      const dest = { x: Number(sx.toFixed(2)), z: Number(sz.toFixed(2)) };
      const currentPos = acts.length > 0 ? pointAlongPath(NAV_NODES[place] ? [{ x: NAV_NODES[place].x, z: NAV_NODES[place].z }, dest] : [dest], 0) : { x: 0, z: 0 };
      const start = NAV_NODES[place] ? { x: NAV_NODES[place].x, z: NAV_NODES[place].z } : currentPos;
      const path = [start, dest];
      const remainingU = maxAwakeMs - awakeMs;
      if (remainingU <= 0) break;
      const walkWanted = Math.max(1000, Math.round((pathLength(path) / WALK_SPEED_UNITS_PER_SECOND) * 1000));
      const walkMsU = Math.min(walkWanted, remainingU);
      let nearestU: PlaceId = place;
      let bestU = Infinity;
      for (const id of Object.keys(NAV_NODES) as PlaceId[]) {
        const n = NAV_NODES[id];
        const d = Math.hypot(n.x - dest.x, n.z - dest.z);
        if (d < bestU) {
          bestU = d;
          nearestU = id;
        }
      }
      push({ type: 'walk', startMs: cursor, endMs: cursor + walkMsU, place: nearestU, path, thought: null });
      cursor += walkMsU;
      awakeMs += walkMsU;
      place = nearestU;
      const remainingU2 = maxAwakeMs - awakeMs;
      if (remainingU2 <= 0) break;
      let durationMsU = Math.round(clamp(raw.duration ?? DEFAULT_DURATION.use_creation, 10, 120) * 1000);
      if (durationMsU > remainingU2) durationMsU = remainingU2;
      if (durationMsU < 5000 && acts.length > 0) break;
      push({
        type: 'use_creation',
        startMs: cursor,
        endMs: cursor + durationMsU,
        place: nearestU,
        path: [dest],
        thought: raw.thought ?? null,
        creationId: creation.id,
        creationTitle: creation.title,
        creationVerb: raw.verb,
        creationUses: clamp(Math.round(raw.uses ?? 1), 1, 3),
      });
      cursor += durationMsU;
      awakeMs += durationMsU;
      continue;
    }
    const isGoTo = raw.type === 'go_to';
    const wanted = targetPlaceFor(raw, place, opts.projects);
    const target = wanted && PLACES[wanted] && NAV_NODES[wanted] ? wanted : null;
    if (raw.type === 'go_to' && !target) continue;
    if (raw.type === 'build' && !target) continue;

    let walkMs = 0;
    if (target && target !== place) {
      const path = findPath(place, target);
      walkMs = Math.max(1000, Math.round((pathLength(path) / WALK_SPEED_UNITS_PER_SECOND) * 1000));
      const remaining = maxAwakeMs - awakeMs;
      if (remaining <= 0) break;
      if (walkMs > remaining) {
        if (acts.length === 0) {
          walkMs = remaining;
        } else {
          break;
        }
      }
      push({
        type: 'walk',
        startMs: cursor,
        endMs: cursor + walkMs,
        place: target,
        path,
        thought: null,
      });
      cursor += walkMs;
      awakeMs += walkMs;
      place = target;
    }

    if (isGoTo) continue;

    let durationSec: number;
    if (raw.type === 'sleep') {
      durationSec = clamp(raw.duration ?? DEFAULT_DURATION.sleep, 60, opts.maxSleepSeconds);
    } else {
      durationSec = clamp(raw.duration ?? DEFAULT_DURATION[raw.type] ?? 60, 10, 900);
    }

    if (raw.type === 'sleep') {
      const durationMs = durationSec * 1000;
      push({
        type: 'sleep',
        startMs: cursor,
        endMs: cursor + durationMs,
        place: place,
        thought: null,
      });
      cursor += durationMs;
      // Sleep is always the last act: the creature does not wake mid-plan.
      break;
    }

    let durationMs = Math.round(durationSec * 1000);
    const remaining = maxAwakeMs - awakeMs;
    if (remaining <= 0) break;
    if (durationMs > remaining) durationMs = remaining;
    if (durationMs < 10_000 && acts.length > 0) break;

    const thought =
      raw.type === 'think'
        ? (raw.text ?? raw.thought ?? null)
        : 'thought' in raw
          ? (raw.thought ?? null)
          : null;

    push({
      type: raw.type as ResolvedAct['type'],
      startMs: cursor,
      endMs: cursor + durationMs,
      place: place,
      thought,
    });
    cursor += durationMs;
    awakeMs += durationMs;
  }

  if (acts.length === 0) {
    const durationMs = 60_000;
    push({ type: 'idle', startMs: cursor, endMs: cursor + durationMs, place, thought: null });
    cursor += durationMs;
  }

  return { acts, startMs, endMs: cursor };
}

export function toPublicAct(act: ResolvedAct, planId?: number, index?: number): PublicAct {
  const activityKey = planId === undefined || index === undefined ? undefined : activityEventKey(act.type, planId, index);
  return {
    type: act.type,
    label: act.label ?? actLabel(act),
    place: act.place,
    startedAt: new Date(act.startMs).toISOString(),
    endsAt: new Date(act.endMs).toISOString(),
    ...(activityKey === undefined ? {} : { activityKey }),
  };
}

export interface SimHooks {
  onActChange: (act: PublicAct | null, planId: number) => void;
  onThought: (input: { body: string; planId: number }) => void;
  onPosition: (position: Vec2) => void;
  onPlanFinished: (planId: number) => void;
  /** `nowMs` is the simulation instant doing the catch-up, which may be well after `act.endMs`. */
  onActComplete?: (act: ResolvedAct, planId: number, index: number, nowMs: number) => void;
  /** Fired when an act actually starts (not for stale acts resumed after a restart). */
  onActStart?: (act: ResolvedAct, planId: number, index: number, nowMs: number) => void;
}

export class Simulation {
  private acts: ResolvedAct[] = [];
  private planId: number | null = null;
  private index = -1;
  private finished = true;
  private position: Vec2 = { ...NAV_NODES.center };
  private place: PlaceId | null = null;
  private lastBroadcast: Vec2 | null = null;

  constructor(private readonly hooks: SimHooks) {}

  isActive(): boolean {
    return !this.finished && this.planId !== null;
  }

  getPlanId(): number | null {
    return this.planId;
  }

  getPlace(): PlaceId | null {
    return this.place;
  }

  getPosition(): Vec2 {
    return { ...this.position };
  }

  getCurrentAct(): PublicAct | null {
    if (this.planId === null || this.index < 0 || this.index >= this.acts.length) return null;
    return toPublicAct(this.acts[this.index], this.planId, this.index);
  }

  getEndsAt(): Date | null {
    if (this.acts.length === 0) return null;
    return new Date(this.acts[this.acts.length - 1].endMs);
  }

  setRestingPlace(fallback: PlaceId): void {
    if (this.place === null) {
      this.place = fallback;
      this.position = { ...NAV_NODES[fallback] };
      this.emitPosition(true);
    }
  }

  setCenterPosition(): void {
    this.place = null;
    this.position = { ...NAV_NODES.center };
    this.emitPosition(true);
  }

  moveToPlace(place: PlaceId): void {
    this.place = place;
    this.position = { ...NAV_NODES[place] };
    this.emitPosition(true);
  }

  activatePlan(planId: number, acts: ResolvedAct[], now = new Date()): void {
    if (acts.length === 0) return;
    this.planId = planId;
    this.acts = acts;
    this.finished = false;
    const nowMs = now.getTime();
    acts.forEach((act, index) => {
      if (act.endMs <= nowMs && act.endMs >= nowMs - MAX_LANDSCAPE_CATCHUP_MS) this.hooks.onActComplete?.(act, planId, index, nowMs);
    });
    let idx = acts.findIndex((a) => nowMs < a.endMs);
    if (idx === -1) idx = acts.length - 1;
    if (nowMs < acts[idx].startMs) idx = 0;
    this.index = idx;
    this.place = acts[idx].place ?? this.place;
    this.updatePosition(nowMs);
    const startedAct = acts[idx];
    if (startedAct && startedAct.startMs >= nowMs - 1500 && nowMs < startedAct.endMs) {
      this.hooks.onActStart?.(startedAct, planId, idx, nowMs);
    }
    this.hooks.onActChange(this.getCurrentAct(), planId);
    this.emitPosition(true);
    if (nowMs >= acts[acts.length - 1].endMs) {
      this.finish();
    }
  }

  private currentActAt(nowMs: number): ResolvedAct | null {
    if (this.index < 0 || this.index >= this.acts.length) return null;
    return this.acts[this.index] ?? null;
  }

  private updatePosition(nowMs: number): void {
    const act = this.currentActAt(nowMs);
    if (!act) return;
    if (act.type === 'walk' && act.path && act.path.length > 0) {
      const span = Math.max(1, act.endMs - act.startMs);
      const t = clamp((nowMs - act.startMs) / span, 0, 1);
      this.position = pointAlongPath(act.path, t);
    } else if (act.path && act.path.length > 0) {
      this.position = { ...act.path[act.path.length - 1] };
    } else if (act.place) {
      this.position = { ...NAV_NODES[act.place] };
    }
  }

  private emitPosition(force = false): void {
    const last = this.lastBroadcast;
    if (!force && last && Math.abs(last.x - this.position.x) < 0.005 && Math.abs(last.z - this.position.z) < 0.005) {
      return;
    }
    this.lastBroadcast = { ...this.position };
    this.hooks.onPosition({ ...this.position });
  }

  tick(now = new Date()): void {
    if (this.planId === null || this.finished) return;
    const nowMs = now.getTime();
    const planId = this.planId;

    let transitions = 0;
    while (this.index < this.acts.length && nowMs >= this.acts[this.index].endMs) {
      if (this.acts[this.index].endMs >= nowMs - MAX_LANDSCAPE_CATCHUP_MS) {
        this.hooks.onActComplete?.(this.acts[this.index], planId, this.index, nowMs);
      }
      this.index += 1;
      transitions += 1;
    }

    if (this.index >= this.acts.length) {
      this.finish();
      return;
    }

    if (transitions > 0) {
      const act = this.acts[this.index];
      this.place = act.place ?? this.place;
      this.hooks.onActStart?.(act, planId, this.index, nowMs);
      this.hooks.onActChange(this.getCurrentAct(), planId);
      if (act.thought && act.thought.trim()) {
        this.hooks.onThought({ body: act.thought.trim(), planId });
      }
    }

    this.updatePosition(nowMs);
    this.emitPosition(false);
  }

  private finish(): void {
    if (this.finished) return;
    this.finished = true;
    const planId = this.planId;
    if (planId !== null) {
      this.hooks.onActChange(null, planId);
      this.hooks.onPlanFinished(planId);
    }
  }
}
