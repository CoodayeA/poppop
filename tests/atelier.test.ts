import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { openMemoryDb } from '../src/server/db';
import * as repo from '../src/server/repo';
import { injectCreationHeartbeat, validateCreation, validateObjectCreation, validateWebCreation } from '../src/server/atelier';
import { getGrowthInfo, normalizeSkills, awardSkills, stageForXp } from '../src/server/growth';
import type { Brain, BrainPrompts, CoreProposalBuildInput, ReflectionInput, WakeInput } from '../src/server/brain/types';
import type { Identity, ReflectionResponse, WakeResponse } from '../src/shared/types';
import { MAX_OBJECT_SHAPES, xpForLevel } from '../src/shared/catalog';
import { FALLBACK_IDENTITY } from '../src/server/brain/fallback';
import { buildApp } from '../src/server/server';
import { makeRuntime, testConfig, validIdentity } from './helpers';
import { AtelierRunner } from '../src/server/runners/atelier-runner';
import type { BudgetCheck, BudgetGuard, BudgetReason } from '../src/server/budget';
import type { LiveAtelierState } from '../src/shared/types';

const html = '<!doctype html><html lang="en"><body><h1>Hello</h1><script>document.title="hi"</script></body></html>';

const objectSpec = {
  shapes: [
    { type: 'box', position: [0, 0.5, 0], scale: [1, 1, 1], color: '#ffcc00' },
    { type: 'sphere', position: [0, 1.4, 0], scale: [0.8, 0.8, 0.8], color: '#223344', animation: 'bob', speed: 1 },
  ],
  light: { color: '#ffaa55', intensity: 2, distance: 6, position: [0, 2, 0] },
};

