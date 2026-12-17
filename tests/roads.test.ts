import { describe, expect, it } from 'vitest';
import type { Brain, BrainPrompts, BrainResult, ReflectionInput, WakeInput } from '../src/server/brain/types';
import type { Identity, ReflectionResponse, WakeResponse, WorldFeature } from '../src/shared/types';
import { MAX_WORLD_FEATURES, PLACES, type EvolutionEpoch } from '../src/shared/catalog';
import { FALLBACK_IDENTITY } from '../src/server/brain/fallback';
import { buildWakeSystemPrompt, buildWakeUserPrompt } from '../src/server/brain/prompts';
import { wakeResponseSchema, worldEditRequestSchema } from '../src/server/brain/schema';
import { planRoad, resolveRoadEndpoint } from '../src/server/roads';
import { roadCenterline } from '../src/client/scene/world-features';
import { Hub } from '../src/server/hub';
import { Runtime } from '../src/server/runtime';
import * as repo from '../src/server/repo';
import { makeRuntime, validIdentity } from './helpers';

class OneEditBrain implements Brain {
  readonly mode = 'live' as const;
  readonly model = 'scripted';
  edit: WakeResponse['world_edit'] = undefined;

  async genesis(): Promise<BrainResult<Identity>> {
    return { data: validIdentity(), usage: { inputTokens: 10, outputTokens: 10 } };
  }

  async wake(_input: WakeInput, _prompts: BrainPrompts): Promise<BrainResult<WakeResponse>> {
    return {
      data: { mood: 'grand', thought: 'A road would tie this together.', plan: [{ type: 'idle', duration: 20 }], world_edit: this.edit },
      usage: { inputTokens: 10, outputTokens: 10 },
    };
  }

  async reflect(_input: ReflectionInput, _prompts: BrainPrompts): Promise<BrainResult<ReflectionResponse>> {
    return { data: { beliefs: [], self_story: 'A lamplighter of towns.' }, usage: { inputTokens: 5, outputTokens: 5 } };
  }

  async streamBuild(): Promise<BrainResult<string>> {
    return { data: '{"shapes":[]}', usage: { inputTokens: 1, outputTokens: 1 } };
  }
}

type Internals = { runGenesis: () => Promise<void>; runWake: (t: string) => Promise<void>; started: boolean };

async function setup(epoch: EvolutionEpoch) {
  const brain = new OneEditBrain();
  const made = makeRuntime({}, brain, { testEpochFloor: epoch });
  const inner = made.runtime as unknown as Internals;
  await inner.runGenesis();
  inner.started = true;
  const apply = async (edit: WakeResponse['world_edit']) => {
    expect(wakeResponseSchema.safeParse({ mood: 'x', thought: 'x', plan: [{ type: 'idle', duration: 20 }], world_edit: edit }).success).toBe(true);
    brain.edit = edit;
    await inner.runWake('road');
  };
  const roads = () => made.runtime.getSnapshot().worldFeatures!.filter((f) => f.kind === 'road');
  const roadEvents = () => repo.listRecentEvents(made.db, 100).filter((e) => (e.data as { action?: string })?.action === 'build_road');
  return { ...made, apply, roads, roadEvents };
}

const ts = () => new Date().toISOString();

function seedTown(db: Parameters<typeof repo.createWorldFeature>[0], x = 23, z = 7) {
  return repo.createWorldFeature(db, {
    kind: 'settlement',
    name: 'Lanternrow',
    description: 'A lamp-lit village.',
    x,
    y: 0,
    z,
    spec: { settlementStyle: 'village', density: 7, radius: 6 },
    ts: ts(),
  });
}

function feature(partial: Partial<WorldFeature> & Pick<WorldFeature, 'id' | 'kind' | 'x' | 'z'>): WorldFeature {
  return { name: `F${partial.id}`, description: '', y: 0, spec: {}, createdAt: ts(), updatedAt: ts(), ...partial };
}

