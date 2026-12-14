import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Brain, BrainPrompts, ReflectionInput, WakeInput } from '../src/server/brain/types';
import type { BrainResult } from '../src/server/brain/types';
import type { Identity, ReflectionResponse, WakeResponse } from '../src/shared/types';
import { FALLBACK_IDENTITY } from '../src/server/brain/fallback';
import { MockBrain } from '../src/server/brain/mock';
import * as repo from '../src/server/repo';
import { initialSelfStory } from '../src/server/runtime';
import { makeRuntime, validIdentity } from './helpers';

const flush = async (ms = 0) => {
  await vi.advanceTimersByTimeAsync(ms);
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
};

class ScriptedBrain implements Brain {
  readonly mode = 'mock' as const;
  readonly model = 'scripted';
  calls = 0;
  reflectCalls = 0;

  async genesis(): Promise<BrainResult<Identity>> {
    return { data: { ...FALLBACK_IDENTITY }, usage: { inputTokens: 0, outputTokens: 0 } };
  }

  async wake(input: WakeInput, _prompts: BrainPrompts): Promise<BrainResult<WakeResponse>> {
    this.calls += 1;
    const usage = { inputTokens: 10, outputTokens: 10 };
    const base = {
      mood: 'warm',
      thought: 'A small thought.',
      plan: [{ type: 'idle' as const, duration: 10 }],
    };
    if (this.calls === 2 && (input.unseenNotes.length > 0 || input.unseenOfferings.length > 0)) {
      const replies: NonNullable<WakeResponse['replies']> = [];
      if (input.unseenNotes[0]) replies.push({ to: `note:${input.unseenNotes[0].id}`, text: 'I read your note.' });
      if (input.unseenOfferings[0]) replies.push({ to: `offering:${input.unseenOfferings[0].id}`, text: 'Thank you for the gift.' });
      return {
        data: {
          mood: 'warm',
          thought: 'Someone left things for me to find.',
          plan: [{ type: 'idle', duration: 10, thought: 'I feel looked after.' }],
          memories: [{ text: 'A visitor left me a note and a gift.', importance: 0.8 }],
          replies,
          journal: { title: 'Found things', body: 'There was a note on the post and a gift on the stone.' },
          project: {
            action: 'start',
            title: 'A place to sit',
            intention: 'Something steady under the old tree.',
            kind: 'cairn',
            stages: ['gather stones', 'balance the first three', 'add the crowning stone'],
          },
        },
        usage,
      };
    }
    if (this.calls === 3 && input.activeProjects[0]) {
      return {
        data: {
          mood: 'bright',
          thought: 'Time to make something.',
          plan: [
            { type: 'build', project_id: input.activeProjects[0].id, duration: 10 },
            {
              type: 'paint',
              title: 'Pond in blue',
              caption: 'What the water looked like.',
              palette: input.creature.palette,
              style: 'sea',
              motif: 'wave',
              seed: 7,
              duration: 10,
            },
          ],
        },
        usage,
      };
    }
    return { data: base, usage };
  }

  async reflect(_input: ReflectionInput, _prompts: BrainPrompts): Promise<BrainResult<ReflectionResponse>> {
    this.reflectCalls += 1;
    return {
      data: {
        beliefs: [{ text: 'Visitors are a kind of weather.', confidence: 0.8 }],
        self_story: 'I am someone who notices small kindnesses.',
      },
      usage: { inputTokens: 10, outputTokens: 5 },
    };
  }
}

class SteadyBrain implements Brain {
  readonly mode = 'mock' as const;
  readonly model = 'steady';
  reflectCalls = 0;
  wakeCalls = 0;

  async genesis(): Promise<BrainResult<Identity>> {
    return { data: { ...FALLBACK_IDENTITY }, usage: { inputTokens: 0, outputTokens: 0 } };
  }

  async wake(_input: WakeInput, _prompts: BrainPrompts): Promise<BrainResult<WakeResponse>> {
    this.wakeCalls += 1;
    return {
      data: {
        mood: 'quiet',
        thought: 'I am here.',
        plan: [{ type: 'idle', duration: 10 }],
      },
      usage: { inputTokens: 1, outputTokens: 1 },
    };
  }

  async reflect(): Promise<BrainResult<ReflectionResponse>> {
    this.reflectCalls += 1;
    return {
      data: {
        beliefs: [{ text: 'Waiting is its own kind of work.', confidence: 0.7 }],
        self_story: 'I am a creature who is learning the pace of the clearing.',
      },
      usage: { inputTokens: 5, outputTokens: 5 },
    };
  }
}

afterEach(() => {
  vi.useRealTimers();
});