describe('atelier validation', () => {
  it('extracts a clean HTML document from fences and chatter', () => {
    const result = validateWebCreation(`Here you go:\n\`\`\`html\n${html}\n\`\`\`\n`);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.startsWith('<!doctype html>')).toBe(true);
    expect(result.data.endsWith('</html>')).toBe(true);
  });

  it('rejects documents that are not complete HTML', () => {
    expect(validateWebCreation('not html at all').ok).toBe(false);
    expect(validateWebCreation('<!doctype html><html><body>cut off').ok).toBe(false);
    expect(validateCreation('web', '<div>hello</div>').ok).toBe(false);
  });

  it('validates and normalises object JSON', () => {
    const result = validateObjectCreation(JSON.stringify(objectSpec));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(JSON.parse(result.data)).toMatchObject({ shapes: expect.any(Array) });
  });

  it('injects a heartbeat script before </body> exactly once', () => {
    const injected = injectCreationHeartbeat(html);
    expect(injected).toContain('poppopCreation');
    expect(injected.indexOf('poppopCreation')).toBeLessThan(injected.toLowerCase().indexOf('</body>'));
    expect(injectCreationHeartbeat(injected)).toBe(injected);
    const noBody = injectCreationHeartbeat('<!doctype html><html><head></head></html>');
    expect(noBody.trim().endsWith('</html>')).toBe(true);
    expect(noBody).toContain('poppopCreation');
  });

  it('validates GLB mesh data and rejects non-GLB payloads', () => {
    const glb = Buffer.concat([Buffer.from('glTF'), Buffer.from([2, 0, 0, 0]), Buffer.alloc(16)]);
    const ok = validateCreation('mesh', glb.toString('base64'));
    expect(ok.ok).toBe(true);
    expect(validateCreation('mesh', Buffer.from('not a glb at all....').toString('base64')).ok).toBe(false);
    expect(validateCreation('mesh', '!!!not-base64!!!').ok).toBe(false);
  });

  it('rejects invalid object specs', () => {
    expect(validateObjectCreation('{"shapes": []}').ok).toBe(false);
    expect(validateObjectCreation('{bad json').ok).toBe(false);
    expect(validateObjectCreation(JSON.stringify({ shapes: [{ type: 'pyramid', position: [0, 0, 0], scale: [1, 1, 1], color: '#ffffff' }] })).ok).toBe(false);
  });

  describe('object salvage', () => {
    const box = { type: 'box', position: [0, 0.5, 0], scale: [1, 1, 1], color: '#ffcc00' };
    const salvage = (value: unknown) => {
      const result = validateObjectCreation(JSON.stringify(value));
      if (!result.ok) throw new Error(result.error);
      return result;
    };
    let warn: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
      warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    });
    afterEach(() => {
      warn.mockRestore();
    });

    it('passes valid specs through unchanged without warning', () => {
      const result = salvage(objectSpec);
      expect(JSON.parse(result.data)).toEqual(objectSpec);
      expect(warn).not.toHaveBeenCalled();
    });

    it('clamps scales, defaults missing scale/position, and coerces numeric strings', () => {
      const result = salvage({
        shapes: [
          { ...box, scale: [0.01, 0, 50] },
          { type: 'sphere', color: '#ffffff' },
          { type: 'cone', position: ['1.5', '2', '-30'], scale: ['0.5', 'x', 2], color: '#ffffff' },
        ],
      });
      const [a, b, c] = result.spec.shapes;
      expect(a?.scale).toEqual([0.05, 0.05, 20]);
      expect(b?.position).toEqual([0, 0, 0]);
      expect(b?.scale).toEqual([1, 1, 1]);
      expect(c?.position).toEqual([1.5, 2, -24]);
      expect(c?.scale).toEqual([0.5, 1, 2]);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0]?.[0]).toBe('[poppop] atelier object salvaged:');
    });

    it('drops unknown shape types, maps aliases, and rejects all-unknown specs', () => {
      const result = salvage({ shapes: [box, { ...box, type: 'pyramid' }, { ...box, type: ' Cube ' }, { ...box, type: 'ball' }] });
      expect(result.spec.shapes.map((shape) => shape.type)).toEqual(['box', 'box', 'sphere']);
      expect(warn).toHaveBeenCalledTimes(1);

      const rejected = validateObjectCreation(JSON.stringify({ shapes: [{ ...box, type: 'pyramid' }, { ...box, type: 'blob' }] }));
      expect(rejected.ok).toBe(false);
      if (!rejected.ok) expect(rejected.error).toContain('did not match the object schema');
    });

    it('caps shapes at the maximum instead of rejecting', () => {
      const result = salvage({ shapes: Array.from({ length: MAX_OBJECT_SHAPES + 5 }, () => box) });
      expect(result.spec.shapes).toHaveLength(MAX_OBJECT_SHAPES);
    });

    it('repairs colours and lights', () => {
      const result = salvage({
        shapes: [
          { ...box, color: 'red', emissive: 'glowy' },
          { ...box, color: '#AbC', emissive: '#fff', rotation: [0, 9, -9] },
        ],
        light: { color: 'nope', intensity: 99, distance: 'far', position: [0, 99, 0] },
        lights: [{ color: '#fff', intensity: '2', position: [0, 2, 0] }, { color: '#ffffff' }, 'lamp'],
      });
      const [a, b] = result.spec.shapes;
      expect(a?.color).toBe('#c98a3c');
      expect(a && 'emissive' in a).toBe(false);
      expect(b?.color).toBe('#AAbbCC');
      expect(b?.emissive).toBe('#ffffff');
      expect(b?.rotation).toEqual([0, 6.5, -6.5]);
      expect(result.spec.light).toEqual({ color: '#c98a3c', intensity: 15, position: [0, 36, 0] });
      expect(result.spec.lights).toEqual([{ color: '#ffffff', intensity: 2, position: [0, 2, 0] }]);
      expect(warn).toHaveBeenCalledTimes(1);
    });

    it('drops malformed traits, parts, and collider blocks but keeps the spec', () => {
      const result = salvage({
        shapes: [box],
        traits: [{ type: 'teleporter' }],
        parts: 'pouch',
        collider: { type: 'sphere', radius: 99 },
      });
      expect(result.spec.shapes).toHaveLength(1);
      expect(result.traits).toBeUndefined();
      expect(result.parts).toBeUndefined();
      expect(result.collider).toBeUndefined();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0]?.[1]).toMatchObject({ dropped_blocks: 'traits,parts,collider' });
    });
  });
});

