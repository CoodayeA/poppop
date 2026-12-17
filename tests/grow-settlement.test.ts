import { describe, expect, it } from 'vitest';
import type { Brain, BrainPrompts, BrainResult, ReflectionInput, WakeInput } from '../src/server/brain/types';
import type { Identity, ReflectionResponse, WakeResponse, WorldFeature } from '../src/shared/types';
import type { EvolutionEpoch } from '../src/shared/catalog';
import { FALLBACK_IDENTITY } from '../src/server/brain/fallback';
import { buildWakeSystemPrompt, buildWakeUserPrompt } from '../src/server/brain/prompts';
import { wakeResponseSchema, worldEditRequestSchema } from '../src/server/brain/schema';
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
      data: { mood: 'grand', thought: 'The town wants more lamps.', plan: [{ type: 'idle', duration: 20 }], world_edit: this.edit },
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
    await inner.runWake('grow');
  };
  const feature = (id: number) => made.runtime.getSnapshot().worldFeatures!.find((f) => f.id === id)!;
  const growEvents = () => repo.listRecentEvents(made.db, 100).filter((e) => (e.data as { action?: string })?.action === 'grow_settlement');
  return { ...made, apply, feature, growEvents };
}

function seedSettlement(db: Parameters<typeof repo.createWorldFeature>[0], spec: WorldFeature['spec']) {
  return repo.createWorldFeature(db, {
    kind: 'settlement',
    name: 'Lanternrow',
    description: 'A lamp-lit village.',
    x: 23,
    y: 0,
    z: 7,
    spec,
    ts: new Date().toISOString(),
  });
}

describe('grow_settlement schema', () => {
  const parse = (edit: unknown) => worldEditRequestSchema.safeParse(edit);

  it('accepts grow_settlement with or without buildings and note', () => {
    expect(parse({ action: 'grow_settlement', feature_id: 2 }).success).toBe(true);
    expect(parse({ action: 'grow_settlement', feature_id: '2', buildings: '4' }).success).toBe(true);
    expect(parse({ action: 'grow_settlement', feature_id: 2, buildings: 8, note: 'new houses along the lantern road' }).success).toBe(true);
  });

  it('rejects out-of-range buildings and a missing feature_id', () => {
    expect(parse({ action: 'grow_settlement', feature_id: 2, buildings: 9 }).success).toBe(false);
    expect(parse({ action: 'grow_settlement', feature_id: 2, buildings: 0 }).success).toBe(false);
    expect(parse({ action: 'grow_settlement', buildings: 3 }).success).toBe(false);
  });
});

