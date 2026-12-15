import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Brain, BrainPrompts, ReflectionInput, WakeInput } from '../src/server/brain/types';
import type { BrainResult } from '../src/server/brain/types';
import type { Identity, ReflectionResponse, ResolvedAct, ServerMessage, VisitTurnResult, WakeResponse } from '../src/shared/types';
import { FALLBACK_IDENTITY } from '../src/server/brain/fallback';
import { MockBrain } from '../src/server/brain/mock';
import { BrainValidationError } from '../src/server/brain/errors';
import { NUDGE_META } from '../src/shared/catalog';
import { fishingResult } from '../src/shared/activity-result';
import * as repo from '../src/server/repo';
import { initialSelfStory, Runtime } from '../src/server/runtime';
import { resolvePlan } from '../src/server/sim';
import { makeRuntime, validIdentity } from './helpers';

const flush = async (ms = 0) => {
  await vi.advanceTimersByTimeAsync(ms);
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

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
  function makeRuntimeWithPlan(types: ResolvedAct['type'][], paused = false) {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-14T12:00:00.000Z'));
    const world = makeRuntime({}, undefined, { paused });
    const now = Date.now();
    repo.saveCreature(world.db, validIdentity(), new Date(now).toISOString());
    const resolved: ResolvedAct[] = types.map((type, i) => ({
      type, place: 'hollow', startMs: now + i * 1000, endMs: now + (i + 1) * 1000,
    }));
    repo.createPlan(world.db, {
      trigger: 'test', model: 'mock', thinkingEffort: null, inputTokens: 0, outputTokens: 0, output: null,
      startedAt: new Date(now).toISOString(), endsAt: new Date(resolved[resolved.length - 1].endMs).toISOString(),
      resolved,
    });
    return world;
  }

  it('reports sleeping when starting with a restored sleep act already in progress', () => {
    const { runtime, db } = makeRuntimeWithPlan(['idle', 'sleep']);
    try {
      vi.advanceTimersByTime(1250);
      runtime.start();
      expect(runtime.getSnapshot()).toMatchObject({ act: { type: 'sleep' }, status: 'sleeping' });
      expect(runtime.getStatus()).toBe('sleeping');
      expect(runtime.isAvailableForVisit()).toEqual({ ok: false, reason: 'Juniper is asleep right now.' });
    } finally {
      runtime.stop();
      db.close();
    }
  });

  it('clears the final sleep act and reports awake before the next wake resolves', async () => {
    vi.useFakeTimers();
    const now = new Date('2026-12-14T12:00:00.000Z');
    vi.setSystemTime(now);
    const response = deferred<BrainResult<WakeResponse>>();
    const brain = new SteadyBrain();
    const wake = vi.spyOn(brain, 'wake').mockReturnValueOnce(response.promise);
    const { runtime, db, hub } = makeRuntime({}, brain);
    const messages: ServerMessage[] = [];
    hub.add({ readyState: 1, send: (data) => messages.push(JSON.parse(data)) });
    try {
      repo.saveCreature(db, validIdentity());
      const plan = resolvePlan([{ type: 'idle', duration: 10 }, { type: 'sleep', duration: 60 }], {
        now, currentPlace: 'hollow', maxPlanSeconds: 1200, maxSleepSeconds: 600, projects: [],
      });
      repo.createPlan(db, {
        trigger: 'test', model: 'mock', thinkingEffort: null, inputTokens: 0, outputTokens: 0, output: null,
        startedAt: now.toISOString(), endsAt: new Date(plan.endMs).toISOString(), resolved: plan.acts,
      });
      runtime.start();
      expect(runtime.getSnapshot()).toMatchObject({ act: { type: 'idle' }, status: 'awake' });
      messages.length = 0;
      await flush(10_000);
      expect(runtime.getSnapshot()).toMatchObject({ act: { type: 'sleep' }, status: 'sleeping' });
      expect(messages).toContainEqual(expect.objectContaining({ type: 'meta', data: expect.objectContaining({ status: 'sleeping' }) }));
      messages.length = 0;
      await flush(60_001);
      expect(wake).toHaveBeenCalledTimes(1);
      expect(runtime.getSnapshot()).toMatchObject({ act: null, status: 'awake' });
      expect(messages.filter(message => message.type === 'act')).toEqual([{ type: 'act', data: null }]);
      expect(messages).toContainEqual(expect.objectContaining({ type: 'meta', data: expect.objectContaining({ status: 'awake' }) }));
      response.resolve({
        data: { mood: 'quiet', thought: 'I am awake.', plan: [{ type: 'idle', duration: 10 }] },
        usage: { inputTokens: 0, outputTokens: 0 },
      });
      await flush();
      expect(runtime.getSnapshot().act?.type).toBe('idle');
    } finally {
      runtime.stop();
      db.close();
    }
  });

  it('publishes a stable fishing key on transition and reload that matches the settled result', async () => {
    vi.useFakeTimers();
    const now = new Date('2026-08-11T12:00:00.000Z');
    vi.setSystemTime(now);
    const { runtime, config, db, hub } = makeRuntime();
    const reloaded = new Runtime(config, db, hub);
    const messages: ServerMessage[] = [];
    hub.add({ readyState: 1, send: (data) => messages.push(JSON.parse(data)) });
    try {
      repo.saveCreature(db, validIdentity());
      const plan = resolvePlan([{ type: 'idle', duration: 10 }, { type: 'fish', duration: 20 }, { type: 'idle', duration: 10 }], {
        now, currentPlace: 'pond', maxPlanSeconds: 1200, maxSleepSeconds: 600, projects: [],
      });
      const saved = repo.createPlan(db, {
        trigger: 'test', model: 'mock', thinkingEffort: null, inputTokens: 0, outputTokens: 0, output: null,
        startedAt: now.toISOString(), endsAt: new Date(plan.endMs).toISOString(), resolved: plan.acts,
      });
      runtime.start();
      expect(runtime.getSnapshot().act).not.toHaveProperty('activityKey');
      messages.length = 0;
      await flush(10_000);
      const snapshot = runtime.getSnapshot();
      const activityKey = `activity:${saved.id}:1`;
      expect(snapshot.act).toMatchObject({
        type: 'fish', activityKey, startedAt: new Date(plan.acts[1].startMs).toISOString(),
        endsAt: new Date(plan.acts[1].endMs).toISOString(),
      });
      expect(messages.filter(message => message.type === 'act')).toEqual([{ type: 'act', data: snapshot.act }]);
      expect(db.prepare('SELECT * FROM activity_outcomes').all()).toHaveLength(0);

      runtime.stop();
      messages.length = 0;
      reloaded.start();
      expect(reloaded.getSnapshot().act).toEqual(snapshot.act);
      expect(messages.filter(message => message.type === 'act')).toEqual([{ type: 'act', data: snapshot.act }]);
      await flush(20_000);
      const { frozen, caught } = fishingResult(snapshot.landscape!.context, Date.parse(snapshot.act!.endsAt), activityKey);
      expect(db.prepare('SELECT event_key, completed_at, kind, summary FROM activity_outcomes').all()).toEqual([{
        event_key: activityKey,
        completed_at: snapshot.act!.endsAt,
        kind: 'fish',
        summary: frozen ? 'The pond was iced over. The fishing line stayed dry.'
          : caught ? 'A little fish tugged the float, then slipped back into the pond.'
            : 'The float bobbed quietly. Nothing took the line this time.',
      }]);
    } finally { runtime.stop(); reloaded.stop(); db.close(); }
  });

  it('rejects a visit when sleep becomes due before the simulation timer runs', () => {
    const { runtime, db } = makeRuntimeWithPlan(['idle', 'sleep']);
    try {
      runtime.start();
      vi.setSystemTime(Date.now() + 1000);
      expect(runtime.isAvailableForVisit()).toEqual({ ok: false, reason: 'Juniper is asleep right now.' });
    } finally { runtime.stop(); db.close(); }
  });

  it('prioritizes resting for a paused sleep act and reports sleeping again on resume', async () => {
    const { runtime, db } = makeRuntimeWithPlan(['sleep'], true);
    try {
      runtime.start();
      await flush(2000);
      expect(runtime.getSnapshot()).toMatchObject({ act: { type: 'sleep' }, status: 'resting', paused: true });
      runtime.setPaused(false);
      expect(runtime.getSnapshot()).toMatchObject({ act: { type: 'sleep' }, status: 'sleeping', paused: false });
      runtime.setPaused(true);
      expect(runtime.getSnapshot()).toMatchObject({ act: { type: 'sleep' }, status: 'resting', paused: true });
    } finally {
      runtime.stop();
      db.close();
    }
  });

  it('keeps genesis until the creature exists, then reports resting if paused', async () => {
    vi.useFakeTimers();
    const { runtime, db } = makeRuntime({}, new SteadyBrain());
    try {
      runtime.start();
      runtime.setPaused(true);
      expect(runtime.getSnapshot()).toMatchObject({ creature: null, status: 'genesis', paused: true });
      await flush();
      expect(runtime.getSnapshot()).toMatchObject({ creature: { name: FALLBACK_IDENTITY.name }, status: 'resting', paused: true });
    } finally {
      runtime.stop();
      db.close();
    }
  });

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

  it('accounts for a deferred reflection without applying it or starting a paid wake after pause', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-14T12:00:00.000Z'));
    const reflection = deferred<BrainResult<ReflectionResponse>>();
    const wake = vi.fn(new SteadyBrain().wake);
    const reflect = vi.fn(() => reflection.promise);
    const { runtime, db } = makeRuntime({}, { mode: 'live', model: 'deferred', genesis: new SteadyBrain().genesis, wake, reflect });
    try {
      const createdAt = new Date(Date.now() - 7 * 3600_000).toISOString();
      repo.saveCreature(db, validIdentity(), createdAt);
      for (let i = 0; i < 8; i++) {
        repo.addEvent(db, { ts: new Date(Date.parse(createdAt) + i + 1).toISOString(), kind: 'wake', summary: 'Previous wake.' });
      }
      runtime.start();
      await flush(1);
      expect(reflect).toHaveBeenCalledTimes(1);
      runtime.setPaused(true);
      reflection.resolve({
        data: { beliefs: [{ text: 'A thought arriving too late.', confidence: 0.7 }], self_story: 'A deferred self-story.' },
        usage: { inputTokens: 9, outputTokens: 5 },
      });
      await flush(1);
      expect(db.prepare('SELECT kind, input_tokens, output_tokens FROM usage').all()).toEqual([
        { kind: 'reflection', input_tokens: 9, output_tokens: 5 },
      ]);
      expect(wake).not.toHaveBeenCalled();
      expect(repo.getBeliefs(db)).toEqual([]);
      expect(repo.getMeta(db, 'last_reflection_at')).toBeNull();
    } finally { runtime.stop(); db.close(); }
  });

  it.each(['success', 'error'] as const)('accounts for a deferred wake %s without effects or fallback while paused', async (kind) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-14T12:00:00.000Z'));
    const response = deferred<BrainResult<WakeResponse>>();
    const wake = vi.fn(() => response.promise);
    const steady = new SteadyBrain();
    const { runtime, db } = makeRuntime({}, {
      mode: 'live', model: 'deferred', genesis: steady.genesis, reflect: steady.reflect.bind(steady), wake,
    }, { testEpochFloor: 3 });
    try {
      repo.saveCreature(db, validIdentity());
      runtime.sendNudge({ kind: 'ripple', actorKey: 'visitor' });
      runtime.start();
      await flush(1);
      expect(wake).toHaveBeenCalledTimes(1);
      runtime.setPaused(true);
      const usage = { inputTokens: 12, outputTokens: 6 };
      if (kind === 'error') response.reject(new BrainValidationError('wake', usage));
      else response.resolve({
        data: { mood: 'bright', thought: 'Too late.', plan: [{ type: 'idle', duration: 10 }],
          journal: { title: 'Too late', body: 'This should not be written.' },
          research: { question: 'How does pond glass form?' },
          atelier: { action: 'create', kind: 'object', title: 'Glass lamp', idea: 'Make a glass lamp.', place: 'workshop' } },
        usage,
      });
      await flush(1);
      expect(db.prepare('SELECT kind, input_tokens, output_tokens FROM usage').all()).toEqual([
        { kind: 'wake', input_tokens: 12, output_tokens: 6 },
      ]);
      expect(runtime.getSnapshot()).toMatchObject({ paused: true, status: 'resting', act: null, journal: [], liveAtelier: null });
      expect(repo.getLatestPlan(db)).toBeNull();
      expect(repo.listUnseenNudges(db)).toHaveLength(1);
    } finally { runtime.stop(); db.close(); }
  });

  it('discards a pre-pause response after a quick resume and starts a fresh wake', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-14T12:00:00.000Z'));
    const response = deferred<BrainResult<WakeResponse>>();
    const brain = new SteadyBrain();
    const wake = vi.spyOn(brain, 'wake').mockReturnValueOnce(response.promise);
    const { runtime, db } = makeRuntime({}, brain);
    try {
      repo.saveCreature(db, validIdentity());
      runtime.start();
      await flush(1);
      expect(wake).toHaveBeenCalledTimes(1);
      runtime.setPaused(true);
      runtime.setPaused(false);
      response.resolve({ data: { mood: 'bright', thought: 'Old work.', plan: [{ type: 'idle', duration: 10 }],
        journal: { title: 'Old work', body: 'This was in flight when paused.' } }, usage: { inputTokens: 0, outputTokens: 0 } });
      await flush(2);
      expect(wake).toHaveBeenCalledTimes(2);
      expect(repo.getLatestPlan(db)?.trigger).toBe('resume');
      expect(runtime.getSnapshot().journal).toHaveLength(0);
    } finally { runtime.stop(); db.close(); }
  });

  it('observes every ripple up to wake assembly in one batch and consumes it only on commit', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-14T12:00:00.000Z'));
    const response = deferred<BrainResult<WakeResponse>>();
    const wake = vi.fn((_input: WakeInput, _prompts: BrainPrompts) => response.promise);
    const brain = new SteadyBrain();
    const { runtime, db } = makeRuntime({}, {
      mode: 'mock', model: 'deferred', genesis: brain.genesis, reflect: brain.reflect.bind(brain), wake,
    });
    try {
      repo.saveCreature(db, validIdentity());
      for (let i = 0; i < 12; i++) runtime.sendNudge({ kind: 'ripple', actorKey: `ripple-${i}` });
      for (let i = 0; i < 10; i++) repo.addNudge(db, { kind: 'chime', actorKey: `chime-${i}`, visitorName: null });
      runtime.start();
      await flush();
      expect(wake).toHaveBeenCalledTimes(1);
      expect(wake.mock.calls[0][1].user).toContain(`${NUDGE_META.ripple.description} (12 together)`);
      expect(wake.mock.calls[0][1].user).toContain(`${NUDGE_META.chime.description} (8 together)`);
      expect(repo.listUnseenNudges(db, 100)).toHaveLength(22);
      const late = runtime.sendNudge({ kind: 'ripple', actorKey: 'same-instant-late' });
      response.resolve({ data: { mood: 'quiet', thought: 'Ripples.', plan: [{ type: 'idle', duration: 10 }] },
        usage: { inputTokens: 0, outputTokens: 0 } });
      await flush(1);
      const unseen = repo.listUnseenNudges(db, 100);
      expect(unseen.filter(nudge => nudge.kind === 'ripple').map(nudge => nudge.id)).toEqual([late.id]);
      expect(unseen.filter(nudge => nudge.kind === 'chime')).toHaveLength(2);
      await flush(10_000);
      expect(wake.mock.calls[1][1].user).toContain(NUDGE_META.ripple.description);
      expect(wake.mock.calls[1][1].user).not.toContain(`${NUDGE_META.ripple.description} (`);
      expect(repo.listUnseenNudges(db)).toHaveLength(0);
    } finally { runtime.stop(); db.close(); }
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

describe('nudge correlation and pause gates', () => {
  const visitInput = () => ({
    role: 'host' as const, peerName: 'Moss', peerHandle: 'moss', peerSpecies: 'moth',
    relationship: 'acquaintance', history: [], turnNumber: 1, maxTurns: 4,
  });

  function visitBrain(mode: 'live' | 'mock', visitTurn: Brain['visitTurn']): Brain {
    const steady = new SteadyBrain();
    return {
      mode, model: 'visit-test',
      genesis: () => steady.genesis(),
      wake: (input, prompts) => steady.wake(input, prompts),
      reflect: () => steady.reflect(),
      visitTurn,
    };
  }

  it('echoes a valid nudge requestId on the response and broadcast without persisting it', () => {
    const { runtime, db, hub } = makeRuntime();
    const messages: ServerMessage[] = [];
    hub.add({ readyState: 1, send: (data) => messages.push(JSON.parse(data)) });
    try {
      repo.saveCreature(db, validIdentity());
      const nudge = runtime.sendNudge({ kind: 'chime', actorKey: 'a', requestId: 'tap_1-A' });
      expect(nudge.requestId).toBe('tap_1-A');
      expect(messages.find((m) => m.type === 'nudge')).toMatchObject({ data: { id: nudge.id, requestId: 'tap_1-A' } });
      expect(repo.listUnseenNudges(db)[0]).not.toHaveProperty('requestId');
      const ignored = runtime.sendNudge({ kind: 'chime', actorKey: 'b', requestId: 'not valid!' });
      expect(ignored).not.toHaveProperty('requestId');
    } finally { runtime.stop(); db.close(); }
  });

  it('refuses to start a visit turn while paused', async () => {
    const visitTurn = vi.fn();
    const { runtime, db } = makeRuntime({}, visitBrain('mock', visitTurn), { paused: true });
    try {
      repo.saveCreature(db, validIdentity());
      await expect(runtime.generateVisitTurn(visitInput())).rejects.toMatchObject({ status: 409 });
      expect(visitTurn).not.toHaveBeenCalled();
    } finally { runtime.stop(); db.close(); }
  });

  it('records usage but discards a visit turn that finishes after a pause', async () => {
    const pending = deferred<BrainResult<VisitTurnResult>>();
    const { runtime, db } = makeRuntime({}, visitBrain('live', () => pending.promise));
    try {
      repo.saveCreature(db, validIdentity());
      repo.setMood(db, 'calm');
      const turn = runtime.generateVisitTurn(visitInput());
      runtime.setPaused(true);
      pending.resolve({ data: { reply: 'Hello', mood: 'giddy', goodbye: false }, usage: { inputTokens: 7, outputTokens: 3 } });
      await expect(turn).rejects.toMatchObject({ status: 409 });
      expect(repo.getMood(db)).toBe('calm');
      expect(db.prepare("SELECT * FROM usage WHERE kind = 'visit'").all()).toHaveLength(1);
    } finally { runtime.stop(); db.close(); }
  });

  it('does not queue a follow-on wake when genesis lands while paused', async () => {
    vi.useFakeTimers();
    const brain = new SteadyBrain();
    const { runtime, db } = makeRuntime({}, brain);
    try {
      runtime.start();
      runtime.setPaused(true);
      await flush(60_000);
      expect(repo.getCreature(db)).not.toBeNull();
      expect(brain.wakeCalls).toBe(0);
      runtime.setPaused(false);
      await flush(1_000);
      expect(brain.wakeCalls).toBe(1);
    } finally { runtime.stop(); db.close(); }
  });
});
