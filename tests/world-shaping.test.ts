import { describe, expect, it } from 'vitest';
import { MAX_LAND_RADIUS } from '../src/shared/catalog';
import type { Brain, BrainPrompts, BrainResult, ReflectionInput, WakeInput } from '../src/server/brain/types';
import type { Identity, ReflectionResponse, WakeResponse } from '../src/shared/types';
import { validateObjectCreation } from '../src/server/atelier';
import { assembleWakeContext } from '../src/server/brain/context';
import { wakeResponseSchema } from '../src/server/brain/schema';
import { openMemoryDb } from '../src/server/db';
import * as repo from '../src/server/repo';
import { makeRuntime, validIdentity } from './helpers';

class ScriptedWorldBrain implements Brain {
  readonly mode = 'live' as const;
  readonly model = 'scripted';
  private wakeIdx = 0;

  constructor(private readonly wakes: WakeResponse[]) {}

  async genesis(): Promise<BrainResult<Identity>> {
    return { data: validIdentity(), usage: { inputTokens: 10, outputTokens: 10 } };
  }

  async wake(_input: WakeInput, _prompts: BrainPrompts): Promise<BrainResult<WakeResponse>> {
    const data = this.wakes[Math.min(this.wakeIdx, this.wakes.length - 1)];
    this.wakeIdx += 1;
    return { data, usage: { inputTokens: 10, outputTokens: 10 } };
  }

  async reflect(_input: ReflectionInput, _prompts: BrainPrompts): Promise<BrainResult<ReflectionResponse>> {
    return { data: { beliefs: [], self_story: 'Expanding into the stars.' }, usage: { inputTokens: 5, outputTokens: 5 } };
  }

  async streamBuild(): Promise<BrainResult<string>> {
    const spec = {
      shapes: [
        { type: 'box', position: [0, 1.5, 0], scale: [4.2, 3, 4], color: '#d8cfb8' },
        { type: 'wedge', position: [0, 3.8, 0], scale: [4.6, 1.6, 4.4], color: '#b4613e' },
        { type: 'box', position: [0, -2, 0], scale: [3.6, 2.2, 3.6], color: '#5c4b3b' },
      ],
      lights: [
        { color: '#ffd28a', intensity: 2.2, distance: 12, position: [0, 1.8, 2.4] },
      ],
    };
    return { data: JSON.stringify(spec), usage: { inputTokens: 15, outputTokens: 25 } };
  }
}