describe('creations repository', () => {
  it('creates, versions, revises, lists and soft-deletes creations', () => {
    const db = openMemoryDb();
    const first = repo.createCreationRecord(db, {
      kind: 'web',
      title: 'A window',
      description: 'A little thing to look at.',
      accent: '#c98a3c',
      anchor: { place: 'garden', offsetX: 1, offsetZ: 2 },
      data: html,
      note: 'first idea',
    });
    expect(first.version).toBe(1);
    expect(repo.listPublicCreations(db)).toHaveLength(1);
    expect(repo.toPublicCreation(first).renderUrl).toBe('/api/creations/1/render');

    const revised = repo.updateCreationRecord(db, first.id, {
      title: 'A better window',
      description: 'Still a little thing.',
      accent: '#c98a3c',
      anchor: { place: 'garden', offsetX: 1, offsetZ: 2 },
      data: html.replace('Hello', 'Hello again'),
      note: 'second pass',
    });
    expect(revised?.version).toBe(2);
    expect(repo.listCreationVersions(db, first.id)).toHaveLength(2);

    const object = repo.createCreationRecord(db, {
      kind: 'object',
      title: 'A beacon',
      description: 'It glows.',
      accent: '#f1c46b',
      anchor: { place: 'pond', offsetX: 0, offsetZ: 0 },
      data: JSON.stringify(objectSpec),
    });
    expect(repo.toPublicCreation(object).spec?.shapes).toHaveLength(2);

    repo.deleteCreationRecord(db, first.id);
    expect(repo.listPublicCreations(db)).toHaveLength(1);
    expect(repo.getCreationRecord(db, first.id)?.status).toBe('deleted');
    db.close();
  });

  it('stores and reads library entries', () => {
    const db = openMemoryDb();
    const entry = repo.addLibraryEntry(db, {
      kind: 'search',
      title: 'Fireflies',
      url: 'https://example.com/fireflies',
      summary: 'They glow because of luciferin.',
      content: 'Longer page content about bioluminescence.',
      query: 'why do fireflies glow',
    });
    expect(entry.title).toBe('Fireflies');
    const entries = repo.listPublicLibrary(db);
    expect(entries).toHaveLength(1);
    expect(entries[0].contentExcerpt).toContain('Longer page content');
    db.close();
  });
});

describe('growth', () => {
  it('moves through life stages as experience accumulates', () => {
    expect(stageForXp(0).stage).toBe('hatchling');
    expect(stageForXp(xpForLevel(4)).stage).toBe('fledgling');
    expect(stageForXp(xpForLevel(10)).stage).toBe('young');
    expect(stageForXp(xpForLevel(24)).stage).toBe('elder');
    expect(stageForXp(xpForLevel(42)).stage).toBe('worldheart');
    expect(stageForXp(xpForLevel(50) + 1000).nextLabel).toBeNull();
  });

  it('awards skills and reports the transition into a new stage', () => {
    const db = openMemoryDb();
    const creature = repo.saveCreature(db, FALLBACK_IDENTITY);
    const events: { kind: string; summary: string }[] = [];
    const first = awardSkills(db, creature, { noticing: 50, expression: 50, making: 50 }, new Date().toISOString(), events);
    expect(first.stage).toBe('fledgling');
    expect(events.some((event) => event.kind === 'growth')).toBe(true);
    const info = getGrowthInfo(db)!;
    expect(info.xp).toBe(150);
    expect(info.level).toBe(4);
    expect(info.skills.find((skill) => skill.id === 'noticing')?.xp).toBe(50);
    expect(normalizeSkills({ noticing: 5 }).making).toBe(0);
    expect(info.stageLabel).toBe('Fledgling');
    db.close();
  });
});