describe('grow_settlement runtime', () => {
  it('grows a founded settlement, emits a world event, keeps the description, and persists across reload', async () => {
    const { runtime, db, config, apply, feature, growEvents } = await setup(3);
    try {
      await apply({ action: 'build_settlement', name: 'Lanternrow', style: 'village', description: 'Lamps on every post.', x: 23, z: 7, radius: 6, density: 7 });
      const town = runtime.getSnapshot().worldFeatures!.find((f) => f.kind === 'settlement')!;
      expect(town.spec.density).toBe(7);

      await apply({ action: 'grow_settlement', feature_id: town.id, buildings: 4, note: 'New houses along the lantern road.' });
      expect(feature(town.id).spec.density).toBe(11);
      expect(feature(town.id).spec.radius).toBe(6.5);
      expect(feature(town.id).description).toBe('Lamps on every post.');

      // Default of 3 buildings.
      await apply({ action: 'grow_settlement', feature_id: town.id });
      expect(feature(town.id).spec.density).toBe(14);
      expect(feature(town.id).spec.radius).toBe(7);

      const events = growEvents();
      expect(events).toHaveLength(2);
      expect(events[0].kind).toBe('world');
      expect(events[0].summary).toBe('Juniper grew Lanternrow (now 11 buildings across a 6.5m radius). New houses along the lantern road.');
      expect(events[0].data).toMatchObject({ action: 'grow_settlement', featureId: town.id, density: 11, radius: 6.5 });

      const reloaded = new Runtime(config, db, new Hub());
      try {
        const after = reloaded.getSnapshot().worldFeatures!.find((f) => f.id === town.id)!;
        expect(after.spec.density).toBe(14);
        expect(after.spec.radius).toBe(7);
        expect(after.spec.settlementStyle).toBe('village');
      } finally {
        reloaded.stop();
      }
    } finally {
      runtime.stop();
      db.close();
    }
  });

  it('respects the 24-building and 16m radius ceilings and goes quiet at the caps', async () => {
    const { runtime, db, apply, feature, growEvents } = await setup(3);
    try {
      const town = seedSettlement(db, { settlementStyle: 'sky_city', density: 22, radius: 15.8 });
      await apply({ action: 'grow_settlement', feature_id: town.id, buildings: 8 });
      expect(feature(town.id).spec.density).toBe(24);
      expect(feature(town.id).spec.radius).toBe(16);
      expect(growEvents()).toHaveLength(1);

      await apply({ action: 'grow_settlement', feature_id: town.id, buildings: 8 });
      expect(feature(town.id).spec.density).toBe(24);
      expect(feature(town.id).spec.radius).toBe(16);
      expect(growEvents()).toHaveLength(1);
    } finally {
      runtime.stop();
      db.close();
    }
  });

  it('treats a missing density as 7', async () => {
    const { runtime, db, apply, feature } = await setup(3);
    try {
      const town = seedSettlement(db, { settlementStyle: 'village', radius: 5 });
      await apply({ action: 'grow_settlement', feature_id: town.id, buildings: 2 });
      expect(feature(town.id).spec.density).toBe(9);
      expect(feature(town.id).spec.radius).toBe(5.5);
    } finally {
      runtime.stop();
      db.close();
    }
  });

  it('ignores non-settlement features and unknown ids', async () => {
    const { runtime, db, apply, feature, growEvents } = await setup(3);
    try {
      const island = repo.createWorldFeature(db, {
        kind: 'island',
        name: 'Lantern Islet',
        description: 'A floating garden.',
        x: 10,
        y: 2,
        z: 10,
        spec: { radius: 5, height: 3 },
        ts: new Date().toISOString(),
      });
      await apply({ action: 'grow_settlement', feature_id: island.id, buildings: 4 });
      expect(feature(island.id).spec).toEqual({ radius: 5, height: 3 });
      await apply({ action: 'grow_settlement', feature_id: 9999, buildings: 4 });
      expect(growEvents()).toHaveLength(0);
    } finally {
      runtime.stop();
      db.close();
    }
  });

  it('does nothing before epoch 3', async () => {
    const { runtime, db, apply, feature, growEvents } = await setup(2);
    try {
      expect(runtime.getSnapshot().evolution?.epoch).toBe(2);
      const town = seedSettlement(db, { settlementStyle: 'village', density: 7, radius: 6 });
      await apply({ action: 'grow_settlement', feature_id: town.id, buildings: 4 });
      expect(feature(town.id).spec.density).toBe(7);
      expect(feature(town.id).spec.radius).toBe(6);
      expect(growEvents()).toHaveLength(0);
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

describe('grow_settlement prompt guidance', () => {
  it('offers grow_settlement from epoch 3, not at epoch 2', () => {
    expect(buildWakeSystemPrompt(wakeInput(2))).not.toContain('grow_settlement');
    for (const epoch of [3, 4]) {
      const system = buildWakeSystemPrompt(wakeInput(epoch));
      expect(system).toContain('{"action":"grow_settlement","feature_id":2,"buildings":4');
      expect(system).toContain('Founding a settlement is only the first stone');
    }
  });

  it('shows settlement size in the world notes', () => {
    const ts = new Date().toISOString();
    const base = { y: 0, description: 'Lamps everywhere.', createdAt: ts, updatedAt: ts };
    const user = buildWakeUserPrompt(
      wakeInput(3, {
        worldFeatures: [
          { ...base, id: 2, kind: 'settlement', name: 'Lanternrow', x: 23, z: 7, spec: { settlementStyle: 'harbor_town', density: 7, radius: 6 } },
          { ...base, id: 3, kind: 'island', name: 'Lantern Islet', x: 10, z: 10, spec: { radius: 5 } },
        ] as WorldFeature[],
      }),
    );
    expect(user).toContain('[2] Lanternrow (settlement: harbor town, 7 buildings, radius 6) at');
    expect(user).toContain('[3] Lantern Islet (island) at');
  });
});
