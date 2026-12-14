import { describe, expect, it } from 'vitest';
import {
  extractJsonObject,
  identitySchema,
  reflectionResponseSchema,
  wakeResponseSchema,
} from '../src/server/brain/schema';
import { validIdentity, validWake } from './helpers';

describe('brain schema', () => {
  it('accepts a valid wake response and applies optional defaults', () => {
    const parsed = wakeResponseSchema.parse(validWake());
    expect(parsed.plan).toHaveLength(2);
    expect(parsed.memories).toHaveLength(1);
    expect(parsed.replies).toEqual([]);
  });

  it('rejects an empty plan and unknown place ids', () => {
    expect(() => wakeResponseSchema.parse({ ...validWake(), plan: [] })).toThrow();
    expect(() =>
      wakeResponseSchema.parse({ ...validWake(), plan: [{ type: 'go_to', place: 'moon' }] }),
    ).toThrow();
  });

  it('accepts paint, write, build and project-start fields', () => {
    const parsed = wakeResponseSchema.parse({
      mood: 'inspired',
      thought: 'I want to make something ordinary into a small event.',
      plan: [
        { type: 'write', title: 'Blue hour', body: 'A page about the pond.' },
        {
          type: 'paint',
          title: 'Pond at seven',
          palette: ['#111111', '#222222', '#333333'],
          style: 'sea',
          motif: 'wave',
          seed: 33,
        },
        { type: 'build', project_id: '4', stage_note: 'first plank' },
      ],
      project: {
        action: 'start',
        title: 'A small bridge',
        intention: 'I would like to reach the far side without getting wet.',
        kind: 'bridge',
        stages: ['gather planks', 'lay the first stone'],
      },
      replies: [{ to: 'note:7', text: 'Thank you for thinking of me.' }],
      journal: { title: 'Later', body: 'I painted the pond.' },
    });
    expect(parsed.plan).toHaveLength(3);
    expect(parsed.project?.action).toBe('start');
  });

  it('normalizes a long palette down to three colors', () => {
    const identity = identitySchema.parse({
      ...validIdentity(),
      palette: ['#000000', '#111111', '#222222', '#333333', '#444444'],
    });
    expect(identity.palette).toHaveLength(3);
  });

  it('validates reflection responses', () => {
    const reflection = reflectionResponseSchema.parse({
      beliefs: [{ text: 'The pond is a good listener.', confidence: 0.8 }],
      self_story: 'I am a small, patient creature who is learning to trust visitors.',
    });
    expect(reflection.beliefs).toHaveLength(1);
  });

  it('extracts JSON from fences and stray prose', () => {
    expect(extractJsonObject('```json\n{"a": 1}\n```')).toEqual({ a: 1 });
    expect(extractJsonObject('Certainly! {"a": {"b": 2}} Done.')).toEqual({ a: { b: 2 } });
    expect(() => extractJsonObject('no json here')).toThrow();
  });
});
