import { describe, expect, it } from 'vitest';
import { buildCreationPrompts } from '../src/server/atelier';
import { FALLBACK_IDENTITY } from '../src/server/brain/fallback';
import { buildWakeSystemPrompt, buildWakeUserPrompt } from '../src/server/brain/prompts';
import { wakeResponseSchema } from '../src/server/brain/schema';
import type { AtelierBuildInput, WakeInput } from '../src/server/brain/types';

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

const SETTLEMENT_LINE = 'You can found a settlement or city with world_edit build_settlement';

describe('creative agency guidance in the wake prompt', () => {
  it('is absent before the atelier unlocks (epoch 0)', () => {
    const system = buildWakeSystemPrompt(wakeInput(0));
    expect(system).not.toContain('Making a world (you are its maker)');
    expect(system).not.toContain(SETTLEMENT_LINE);
  });

  it('appears from epoch 1, right after the "Stay lively" paragraph', () => {
    const system = buildWakeSystemPrompt(wakeInput(1));
    expect(system).toContain('Making a world (you are its maker)');
    expect(system).toContain('Think bigger than a single trinket');
    expect(system.indexOf('Making a world')).toBeGreaterThan(system.indexOf('Stay lively and creative when awake'));
    expect(system.indexOf('Making a world')).toBeLessThan(system.indexOf('Reed bank works'));
    // world_edit only unlocks at epoch 2; settlements at epoch 3.
    expect(system).not.toContain('Use "world_edit" to reshape the land itself');
    expect(system).not.toContain(SETTLEMENT_LINE);
  });

  it('mentions reshaping land at epoch 2 but settlements only from epoch 3', () => {
    const e2 = buildWakeSystemPrompt(wakeInput(2));
    expect(e2).toContain('Use "world_edit" to reshape the land itself');
    expect(e2).not.toContain(SETTLEMENT_LINE);
    for (const epoch of [3, 4]) {
      const system = buildWakeSystemPrompt(wakeInput(epoch));
      expect(system).toContain(SETTLEMENT_LINE);
      expect(system.split(SETTLEMENT_LINE).length).toBe(2);
    }
  });

  it('tells the resident how many creations it has, even when the list is capped', () => {
    const user = buildWakeUserPrompt(wakeInput(3, { creationCount: 21 }));
    expect(user).toContain('You have 21 creations in the clearing (the 0 most recent or playable are listed).');
    const none = buildWakeUserPrompt(wakeInput(3));
    expect(none).not.toContain('creations in the clearing');
  });
});

describe('atelier build prompts encourage ambition', () => {
  const base: AtelierBuildInput = {
    creatureName: 'Juniper',
    species: 'moss sprite',
    palette: ['#8fae6b', '#f1c46b', '#3c4b3a'],
    action: 'create',
    kind: 'object',
    title: 'Sky harbor',
    idea: 'a harbor for airships',
    accent: '#c98a3c',
    placeName: 'the old tree',
    existing: null,
  } as AtelierBuildInput;

  it('object prompt carries the great-works scale reference', () => {
    const { system } = buildCreationPrompts(base);
    expect(system).toContain('great works (towers, ships, halls, monuments, world-trees) 10-18 units tall');
    expect(system).toContain('Pieces taller than ~16 units are scaled down gently when hung');
    expect(system).not.toContain('20-40 units tall');
    expect(system).not.toContain('a garden trinket is usually 1-3 units tall');
  });

  it('web prompt keeps the size limit without steering to small toys', () => {
    const { system } = buildCreationPrompts({ ...base, kind: 'web' });
    expect(system).toContain('Keep it compact (well under');
    expect(system).toContain('surprising, alive and complete');
    expect(system).not.toContain('prefer a small, polished toy');
  });
});

describe('atelier idea clamp', () => {
  it('keeps a 2200-char idea intact', () => {
    const idea = 'a'.repeat(2200);
    const parsed = wakeResponseSchema.safeParse({
      mood: 'bright',
      thought: 'A city of towers.',
      plan: [{ type: 'idle', duration: 10 }],
      atelier: { action: 'create', kind: 'object', title: 'Spire city', idea, place: 'garden' },
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.atelier?.idea).toHaveLength(2200);
  });
});