describe('Unbounded world-shaping, underground caverns, cosmos, and expanded Atelier', () => {
  it('migrates world_state, world_features, expeditions, and creation anchors cleanly', () => {
    const db = openMemoryDb();
    try {
      const ws = repo.getWorldState(db);
      expect(ws.landRadius).toBe(14);
      expect(ws.planetaryRing).toBe(false);
      expect(repo.listWorldFeatures(db)).toHaveLength(0);
      expect(repo.listExpeditions(db)).toHaveLength(0);
    } finally {
      db.close();
    }
  });

  it('validates and executes expand_land, add_island, dig, sculpt, shape_cosmos, expedition, and remove_feature', async () => {
    const wakes: WakeResponse[] = [
      {
        mood: 'ambitious',
        thought: 'Let us make room for a larger meadow.',
        plan: [{ type: 'idle', duration: 30 }],
        world_edit: { action: 'expand_land', radius_delta: 8, turf_color: '#6e9c54', reason: 'more room to roam' },
      },
      {
        mood: 'curious',
        thought: 'An island linked by a hanging bridge.',
        plan: [{ type: 'idle', duration: 30 }],
        world_edit: {
          action: 'add_island',
          name: 'Lantern Islet',
          description: 'A quiet floating garden above the east bank.',
          x: 24,
          y: 3.5,
          z: -12,
          radius: 5.5,
          height: 4,
          bridge_to_center: true,
        },
      },
      {
        mood: 'absorbed',
        thought: 'I want to see what shines beneath the roots.',
        plan: [{ type: 'idle', duration: 30 }],
        world_edit: {
          action: 'dig',
          name: 'Crystal Cellar',
          description: 'A warm glowing cavern carved beneath the grass.',
          x: -5,
          z: 6,
          depth: 7,
          radius: 4.5,
          glow_color: '#76e0d2',
          has_stairs: true,
          has_crystal: true,
        },
      },
      {
        mood: 'imaginative',
        thought: 'Now for a mountain arch and the open cosmos.',
        plan: [{ type: 'idle', duration: 30 }],
        world_edit: {
          action: 'sculpt',
          subkind: 'arch',
          name: 'North Gate Arch',
          x: 16,
          z: 14,
          radius: 4,
          height: 5,
        },
      },
      {
        mood: 'wondering',
        thought: 'Let the sky wear a ribbon of aurora and a ringed planet.',
        plan: [{ type: 'idle', duration: 30 }],
        world_edit: {
          action: 'shape_cosmos',
          aurora_color: '#7ef0c4',
          star_density: 2.4,
          planetary_ring: true,
          add_body: {
            name: 'Vespera',
            body_kind: 'ringed_planet',
            color: '#e6be8c',
            secondary_color: '#9ad8e6',
            size: 6,
            orbit_radius: 52,
            elevation: 28,
          },
        },
      },
      {
        mood: 'bold',
        thought: 'Time to sail out into the Amber Nebula.',
        plan: [{ type: 'idle', duration: 30 }],
        world_edit: {
          action: 'expedition',
          realm: 'cosmos',
          destination: 'The Amber Nebula',
          vessel: 'brass lantern skiff',
          discovery: 'Found singing dust motes orbiting an ancient pulsar.',
          relic_title: 'Tuning Prism',
          sky_body: { name: 'Amber Nebula', body_kind: 'nebula', color: '#e89d64', size: 7 },
        },
        atelier: {
          action: 'create',
          kind: 'object',
          title: 'Hilltop House',
          idea: 'A warm cottage with a pitched gable roof and an underground cellar.',
          world_x: 20,
          world_y: 0,
          world_z: -6,
        },
      },
    ];

    const brain = new ScriptedWorldBrain(wakes);
    const { runtime, db } = makeRuntime({}, brain, { testEpochFloor: 4 });

    try {
      await (runtime as unknown as { runGenesis: () => Promise<void> }).runGenesis();
      (runtime as unknown as { started: boolean }).started = true;
      for (const w of wakes) {
        expect(wakeResponseSchema.safeParse(w).success).toBe(true);
        await (runtime as unknown as { runWake: (t: string) => Promise<void> }).runWake('test');
      }

      // Wait briefly for AtelierRunner to process the Hilltop House creation
      for (let i = 0; i < 30; i += 1) {
        if (repo.listPublicCreations(db).length > 0) break;
        await new Promise((r) => setTimeout(r, 20));
      }

      const snap = runtime.getSnapshot();
      expect(snap.worldState?.landRadius).toBe(22);
      expect(snap.worldState?.turfColor).toBe('#6e9c54');
      expect(snap.worldState?.auroraColor).toBe('#7ef0c4');
      expect(snap.worldState?.starDensity).toBe(2.4);
      expect(snap.worldState?.planetaryRing).toBe(true);

      expect(snap.worldFeatures?.map((f) => f.kind)).toEqual(['island', 'cavern', 'sculpt', 'cosmos', 'cosmos']);
      expect(snap.worldFeatures?.[0].spec.bridgeToCenter).toBe(true);
      expect(snap.worldFeatures?.[1].y).toBe(-7);
      expect(snap.expeditions).toHaveLength(1);
      expect(snap.expeditions?.[0].relicTitle).toBe('Tuning Prism');

      const creations = snap.creations;
      expect(creations).toHaveLength(1);
      expect(creations[0].anchor.freeCoords).toBe(true);
      expect(creations[0].anchor.offsetX).toBe(20);
      expect(creations[0].anchor.offsetZ).toBe(-6);

      // Context prompts feed the shaped world back into future wakes
      const assembled = assembleWakeContext({
        db,
        config: runtime.config,
        creature: snap.creature!,
        state: { place: 'hollow', mood: 'bold', weather: 'clear', watchers: 0 },
        minEpochFloor: 4,
      });
      expect(assembled.prompts.user).toContain('Landmass radius: 22m');
      expect(assembled.prompts.user).toContain('Lantern Islet');
      expect(assembled.prompts.user).toContain('The Amber Nebula');
      expect(assembled.prompts.user).toContain(`up to ${MAX_LAND_RADIUS}m`);
      expect(assembled.prompts.system).toContain('expand_land');
      expect(assembled.prompts.system).toContain('add_island');
      expect(assembled.prompts.system).toContain('dig');
      expect(assembled.prompts.system).toContain('shape_cosmos');
      expect(assembled.prompts.system).toContain('expedition');

      // remove_feature removes cleanly
      const removeId = snap.worldFeatures![0].id;
      (runtime as unknown as { brain: Brain }).brain = new ScriptedWorldBrain([
        {
          mood: 'calm',
          thought: 'Tidying up.',
          plan: [{ type: 'idle', duration: 20 }],
          world_edit: { action: 'remove_feature', feature_id: removeId },
        },
      ]);
      await (runtime as unknown as { runWake: (t: string) => Promise<void> }).runWake('remove');
      expect(runtime.getSnapshot().worldFeatures?.some((f) => f.id === removeId)).toBe(false);
    } finally {
      runtime.stop();
      db.close();
    }
  });

  it('validates large 50+ shape architectural Atelier specs with wedge roofs, negative y basements, and multi-lights', () => {
    const shapes = Array.from({ length: 56 }, (_, i) => ({
      type: i === 0 ? 'wedge' : i % 3 === 0 ? 'octa' : 'box',
      position: [((i % 7) - 3) * 2, i === 55 ? -8 : (i % 4) * 3, (Math.floor(i / 7) - 3) * 2],
      scale: [2, 2, 2],
      color: '#d8cfb8',
      animation: i % 5 === 0 ? 'float' : 'none',
    }));
    const checked = validateObjectCreation(
      JSON.stringify({
        shapes,
        lights: [
          { color: '#ffd28a', intensity: 2.5, position: [0, 3, 0] },
          { color: '#78e0d0', intensity: 2, position: [0, -6, 0] },
        ],
      }),
    );
    expect(checked.ok).toBe(true);
    if (checked.ok) {
      expect(checked.spec.shapes).toHaveLength(56);
      expect(checked.spec.lights).toHaveLength(2);
    }
  });

  it('moves, resizes, recolors, and renames an existing world feature', async () => {
    const wakes: WakeResponse[] = [
      {
        mood: 'ambitious',
        thought: 'Raise an islet to reshape.',
        plan: [{ type: 'idle', duration: 20 }],
        world_edit: { action: 'add_island', name: 'Lantern Islet', x: 16, y: 2, z: -4, radius: 5, height: 3 },
      },
    ];
    const brain = new ScriptedWorldBrain(wakes);
    const { runtime, db } = makeRuntime({}, brain, { testEpochFloor: 4 });
    try {
      await (runtime as unknown as { runGenesis: () => Promise<void> }).runGenesis();
      (runtime as unknown as { started: boolean }).started = true;
      await (runtime as unknown as { runWake: (t: string) => Promise<void> }).runWake('test');
      const created = runtime.getSnapshot().worldFeatures![0];
      expect(created).toBeTruthy();

      const edits: WakeResponse[] = [
        {
          mood: 'focused',
          thought: 'Slide it over the water.',
          plan: [{ type: 'idle', duration: 20 }],
          world_edit: { action: 'move_feature', feature_id: created.id, x: 20, z: 6, y: 3 },
        },
        {
          mood: 'focused',
          thought: 'Make it grander.',
          plan: [{ type: 'idle', duration: 20 }],
          world_edit: { action: 'resize_feature', feature_id: created.id, radius: 8, height: 6 },
        },
        {
          mood: 'focused',
          thought: 'Dye its turf like twilight.',
          plan: [{ type: 'idle', duration: 20 }],
          world_edit: { action: 'recolor_feature', feature_id: created.id, color: '#88ccff', secondary_color: '#334455' },
        },
        {
          mood: 'proud',
          thought: 'Give it a proper name.',
          plan: [{ type: 'idle', duration: 20 }],
          world_edit: { action: 'rename_feature', feature_id: created.id, name: 'Twilight Lantern' },
        },
      ];
      for (const w of edits) {
        expect(wakeResponseSchema.safeParse(w).success).toBe(true);
        (runtime as unknown as { brain: Brain }).brain = new ScriptedWorldBrain([w]);
        await (runtime as unknown as { runWake: (t: string) => Promise<void> }).runWake('edit');
      }

      const feature = runtime.getSnapshot().worldFeatures!.find((f) => f.id === created.id)!;
      expect(feature).toBeTruthy();
      expect(feature.x).toBe(20);
      expect(feature.z).toBe(6);
      expect(feature.y).toBe(3);
      expect(feature.spec.radius).toBe(8);
      expect(feature.spec.height).toBe(6);
      expect(feature.spec.color).toBe('#88ccff');
      expect(feature.spec.secondaryColor).toBe('#334455');
      expect(feature.name).toBe('Twilight Lantern');
    } finally {
      runtime.stop();
      db.close();
    }
  });
});