class AtelierBrain implements Brain {
  readonly mode: Brain['mode'] = 'mock';
  readonly model = 'atelier-test';
  calls = 0;
  async genesis(): Promise<{ data: Identity; usage: { inputTokens: number; outputTokens: number } }> {
    return { data: { ...FALLBACK_IDENTITY }, usage: { inputTokens: 0, outputTokens: 0 } };
  }
  async wake(_input: WakeInput, _prompts: BrainPrompts): Promise<{ data: WakeResponse; usage: { inputTokens: number; outputTokens: number } }> {
    this.calls += 1;
    return {
      data: {
        mood: 'inspired',
        thought: 'I have an idea for the garden.',
        plan: [{ type: 'idle', duration: 10 }],
        atelier: {
          action: 'create',
          kind: 'web',
          title: 'A tiny firefly window',
          idea: 'A small glowing window that answers a touch with light.',
          place: 'garden',
          offset_x: 1.5,
          offset_z: 0.5,
          accent: '#f1c46b',
        },
        research: { question: 'Why do fireflies glow?', query: 'why do fireflies glow bioluminescence' },
        core_proposal: {
          title: 'A small core change',
          idea: 'Add a little comment to the catalog.',
          file: 'src/shared/catalog.ts',
        },
      },
      usage: { inputTokens: 1, outputTokens: 1 },
    };
  }
  async reflect(_input: ReflectionInput, _prompts: BrainPrompts): Promise<{ data: ReflectionResponse; usage: { inputTokens: number; outputTokens: number } }> {
    return { data: { beliefs: [], self_story: 'still becoming' }, usage: { inputTokens: 0, outputTokens: 0 } };
  }
  async proposeCore(input: CoreProposalBuildInput): Promise<{ data: { title: string; summary: string; file: string; content: string }; usage: { inputTokens: number; outputTokens: number } }> {
    const target = input.source.find((file) => file.path === 'src/shared/catalog.ts') ?? input.source[0];
    return {
      data: {
        title: 'Mock core change',
        summary: 'Adds a harmless comment to the catalog.',
        file: target.path,
        content: `${target.content}\n// mock proposed change\n`,
      },
      usage: { inputTokens: 2, outputTokens: 2 },
    };
  }
  async streamBuild(input: { title: string }, onDelta: (delta: string) => void): Promise<{ data: string; usage: { inputTokens: number; outputTokens: number } }> {
    const content = html.replace('Hello', input.title);
    for (let i = 0; i < content.length; i += 40) {
      onDelta(content.slice(i, i + 40));
      await Promise.resolve();
    }
    return { data: content, usage: { inputTokens: 5, outputTokens: 5 } };
  }
}

/** Mirrors LiveBrain: streamBuild is a prototype method that reads `this.llm`. */
class ReceiverBrain extends AtelierBrain {
  private readonly llm = { greeting: 'Hello' };
  override async streamBuild(
    input: { title: string },
    onDelta: (delta: string) => void,
  ): Promise<{ data: string; usage: { inputTokens: number; outputTokens: number } }> {
    const content = html.replace('Hello', `${this.llm.greeting} ${input.title}`);
    onDelta(content);
    return { data: content, usage: { inputTokens: 1, outputTokens: 1 } };
  }
}

const flush = async (ms = 0) => {
  await vi.advanceTimersByTimeAsync(ms);
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
};