describe('initial self story', () => {
  it('is first-person and avoids duplicated "I long I want" phrasing', () => {
    const story = initialSelfStory(validIdentity());
    expect(story).toContain('Juniper');
    expect(story).toContain('hearth moth');
    expect(story).toContain('patient, nosy, and kind');
    expect(story).toContain('I long to keep a light on for whoever arrives late');
    const other = initialSelfStory({ ...validIdentity(), longing: 'I want to see the sea.', fear: 'I fear being forgotten.' });
    expect(other).not.toContain('I long I want');
    expect(other).toContain('I want to see the sea.');
    expect(other).toContain('I fear being forgotten.');
  });
});

describe('runtime', () => {
  it('borns a creature, wakes, absorbs visitor notes and offerings, replies, journals and advances projects', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-14T12:00:00.000Z'));
    const brain = new ScriptedBrain();
    const { runtime, db } = makeRuntime({ worldTz: 'UTC' }, brain);
    try {
      runtime.start();
      await flush(20);
      expect(repo.getCreature(db)?.name).toBe(FALLBACK_IDENTITY.name);
      expect(runtime.getStatus()).toBe('awake');
      expect(runtime.getSnapshot().act).not.toBeNull();

      const note = runtime.createNote({ name: 'Visitor', body: 'I left the window open.' }, '203.0.113.5');
      const offering = runtime.createOffering({ name: 'Visitor', item: 'berry', body: 'A small sweetness.' }, '203.0.113.5');
      expect(note.id).toBe(1);
      expect(offering.id).toBe(1);

      await flush(10_500);
      let snapshot = runtime.getSnapshot();
      expect(snapshot.responses).toHaveLength(2);
      expect(snapshot.journal).toHaveLength(1);
      expect(snapshot.projects).toHaveLength(1);
      expect(snapshot.projects[0].currentStage).toBe(0);
      expect(snapshot.responses.map((r) => r.noteId)).toContain(note.id);
      expect(repo.unseenNotes(db)).toHaveLength(0);
      expect(repo.unseenOfferings(db)).toHaveLength(0);
      expect(repo.listMemories(db).length).toBeGreaterThanOrEqual(1);
      expect(repo.listRecentEvents(db, 50).some((e) => e.kind === 'wake')).toBe(true);

      await flush(10_500);
      snapshot = runtime.getSnapshot();
      expect(snapshot.artifacts).toHaveLength(1);
      expect(snapshot.artifacts[0].title).toBe('Pond in blue');
      expect(snapshot.artifacts[0].imageUrl).toBe('/api/artifacts/1/image.svg');
      expect(snapshot.projects[0].currentStage).toBe(1);
      expect(snapshot.act).not.toBeNull();
    } finally {
      runtime.stop();
      db.close();
    }
  });

  it('reflects after enough wakes and six hours, replacing beliefs and self-story', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-14T12:00:00.000Z'));
    const brain = new SteadyBrain();
    const { runtime, db } = makeRuntime({ worldTz: 'UTC' }, brain);
    try {
      runtime.start();
      await flush(20);
      expect(repo.getCreature(db)).not.toBeNull();
      expect(brain.reflectCalls).toBe(0);

      // Pretend the creature has already been alive for a while and has not reflected recently.
      repo.setMeta(db, 'last_reflection_at', new Date(Date.now() - 7 * 3600 * 1000).toISOString());

      // Nine 10-second idle plans are enough to create 8 wakes and trigger reflection on the next wake.
      await flush(95_000);
      expect(brain.reflectCalls).toBe(1);
      expect(brain.wakeCalls).toBeGreaterThanOrEqual(9);
      const beliefs = repo.getBeliefs(db);
      expect(beliefs).toHaveLength(1);
      expect(beliefs[0].text).toContain('Waiting');
      expect(repo.getProfile(db)?.selfStory).toContain('pace of the clearing');
    } finally {
      runtime.stop();
      db.close();
    }
  });

  it('serves artifacts as SVG and validates the runtime factory', () => {
    const brain = new MockBrain();
    const { runtime, db } = makeRuntime({ worldTz: 'UTC' }, brain);
    try {
      const artifact = repo.addArtifact(db, {
        title: 'Test painting',
        caption: 'A test.',
        spec: { palette: ['#ffffff', '#000000', '#cc8844'], style: 'meadow', motif: 'bloom', seed: 1 },
      });
      const svg = runtime.getArtifactSvg(artifact.id);
      expect(svg?.startsWith('<svg')).toBe(true);
      expect(runtime.getArtifactSvg(9999)).toBeNull();
    } finally {
      runtime.stop();
      db.close();
    }
  });
});