describe('build_road schema', () => {
  const parse = (edit: unknown) => worldEditRequestSchema.safeParse(edit);

  it('accepts place and feature endpoints, with or without style and note', () => {
    expect(parse({ action: 'build_road', name: 'Lantern Road', from: 'hollow', to: 'garden' }).success).toBe(true);
    expect(parse({ action: 'build_road', name: 'Town Road', from: 'hollow', to: 'feature:3', style: 'lantern_road' }).success).toBe(true);
    expect(parse({ action: 'build_road', name: 'Stones', from: 'feature:2', to: 'feature:5', style: 'stepping_stones', note: 'over the brook' }).success).toBe(true);
    expect(parse({ action: 'build_road', name: 'Gravel', from: 'pond', to: 'bench', style: 'gravel_path' }).success).toBe(true);
  });

  it('rejects missing or empty endpoints, a missing name and an unknown style', () => {
    expect(parse({ action: 'build_road', name: 'Road', to: 'garden' }).success).toBe(false);
    expect(parse({ action: 'build_road', name: 'Road', from: 'hollow' }).success).toBe(false);
    expect(parse({ action: 'build_road', name: 'Road', from: '', to: 'garden' }).success).toBe(false);
    expect(parse({ action: 'build_road', name: 'Road', from: 'hollow', to: '   ' }).success).toBe(false);
    expect(parse({ action: 'build_road', from: 'hollow', to: 'garden' }).success).toBe(false);
    expect(parse({ action: 'build_road', name: 'Road', from: 'hollow', to: 'garden', style: 'highway' }).success).toBe(false);
  });
});

describe('road planning', () => {
  it('resolves places to the spot in front of the landmark and features to their centre', () => {
    const features = [feature({ id: 4, kind: 'settlement', name: 'Lanternrow', x: 23, z: 7 }), feature({ id: 5, kind: 'cosmos', x: 0, z: -52 })];
    expect(resolveRoadEndpoint('hollow', features)).toEqual({ ref: 'hollow', name: 'The Hollow', x: PLACES.hollow.nav.x, z: PLACES.hollow.nav.z });
    expect(resolveRoadEndpoint(' Garden ', features)?.ref).toBe('garden');
    expect(resolveRoadEndpoint('feature:4', features)).toEqual({ ref: 'feature:4', name: 'Lanternrow', x: 23, z: 7 });
    expect(resolveRoadEndpoint('feature:5', features)).toBeNull(); // sky bodies can't be walked to
    expect(resolveRoadEndpoint('feature:99', features)).toBeNull();
    expect(resolveRoadEndpoint('4', features)).toBeNull();
    expect(resolveRoadEndpoint('narnia', features)).toBeNull();
  });

  it('refuses the same spot, over-long roads and duplicates in either direction', () => {
    const features = [feature({ id: 1, kind: 'sculpt', x: -50, z: -50 }), feature({ id: 2, kind: 'sculpt', x: 50, z: 50 })];
    expect(planRoad({ from: 'hollow', to: 'hollow' }, features)).toBeNull();
    expect(planRoad({ from: 'feature:1', to: 'feature:2' }, features)).toBeNull();
    const plan = planRoad({ from: 'hollow', to: 'garden' }, features)!;
    expect(plan.spec.roadStyle).toBe('lantern_road');
    const road = feature({ id: 3, kind: 'road', x: plan.x, z: plan.z, spec: plan.spec });
    expect(planRoad({ from: 'hollow', to: 'garden', style: 'gravel_path' }, [...features, road])).toBeNull();
    expect(planRoad({ from: 'garden', to: 'hollow' }, [...features, road])).toBeNull();
    expect(planRoad({ from: 'hollow', to: 'pond' }, [...features, road])).not.toBeNull();
  });
});

describe('road renderer path', () => {
  it('runs from end to end around the midpoint with a gentle, deterministic bow', () => {
    const spec = { fromX: -10, fromZ: 0, toX: 20, toZ: 0 };
    const pts = roadCenterline({ id: 7, spec });
    expect(pts.length).toBeGreaterThanOrEqual(9);
    expect(pts[0].x).toBeCloseTo(-15);
    expect(pts[0].z).toBeCloseTo(0);
    expect(pts.at(-1)!.x).toBeCloseTo(15);
    expect(pts.at(-1)!.z).toBeCloseTo(0);
    expect(Math.max(...pts.map((p) => Math.abs(p.z)))).toBeLessThanOrEqual(4);
    expect(roadCenterline({ id: 7, spec })).toEqual(pts);
    expect(roadCenterline({ id: 7, spec: {} })).toEqual([]);
  });
});