describe('runtime atelier integration', () => {
  afterEach(() => vi.useRealTimers());

  it('builds a creation and stores research after a wake', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-14T12:00:00.000Z'));
    const brain = new AtelierBrain();
    const { runtime, db } = makeRuntime({ worldTz: 'UTC', proposalsEnabled: true }, brain, { testEpochFloor: 4 });
    try {
      runtime.start();
      await flush(20);
      await flush(50);
      const snapshot = runtime.getSnapshot();
      expect(snapshot.liveAtelier?.status).toBe('done');
      expect(snapshot.creations).toHaveLength(1);
      expect(snapshot.creations[0].title).toBe('A tiny firefly window');
      expect(snapshot.creations[0].renderUrl).toBe('/api/creations/1/render');
      expect('library' in snapshot).toBe(false);
      expect(runtime.getLibrary().length).toBeGreaterThan(0);
      expect(snapshot.growth?.xp).toBeGreaterThan(0);
      expect(snapshot.proposals).toHaveLength(1);
      expect(snapshot.proposals[0].status).toBe('ready');
      expect(snapshot.proposals[0].testStatus).toBe('not_run');
      expect(snapshot.proposals[0].filePath).toBe('src/shared/catalog.ts');
      expect(snapshot.proposals[0].diff).toContain('mock proposed change');
      const events = repo.listRecentEvents(db, 50).map((event) => event.kind);
      expect(events).toContain('atelier');
      expect(events).toContain('research');
    } finally {
      runtime.stop();
      db.close();
    }
  });

  it('calls streamBuild through the brain receiver', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-14T12:00:00.000Z'));
    const brain = new ReceiverBrain();
    const { runtime, db } = makeRuntime({ worldTz: 'UTC', proposalsEnabled: false }, brain, { testEpochFloor: 4 });
    try {
      runtime.start();
      await flush(20);
      await flush(50);
      const snapshot = runtime.getSnapshot();
      expect(snapshot.liveAtelier?.status).toBe('done');
      expect(snapshot.liveAtelier?.message ?? '').not.toContain('could not finish');
      expect(snapshot.creations).toHaveLength(1);
    } finally {
      runtime.stop();
      db.close();
    }
  });

  it('submits a core proposal to the sandbox and adopts its result', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-14T12:00:00.000Z'));
    const sandboxDir = mkdtempSync(path.join(tmpdir(), 'poppop-sandbox-test-'));
    mkdirSync(path.join(sandboxDir, 'jobs'), { recursive: true });
    mkdirSync(path.join(sandboxDir, 'results'), { recursive: true });
    const brain = new AtelierBrain();
    const { runtime, db } = makeRuntime({ worldTz: 'UTC', proposalsEnabled: true, proposalTestsEnabled: true, sandboxDir }, brain, { testEpochFloor: 4 });
    try {
      runtime.start();
      await flush(20);
      await flush(50);
      const first = runtime.getSnapshot();
      expect(first.proposals).toHaveLength(1);
      expect(first.proposals[0].status).toBe('testing');
      expect(first.proposals[0].testStatus).toBe('running');
      const proposal = first.proposals[0];
      const jobFile = path.join(sandboxDir, 'jobs', `${proposal.id}.json`);
      expect(JSON.parse(readFileSync(jobFile, 'utf8')).filePath).toBe('src/shared/catalog.ts');

      writeFileSync(
        path.join(sandboxDir, 'results', `${proposal.id}.json`),
        JSON.stringify({ id: proposal.id, status: 'passed', output: 'all good', finishedAt: new Date().toISOString() }),
      );
      await vi.advanceTimersByTimeAsync(5_100);
      await flush(0);
      const after = runtime.getSnapshot();
      expect(after.proposals[0].status).toBe('ready');
      expect(after.proposals[0].testStatus).toBe('passed');
      expect(after.proposals[0].testOutput).toBe('all good');
    } finally {
      runtime.stop();
      db.close();
      rmSync(sandboxDir, { recursive: true, force: true });
    }
  });

  it('does not draft core proposals when proposalsEnabled is false', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-14T12:00:00.000Z'));
    const brain = new AtelierBrain();
    const { runtime, db } = makeRuntime({ worldTz: 'UTC', proposalsEnabled: false }, brain, { testEpochFloor: 4 });
    try {
      runtime.start();
      await flush(20);
      await flush(50);
      expect(runtime.getSnapshot().proposals).toHaveLength(0);
    } finally {
      runtime.stop();
      db.close();
    }
  });
});

class LiveAtelierBrain extends AtelierBrain {
  override readonly mode: Brain['mode'] = 'live';
  builds = 0;
  override async streamBuild(
    input: { title: string },
    onDelta: (delta: string) => void,
  ): Promise<{ data: string; usage: { inputTokens: number; outputTokens: number } }> {
    this.builds += 1;
    return super.streamBuild(input, onDelta);
  }
}

/** Budget stub: refuses the first `refusals` checks with a resumeAt `resumeInMs` ahead. */
function scriptedBudget(refusals: number, resumeInMs: number, reason: BudgetReason = 'hourly') {
  let remaining = refusals;
  let pending = 0;
  const stub = {
    checks: 0,
    check(now: Date = new Date()): BudgetCheck {
      stub.checks += 1;
      if (remaining > 0) {
        remaining -= 1;
        return { allowed: false, reason, resumeAt: new Date(now.getTime() + resumeInMs) };
      }
      return { allowed: true };
    },
    beginCall(now: Date = new Date()): boolean {
      if (!stub.check(now).allowed) return false;
      pending += 1;
      return true;
    },
    endCall(): void {
      pending = Math.max(0, pending - 1);
    },
    get pending() {
      return pending;
    },
  };
  return stub;
}

