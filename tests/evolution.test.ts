import { describe, expect, it, vi } from 'vitest';
import type { Brain, BrainPrompts, BrainResult, ReflectionInput, WakeInput } from '../src/server/brain/types';
import type { Identity, OutfitSpec, ReflectionResponse, WakeResponse } from '../src/shared/types';
import type { EvolutionEpoch } from '../src/shared/catalog';
import type { RuntimeOptions } from '../src/server/runtime';
import { assembleWakeContext } from '../src/server/brain/context';
import { wakeResponseSchema } from '../src/server/brain/schema';
import { canUseAction, type EvolutionCapability } from '../src/server/evolution';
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
    return { data: { beliefs: [], self_story: 'Still small.' }, usage: { inputTokens: 5, outputTokens: 5 } };
  }

  async streamBuild(): Promise<BrainResult<string>> {
    const spec = { shapes: [{ type: 'box', position: [0, 0.5, 0], scale: [1, 1, 1], color: '#c98a3c' }] };
    return { data: JSON.stringify(spec), usage: { inputTokens: 5, outputTokens: 5 } };
  }
}

type Internals = {
  runGenesis: () => Promise<void>;
  runWake: (trigger: string) => Promise<void>;
  started: boolean;
};

async function runScripted(wakes: WakeResponse[], options: RuntimeOptions = {}) {
  for (const w of wakes) expect(wakeResponseSchema.safeParse(w).success).toBe(true);
  const made = makeRuntime({}, new ScriptedWorldBrain(wakes), options);
  const internals = made.runtime as unknown as Internals;
  await internals.runGenesis();
  internals.started = true;
  for (let i = 0; i < wakes.length; i += 1) await internals.runWake(`test-${i}`);
  return made;
}

const outfit: OutfitSpec = {
  name: 'Moss Mantle',
  hat: 'leaf_hood',
  cloak: 'cape',
  primaryColor: '#273a2c',
  secondaryColor: '#f8f2e6',
  accentColor: '#c98a3c',
};

const idle = [{ type: 'idle' as const, duration: 30 }];

const forbiddenEveryEpoch = ['god', 'deity', 'omnipotent', 'shape_cosmos'];
const forbiddenAtEpochZero = [
  'atelier',
  'outfit',
  'terraform',
  'expand_land',
  'build_settlement',
  'spawn_companion',
  'companion',
  'cosmos',
];

