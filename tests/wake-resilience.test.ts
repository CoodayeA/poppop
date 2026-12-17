import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_PALETTE, wakeResponseSchema } from '../src/server/brain/schema';
import { validWake } from './helpers';

const base = { mood: 'calm', thought: 'A quiet hour.' };

describe('wake response salvage', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps every part of a valid wake response, only applying schema normalization', () => {
    const input = {
      ...validWake(),
      plan: [
        ...validWake().plan,
        { type: 'paint', title: 'Pond at seven', palette: ['#111111', '#222222', '#333333'], style: 'sea', motif: 'wave', seed: 33 },
        { type: 'build', project_id: '4', stage_note: 'first plank' },
      ],
      replies: [{ to: 'note:7', text: 'Thank you.' }],
      journal: { title: 'Later', body: 'I painted the pond.' },
      decorate: { action: 'store', item: 'home:3' },
      world_law: { action: 'enact', law: 'gentle_gravity' },
    };
    const parsed = wakeResponseSchema.parse(input);
    expect(parsed.mood).toBe('warm');
    expect(parsed.plan).toEqual([
      { type: 'go_to', place: 'pond' },
      { type: 'idle', at: 'pond', duration: 120, thought: 'The water is doing its small blue thing.' },
      { type: 'paint', title: 'Pond at seven', caption: '', palette: ['#111111', '#222222', '#333333'], style: 'sea', motif: 'wave', seed: 33 },
      { type: 'build', project_id: 4, stage_note: 'first plank' },
    ]);
    expect(parsed.memories).toEqual([{ text: 'The pond was lovely at dawn.', importance: 0.7 }]);
    expect(parsed.replies).toEqual([{ to: 'note:7', text: 'Thank you.' }]);
    expect(parsed.journal).toEqual({ title: 'Later', body: 'I painted the pond.' });
    expect(parsed.decorate).toEqual({ action: 'store', item: 'home:3' });
    expect(parsed.world_law).toEqual({ action: 'enact', law: 'gentle_gravity' });
  });

  it('fills safe defaults for a paint act missing its fields', () => {
    const parsed = wakeResponseSchema.parse({ ...base, plan: [{ type: 'paint', style: 'cubist', motif: 42, duration: 40 }] });
    expect(parsed.plan).toEqual([
      { type: 'paint', title: 'A small painting', caption: '', palette: DEFAULT_PALETTE, style: 'meadow', motif: 'bloom', seed: 1, duration: 40 },
    ]);
  });

  it('keeps valid palette colours and drops junk ones', () => {
    const parsed = wakeResponseSchema.parse({
      ...base,
      plan: [{ type: 'paint', title: 'Dusk', palette: ['#AABBCC', 'blue'], style: 'night', motif: 'orbit' }],
    });
    const act = parsed.plan[0];
    expect(act.type === 'paint' && act.palette).toEqual(['#aabbcc', DEFAULT_PALETTE[1], DEFAULT_PALETTE[2]]);
  });

  it('drops only the invalid acts from a mixed plan', () => {
    const parsed = wakeResponseSchema.parse({
      ...base,
      plan: [
        { type: 'build', project_id: 'abc' },
        'go to the pond',
        null,
        { type: 'use_creation', creation_id: -2 },
        { type: 'go_to', place: 'moon' },
        { type: 'teleport' },
        { type: 'idle', at: 'moon', duration: 'long' },
        { type: 'fish', duration: 50 },
      ],
    });
    expect(parsed.plan).toEqual([{ type: 'idle' }, { type: 'fish', duration: 50 }]);
  });

  it('rejects a plan whose acts are all invalid so the repair turn runs', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const result = wakeResponseSchema.safeParse({
      ...base,
      plan: [{ type: 'build', project_id: Number.NaN }, { type: 'write', title: 'No body' }],
    });
    expect(result.success).toBe(false);
  });

  it('warns once with a summary when something is salvaged', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    wakeResponseSchema.parse({
      ...base,
      plan: [{ type: 'idle' }, { type: 'go_to', place: 'moon' }, { type: 'paint', style: 'cubist' }],
      make: { action: 'install', kind: 'not-a-part' },
      replies: [{ to: 'someone', text: 'hi' }],
    });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith('[poppop] wake response salvaged:', {
      repaired_acts: 'paint',
      dropped_acts: 'go_to (1/3)',
      dropped_replies: '1',
      dropped_blocks: 'make',
    });
  });

  it('does not warn for a valid wake response', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    wakeResponseSchema.parse({ ...validWake(), journal: { title: 'Later', body: 'Fine.' } });
    expect(warn).not.toHaveBeenCalled();
  });

  it('drops malformed optional blocks without rejecting the wake', () => {
    const parsed = wakeResponseSchema.parse({
      ...base,
      plan: [{ type: 'idle' }],
      make: { action: 'install', kind: 'not-a-part' },
      decorate: { action: 'place', item: 'drop table', spot: 'roof' },
      world_edit: { action: 'dig', x: 999 },
      project: { action: 'start' },
      trade: 'yes please',
      journal: null,
    });
    expect(parsed.plan).toEqual([{ type: 'idle' }]);
    expect(parsed.make).toBeUndefined();
    expect(parsed.decorate).toBeUndefined();
    expect(parsed.world_edit).toBeUndefined();
    expect(parsed.project).toBeUndefined();
    expect(parsed.trade).toBeUndefined();
    expect(parsed.journal).toBeNull();
  });

  it('drops invalid replies and memories individually', () => {
    const parsed = wakeResponseSchema.parse({
      ...base,
      plan: [{ type: 'idle' }],
      replies: [{ to: 'someone', text: 'hi' }, { to: 'note:2', text: 'Hello again.' }, 5],
      memories: [{ text: '' }, { text: 'A good day.', importance: 2 }, { text: 'Rain came.' }],
    });
    expect(parsed.replies).toEqual([{ to: 'note:2', text: 'Hello again.' }]);
    expect(parsed.memories).toEqual([{ text: 'Rain came.', importance: 0.6 }]);
    expect(wakeResponseSchema.parse({ ...base, plan: [{ type: 'idle' }], replies: 'none' }).replies).toEqual([]);
  });

  it('still rejects replies without mood, thought or any plan', () => {
    expect(wakeResponseSchema.safeParse({ mood: 'x' }).success).toBe(false);
    expect(wakeResponseSchema.safeParse({ ...base, plan: [] }).success).toBe(false);
    expect(wakeResponseSchema.safeParse({ ...base, plan: 'idle' }).success).toBe(false);
    expect(wakeResponseSchema.safeParse('not an object').success).toBe(false);
  });
});