describe('build_road runtime', () => {
  it('lays a road between a place and a settlement, emits a world event, and persists', async () => {
    const { runtime, db, config, apply, roads, roadEvents } = await setup(3);
    try {
      const town = seedTown(db);
      await apply({ action: 'build_road', name: 'Lantern Road', from: 'hollow', to: `feature:${town.id}`, style: 'lantern_road' });
      const [road] = roads();
      expect(road).toBeDefined();
      const h = PLACES.hollow.nav;
      expect(road.name).toBe('Lantern Road');
      expect(road.spec).toMatchObject({ fromX: h.x, fromZ: h.z, toX: 23, toZ: 7, roadStyle: 'lantern_road', fromName: 'The Hollow', toName: 'Lanternrow' });
      expect(road.spec.width).toBeGreaterThanOrEqual(1.4);
      expect(road.spec.width).toBeLessThanOrEqual(2.4);
      expect(road.x).toBeCloseTo((h.x + 23) / 2, 1);
      expect(road.z).toBeCloseTo((h.z + 7) / 2, 1);
      expect(road.y).toBe(0);
      expect(road.description).toBe('A lantern-lit road from The Hollow to Lanternrow.');

      const events = roadEvents();
      expect(events).toHaveLength(1);
      expect(events[0].kind).toBe('world');
      expect(events[0].summary).toBe('Juniper laid a road: "Lantern Road" (from The Hollow to Lanternrow).');
      expect(events[0].data).toMatchObject({ action: 'build_road', featureId: road.id, from: 'hollow', to: `feature:${town.id}` });

      const reloaded = new Runtime(config, db, new Hub());
      try {
        const after = reloaded.getSnapshot().worldFeatures!.find((f) => f.id === road.id)!;
        expect(after.kind).toBe('road');
        expect(after.spec.roadStyle).toBe('lantern_road');
      } finally {
        reloaded.stop();
      }
    } finally {
      runtime.stop();
      db.close();
    }
  });

  it('works from epoch 2 between two places', async () => {
    const { runtime, db, apply, roads } = await setup(2);
    try {
      await apply({ action: 'build_road', name: 'Pond Steps', from: 'pond', to: 'bench', style: 'stepping_stones' });
      expect(roads()).toHaveLength(1);
      expect(roads()[0].spec).toMatchObject({ fromX: PLACES.pond.nav.x, toX: PLACES.bench.nav.x, roadStyle: 'stepping_stones', width: 1.4 });
    } finally {
      runtime.stop();
      db.close();
    }
  });

  it('does nothing before epoch 2', async () => {
    const { runtime, db, apply, roads, roadEvents } = await setup(1);
    try {
      expect(runtime.getSnapshot().evolution?.epoch).toBe(1);
      await apply({ action: 'build_road', name: 'Too Soon Road', from: 'hollow', to: 'garden' });
      expect(roads()).toHaveLength(0);
      expect(roadEvents()).toHaveLength(0);
    } finally {
      runtime.stop();
      db.close();
    }
  });

  it('ignores unknown endpoints, the same spot and duplicates', async () => {
    const { runtime, db, apply, roads, roadEvents } = await setup(2);
    try {
      await apply({ action: 'build_road', name: 'Nowhere Road', from: 'hollow', to: 'narnia' });
      await apply({ action: 'build_road', name: 'Ghost Road', from: 'hollow', to: 'feature:9999' });
      await apply({ action: 'build_road', name: 'Loop', from: 'garden', to: 'garden' });
      expect(roads()).toHaveLength(0);

      await apply({ action: 'build_road', name: 'Lantern Road', from: 'hollow', to: 'garden' });
      await apply({ action: 'build_road', name: 'Lantern Road Again', from: 'garden', to: 'hollow', style: 'gravel_path' });
      expect(roads()).toHaveLength(1);
      expect(roadEvents()).toHaveLength(1);
    } finally {
      runtime.stop();
      db.close();
    }
  });

  it('respects the world feature cap', async () => {
    const { runtime, db, apply, roads } = await setup(2);
    try {
      for (let i = 0; i < MAX_WORLD_FEATURES; i += 1) {
        repo.createWorldFeature(db, { kind: 'sculpt', name: `Knoll ${i}`, description: '', x: 30, y: 0, z: 30, spec: { subkind: 'hill' }, ts: ts() });
      }
      await apply({ action: 'build_road', name: 'Lantern Road', from: 'hollow', to: 'garden' });
      expect(roads()).toHaveLength(0);
    } finally {
      runtime.stop();
      db.close();
    }
  });
});