describe('evolution epochs', () => {
  it('unlocks each capability at exactly its epoch', () => {
    const firstEpoch: Record<EvolutionCapability, EvolutionEpoch> = {
      atelier: 1,
      self_evolve: 1,
      atelier_free_coords: 2,
      earth_shaping: 2,
      gift_outfit: 2,
      cities_and_companions: 3,
      expedition: 3,
      cosmos_godhood: 4,
    };
    for (const [capability, min] of Object.entries(firstEpoch) as [EvolutionCapability, EvolutionEpoch][]) {
      for (const epoch of [0, 1, 2, 3, 4] as EvolutionEpoch[]) {
        expect(canUseAction(epoch, capability), `${capability} at epoch ${epoch}`).toBe(epoch >= min);
      }
    }
  });

  it('keeps godhood out of the wake prompt until epoch 4, and the later powers out of epoch 0', async () => {
    const { runtime, db } = makeRuntime();
    try {
      await (runtime as unknown as Internals).runGenesis();
      const creature = repo.getCreature(db)!;
      const promptAt = (minEpochFloor: EvolutionEpoch) => {
        const assembled = assembleWakeContext({
          db,
          config: runtime.config,
          creature,
          state: { place: 'hollow', mood: 'calm', weather: 'clear', watchers: 0 },
          minEpochFloor,
        });
        expect(assembled.input.evolution?.epoch).toBe(minEpochFloor);
        return `${assembled.prompts.system}\n${assembled.prompts.user}`.toLowerCase();
      };

      // The stored epoch only ever rises, so walk the floors upward on one world.
      const epochZero = promptAt(0);
      for (const word of [...forbiddenEveryEpoch, ...forbiddenAtEpochZero]) {
        expect(epochZero, `epoch 0 prompt mentions "${word}"`).not.toContain(word);
      }
      for (const epoch of [1, 2, 3] as EvolutionEpoch[]) {
        const prompt = promptAt(epoch);
        for (const word of forbiddenEveryEpoch) {
          expect(prompt, `epoch ${epoch} prompt mentions "${word}"`).not.toContain(word);
        }
      }
      expect(promptAt(4)).toContain('shape_cosmos');
    } finally {
      runtime.stop();
      db.close();
    }
  });

  it('ignores every gated action at epoch 0', async () => {
    const onGiftOutfit = vi.fn(async () => undefined);
    const wakes: WakeResponse[] = [
      {
        mood: 'grand',
        thought: 'I could make myself anything.',
        plan: idle,
        self_evolve: {
          outfit,
          grant_ability: { name: 'Starwalk', description: 'Leaves light behind.', visual: 'star_trail' },
          gift_outfit: { to_handle: 'neighbor', outfit },
        },
        atelier: { action: 'create', kind: 'object', title: 'Tower', idea: 'A tall tower.', world_x: 20, world_z: 0 },
        world_edit: { action: 'expand_land', radius_delta: 8 },
      },
      {
        mood: 'grand',
        thought: 'A town.',
        plan: idle,
        world_edit: { action: 'build_settlement', name: 'Mossford', style: 'village', x: 10, z: 10, radius: 6 },
      },
      {
        mood: 'grand',
        thought: 'A friend.',
        plan: idle,
        world_edit: { action: 'spawn_companion', name: 'Pip', species: 'moss mouse' },
      },
      {
        mood: 'grand',
        thought: 'The stars.',
        plan: idle,
        world_edit: { action: 'shape_cosmos', aurora_color: '#7ef0c4', planetary_ring: true },
      },
    ];
    const { runtime, db } = await runScripted(wakes, { onGiftOutfit });
    try {
      // Give an atelier request time to run if the gate let it through.
      await new Promise((resolve) => setTimeout(resolve, 100));
      const snap = runtime.getSnapshot();
      expect(snap.evolution?.epoch).toBe(0);
      expect(snap.evolution?.label).toBe('Small World');
      expect(snap.creature?.outfit ?? null).toBeNull();
      expect(snap.abilities).toEqual([]);
      expect(snap.companions).toEqual([]);
      expect(snap.worldFeatures).toEqual([]);
      expect(snap.worldState?.landRadius).toBe(14);
      expect(snap.worldState?.planetaryRing).toBe(false);
      expect(snap.creations).toEqual([]);
      expect(onGiftOutfit).not.toHaveBeenCalled();
    } finally {
      runtime.stop();
      db.close();
    }
  });

  it('lets an epoch-1 creature dress itself but not gift outfits until epoch 2', async () => {
    const wake: WakeResponse = {
      mood: 'generous',
      thought: 'I made this for a friend.',
      plan: idle,
      self_evolve: { outfit, gift_outfit: { to_handle: 'neighbor', outfit, note: 'for you' } },
    };
    for (const [floor, gifts] of [[1, 0], [2, 1]] as const) {
      const onGiftOutfit = vi.fn(async () => undefined);
      const { runtime, db } = await runScripted([wake], { testEpochFloor: floor, onGiftOutfit });
      try {
        expect(runtime.getSnapshot().creature?.outfit?.name).toBe('Moss Mantle');
        expect(onGiftOutfit).toHaveBeenCalledTimes(gifts);
        if (gifts) {
          expect(onGiftOutfit).toHaveBeenCalledWith(
            expect.any(String),
            'neighbor',
            expect.objectContaining({ name: 'Moss Mantle', designedBy: 'Juniper' }),
            'for you',
          );
        }
      } finally {
        runtime.stop();
        db.close();
      }
    }
  });

  it('allows a horizon expedition at epoch 3 but keeps the cosmos closed until epoch 4', async () => {
    const wakes: WakeResponse[] = [
      {
        mood: 'bold',
        thought: 'Out past the trees.',
        plan: idle,
        world_edit: { action: 'expedition', realm: 'horizon', destination: 'The Far Ridge', discovery: 'Wind-carved stones.' },
      },
      {
        mood: 'bold',
        thought: 'And up.',
        plan: idle,
        world_edit: { action: 'expedition', realm: 'cosmos', destination: 'The Amber Nebula', discovery: 'Singing dust.' },
      },
    ];
    const { runtime, db } = await runScripted(wakes, { testEpochFloor: 3 });
    try {
      const snap = runtime.getSnapshot();
      expect(snap.evolution?.epoch).toBe(3);
      expect(snap.expeditions?.map((e) => e.destination)).toEqual(['The Far Ridge']);
    } finally {
      runtime.stop();
      db.close();
    }
  });

  it('applies self_evolve, settlements, and companions at epoch 4', async () => {
    const wakes: WakeResponse[] = [
      {
        mood: 'radiant',
        thought: 'I know what I am now.',
        plan: idle,
        self_evolve: {
          outfit,
          grant_ability: { name: 'Starwalk', description: 'Leaves light behind.', visual: 'star_trail' },
        },
      },
      {
        mood: 'proud',
        thought: 'A town by the water.',
        plan: idle,
        world_edit: { action: 'build_settlement', name: 'Mossford', style: 'harbor_town', x: 12, z: -8, radius: 6 },
      },
      {
        mood: 'tender',
        thought: 'Someone to share it with.',
        plan: idle,
        world_edit: { action: 'spawn_companion', name: 'Pip', species: 'moss mouse' },
      },
    ];
    const { runtime, db } = await runScripted(wakes, { testEpochFloor: 4 });
    try {
      const snap = runtime.getSnapshot();
      expect(snap.evolution?.epoch).toBe(4);
      expect(snap.evolution?.awakenedAt).not.toBeNull();
      expect(snap.creature?.outfit).toMatchObject({ name: 'Moss Mantle', hat: 'leaf_hood', designedBy: 'Juniper' });
      expect(snap.abilities?.map((a) => [a.name, a.visual])).toEqual([['Starwalk', 'star_trail']]);

      const settlement = snap.worldFeatures?.find((f) => f.kind === 'settlement');
      expect(settlement).toMatchObject({ name: 'Mossford', x: 12, z: -8 });
      expect(settlement?.spec).toMatchObject({ settlementStyle: 'harbor_town', radius: 6 });

      expect(snap.companions?.map((c) => [c.name, c.species])).toEqual([['Pip', 'moss mouse']]);
    } finally {
      runtime.stop();
      db.close();
    }
  });
});