function makeAtelierRunner(budget: ReturnType<typeof scriptedBudget>) {
  const db = openMemoryDb();
  repo.saveCreature(db, validIdentity());
  const brain = new LiveAtelierBrain();
  const states: LiveAtelierState[] = [];
  const logs: unknown[][] = [];
  const usage: string[] = [];
  const runner = new AtelierRunner({
    config: testConfig(),
    db,
    brain,
    budget: budget as unknown as BudgetGuard,
    recordUsage: (kind) => usage.push(kind),
    recordErrorUsage: (kind) => usage.push(`error:${kind}`),
    broadcastSnapshot: () => undefined,
    broadcastAtelier: (state) => states.push({ ...state }),
    captureGaze: async () => undefined,
    log: (...args) => logs.push(args),
    warn: (...args) => logs.push(args),
  });
  return { db, brain, runner, states, logs, usage };
}

const budgetRequest = {
  action: 'create' as const,
  kind: 'web' as const,
  title: 'A patient lantern',
  idea: 'A window that glows once the budget reopens.',
  place: 'garden' as const,
};

describe('atelier budget deferral', () => {
  afterEach(() => vi.useRealTimers());

  it('rests until the budget reopens and then finishes the build', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-14T12:00:00.000Z'));
    const budget = scriptedBudget(1, 1000);
    const { db, brain, runner, states, logs, usage } = makeAtelierRunner(budget);
    try {
      runner.enqueue(budgetRequest);
      await flush(0);
      expect(runner.getLiveState()?.status).toBe('thinking');
      expect(runner.getLiveState()?.message).toContain('resting until the model budget reopens');
      expect(brain.builds).toBe(0);
      expect(usage).toEqual([]);
      const sessionId = runner.getLiveState()?.sessionId;

      // The retry waits at least 5s even though resumeAt is only ~1s away.
      await flush(4000);
      expect(brain.builds).toBe(0);
      await flush(1500);

      expect(runner.getLiveState()?.status).toBe('done');
      expect(runner.getLiveState()?.sessionId).toBe(sessionId);
      expect(brain.builds).toBe(1);
      expect(usage).toEqual(['atelier']);
      expect(budget.pending).toBe(0);
      expect(states.some((state) => state.status === 'error')).toBe(false);
      expect(logs).toEqual([]);
      expect(repo.listCreationRecords(db, { limit: 10 })).toHaveLength(1);
    } finally {
      runner.stop();
      db.close();
    }
  });

  it('gives up with the hourly budget error after two deferrals', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-14T12:00:00.000Z'));
    const budget = scriptedBudget(10, 60_000);
    const { db, brain, runner, logs, usage } = makeAtelierRunner(budget);
    try {
      runner.enqueue(budgetRequest);
      await flush(0);
      for (let i = 0; i < 2; i += 1) {
        expect(runner.getLiveState()?.status).toBe('thinking');
        await flush(61_000);
      }
      expect(budget.checks).toBe(3);
      expect(runner.getLiveState()?.status).toBe('error');
      expect(runner.getLiveState()?.message).toBe('The atelier has no budget left for this hour.');
      expect(logs).toEqual([['atelier:', 'The atelier has no budget left for this hour.']]);
      expect(brain.builds).toBe(0);
      expect(usage).toEqual([]);
      expect(repo.listCreationRecords(db, { limit: 10 })).toHaveLength(0);
      await flush(600_000);
      expect(budget.checks).toBe(3);
    } finally {
      runner.stop();
      db.close();
    }
  });

  it('defers when the reservation races the budget check', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-14T12:00:00.000Z'));
    const budget = scriptedBudget(0, 0);
    const realBegin = budget.beginCall.bind(budget);
    let raced = false;
    budget.beginCall = (now?: Date) => {
      if (!raced) {
        raced = true;
        return false;
      }
      return realBegin(now);
    };
    const { db, brain, runner, logs } = makeAtelierRunner(budget);
    try {
      runner.enqueue(budgetRequest);
      await flush(0);
      expect(runner.getLiveState()?.status).toBe('thinking');
      expect(brain.builds).toBe(0);
      await flush(5500);
      expect(runner.getLiveState()?.status).toBe('done');
      expect(brain.builds).toBe(1);
      expect(logs).toEqual([]);
    } finally {
      runner.stop();
      db.close();
    }
  });

  it('fails fast without retrying when the daily call budget is spent', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-14T12:00:00.000Z'));
    const budget = scriptedBudget(10, 60_000, 'daily-calls');
    const { db, brain, runner, logs, usage } = makeAtelierRunner(budget);
    try {
      runner.enqueue(budgetRequest);
      await flush(0);
      expect(runner.getLiveState()?.status).toBe('error');
      expect(runner.getLiveState()?.message).toBe('The atelier has no budget left today.');
      expect(runner.getLiveState()?.finishedAt).not.toBeNull();
      expect(logs).toEqual([['atelier:', 'The atelier has no budget left today.']]);
      await flush(600_000);
      expect(budget.checks).toBe(1);
      expect(brain.builds).toBe(0);
      expect(usage).toEqual([]);
    } finally {
      runner.stop();
      db.close();
    }
  });

  it('fails fast with the token wording when the daily token budget is spent', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-14T12:00:00.000Z'));
    const budget = scriptedBudget(10, 60_000, 'daily-tokens');
    const { db, runner } = makeAtelierRunner(budget);
    try {
      runner.enqueue(budgetRequest);
      await flush(0);
      expect(runner.getLiveState()?.status).toBe('error');
      expect(runner.getLiveState()?.message).toBe("The atelier has reached today's token budget.");
      await flush(600_000);
      expect(budget.checks).toBe(1);
    } finally {
      runner.stop();
      db.close();
    }
  });

  it('stop() while parked clears the retry and closes the session as failed', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-14T12:00:00.000Z'));
    const budget = scriptedBudget(1, 1000);
    const { db, brain, runner, states, logs } = makeAtelierRunner(budget);
    try {
      runner.enqueue(budgetRequest);
      await flush(0);
      expect(runner.getLiveState()?.status).toBe('thinking');
      const sessionId = runner.getLiveState()?.sessionId;
      runner.stop();
      const live = runner.getLiveState();
      expect(live?.sessionId).toBe(sessionId);
      expect(live?.status).toBe('error');
      expect(live?.finishedAt).not.toBeNull();
      expect(states.at(-1)?.status).toBe('error');
      expect(states.at(-1)?.finishedAt).not.toBeNull();
      expect(logs).toEqual([['atelier:', 'stopped while waiting for the budget window']]);
      await flush(60_000);
      expect(budget.checks).toBe(1);
      expect(brain.builds).toBe(0);
      expect(runner.getLiveState()?.status).toBe('error');
    } finally {
      db.close();
    }
  });
});