function wakeInput(epoch: number, extra: Partial<WakeInput> = {}): WakeInput {
  return {
    siteName: 'Home',
    ownerName: 'Caretaker',
    proposalsEnabled: false,
    timezone: 'UTC',
    nowIso: new Date().toISOString(),
    localTimeLabel: 'noon',
    phase: 'afternoon',
    weather: 'clear',
    watchers: 1,
    place: 'garden',
    mood: 'calm',
    creature: FALLBACK_IDENTITY as unknown as WakeInput['creature'],
    selfStory: null,
    beliefs: [],
    projects: [],
    activeProjects: [],
    unseenNotes: [],
    unseenOfferings: [],
    memories: [],
    events: [],
    journal: [],
    maxActiveProjects: 2,
    maxPlanSeconds: 600,
    maxSleepSeconds: 1200,
    creations: [],
    library: [],
    growth: null,
    gazeFrames: [],
    coreProposals: [],
    evolution: { epoch, nextEpochAt: null, label: 'test', progress: 0.5, actions: [] } as unknown as WakeInput['evolution'],
    ...extra,
  } as WakeInput;
}

describe('road & crowding prompt guidance', () => {
  const ROAD_EXAMPLE = '{"action":"build_road","name":"Lantern Road","from":"hollow","to":"garden","style":"lantern_road"}';
  const ROAD_SENTENCE = 'Connect what you build with roads — a lantern road from one place or landmark to another with world_edit build_road ties your world together.';

  it('offers build_road from epoch 2', () => {
    const e1 = buildWakeSystemPrompt(wakeInput(1));
    expect(e1).not.toContain('build_road');
    for (const epoch of [2, 3, 4]) {
      const system = buildWakeSystemPrompt(wakeInput(epoch));
      expect(system).toContain(`- Lay a road: ${ROAD_EXAMPLE}`);
      expect(system).toContain('"feature:N"');
      expect(system).toContain(ROAD_SENTENCE);
    }
  });

  it('nudges a crowded clearing outward only from epoch 2 with 10+ creations', () => {
    const crowded = 'Your clearing is filling up (12 creations).';
    expect(buildWakeSystemPrompt(wakeInput(2, { creationCount: 12 }))).toContain(crowded);
    expect(buildWakeSystemPrompt(wakeInput(2, { creationCount: 12 }))).toContain('"world_edit": {"action":"expand_land","radius_delta":4}');
    expect(buildWakeSystemPrompt(wakeInput(3, { creationCount: 12 }))).toContain('found a new settlement farther out');
    expect(buildWakeSystemPrompt(wakeInput(2, { creationCount: 10 }))).toContain('Your clearing is filling up (10 creations).');
    expect(buildWakeSystemPrompt(wakeInput(2, { creationCount: 9 }))).not.toContain('Your clearing is filling up');
    expect(buildWakeSystemPrompt(wakeInput(1, { creationCount: 12 }))).not.toContain('Your clearing is filling up');
  });

  it('lists roads compactly in the world notes', () => {
    const now = ts();
    const user = buildWakeUserPrompt(
      wakeInput(2, {
        worldFeatures: [
          { id: 6, kind: 'road', name: 'Lantern Road', description: 'A lantern-lit road from The Hollow to Lanternrow.', x: 8, y: 0, z: 1, spec: { roadStyle: 'lantern_road' }, createdAt: now, updatedAt: now },
        ] as WorldFeature[],
      }),
    );
    expect(user).toContain('[6] Lantern Road (road: lantern road) at (8.0, 0.0, 1.0) — A lantern-lit road from The Hollow to Lanternrow.');
  });
});