describe('creation error reporting', () => {
  it('records a web-window failure once per hour so the creature can revise it', () => {
    const { runtime, db } = makeRuntime();
    try {
      const creation = repo.createCreationRecord(db, {
        kind: 'web',
        title: 'Broken window',
        description: 'A window whose script throws.',
        accent: '#88ccff',
        anchor: { place: 'workshop', offsetX: 0, offsetZ: 0 },
        data: html,
      });

      const first = runtime.reportCreationProblem(creation.id, 'ReferenceError: oops is not defined', '198.51.100.7');
      expect(first.recorded).toBe(true);
      const events = repo.listRecentEvents(db, 10);
      expect(events.some((e) => e.summary.includes('Broken window'))).toBe(true);

      const second = runtime.reportCreationProblem(creation.id, 'oops again', '198.51.100.8');
      expect(second.recorded).toBe(false);
    } finally {
      runtime.stop();
      db.close();
    }
  });
});

describe('mesh creation serving', () => {
  it('serves stored GLB bytes at the mesh endpoint with a versioned etag', async () => {
    const { runtime, db } = makeRuntime();
    const app = await buildApp(runtime);
    try {
      const glb = Buffer.concat([Buffer.from('glTF'), Buffer.from([2, 0, 0, 0]), Buffer.alloc(24, 7)]);
      const creation = repo.createCreationRecord(db, {
        kind: 'mesh',
        title: 'A dragon',
        description: 'Sculpted to order.',
        accent: '#88cc66',
        anchor: { place: 'garden', offsetX: 1, offsetZ: 0 },
        data: glb.toString('base64'),
      });
      const pub = repo.toPublicCreation(creation);
      expect(pub.meshUrl).toBe(`/api/creations/${creation.id}/mesh`);
      expect(pub.renderUrl).toBeNull();

      const res = await app.inject({ method: 'GET', url: pub.meshUrl! });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toContain('model/gltf-binary');
      expect(res.headers.etag).toBe(`"${creation.id}-v1"`);
      expect(Buffer.from(res.rawPayload).subarray(0, 4).toString()).toBe('glTF');
    } finally {
      await app.close();
      runtime.stop();
      db.close();
    }
  });
});
