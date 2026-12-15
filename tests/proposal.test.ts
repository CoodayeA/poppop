import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BrainValidationError } from '../src/server/brain/errors';
import { FALLBACK_IDENTITY } from '../src/server/brain/fallback';
import type { Brain, BrainPrompts, CoreProposalBuildInput, ReflectionInput, WakeInput } from '../src/server/brain/types';
import { atomicWriteFile } from '../src/server/fs-utils';
import {
  buildCoreProposalPrompts,
  MAX_PROPOSAL_CONTEXT_BYTES,
  MAX_PROPOSAL_TARGET_BYTES,
  normalizeProposalPath,
  selectProposalContext,
  type SourceFile,
} from '../src/server/proposal';
import * as repo from '../src/server/repo';
import type { Identity, ReflectionResponse, WakeResponse } from '../src/shared/types';
import { makeRuntime } from './helpers';

const flush = async (ms = 0) => {
  await vi.advanceTimersByTimeAsync(ms);
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
};

describe('core proposal paths and context selection', () => {
  it('only allows existing-looking files under src', () => {
    expect(normalizeProposalPath('src/server/runtime.ts')).toBe('src/server/runtime.ts');
    expect(normalizeProposalPath('./src/client/App.tsx')).toBe('src/client/App.tsx');
    expect(normalizeProposalPath('src\\client\\styles.css')).toBe('src/client/styles.css');
    expect(normalizeProposalPath('tests/atelier.test.ts')).toBeNull();
    expect(normalizeProposalPath('src/../.env')).toBeNull();
    expect(normalizeProposalPath('/src/server/runtime.ts')).toBeNull();
    expect(normalizeProposalPath('src/server/runtime.ts\u0000')).toBeNull();
  });

  it('selects only the target file and direct local imports within the byte cap', () => {
    const files: SourceFile[] = [
      {
        path: 'src/server/small.ts',
        content: "import { helper } from './helper';\nexport const x = helper();\n",
      },
      { path: 'src/server/helper.ts', content: 'export const helper = () => 1;\n' },
      { path: 'src/server/unrelated.ts', content: 'x'.repeat(25_000) },
    ];
    const selection = selectProposalContext(
      { title: 'Update small', idea: 'Change x', file: 'src/server/small.ts' },
      files,
    );
    expect(selection.oversizedTarget).toBeUndefined();
    expect(selection.manifest).toHaveLength(3);
    expect(selection.files.map((f) => f.path)).toEqual(['src/server/small.ts', 'src/server/helper.ts']);
    const total = selection.files.reduce((sum, f) => sum + f.content.length, 0);
    expect(total).toBeLessThanOrEqual(MAX_PROPOSAL_CONTEXT_BYTES);

    const prompts = buildCoreProposalPrompts({
      creatureName: 'Mallow',
      species: 'meadow pip',
      ownerName: 'Alex',
      request: { title: 'Update small', idea: 'Change x', file: 'src/server/small.ts' },
      source: selection.files,
      manifest: selection.manifest,
    });
    expect(prompts.system).toContain('<source_manifest>');
    expect(prompts.system).toContain('Alex');
    expect(prompts.system).not.toContain('x'.repeat(500));
  });

  it('rejects oversized target files cleanly', () => {
    const files: SourceFile[] = [
      { path: 'src/server/huge.ts', content: 'a'.repeat(MAX_PROPOSAL_TARGET_BYTES + 10) },
    ];
    const selection = selectProposalContext(
      { title: 'Huge edit', idea: 'Edit huge', file: 'src/server/huge.ts' },
      files,
    );
    expect(selection.oversizedTarget?.path).toBe('src/server/huge.ts');
    expect(selection.files).toHaveLength(0);
  });

  it('writes files atomically via atomicWriteFile', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'poppop-atomic-'));
    try {
      const target = path.join(dir, 'nested', 'job.json');
      atomicWriteFile(target, '{"ok":true}');
      expect(readFileSync(target, 'utf8')).toBe('{"ok":true}');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

class FailingProposalBrain implements Brain {
  readonly mode = 'live' as const;
  readonly model = 'fake-live';

  async genesis(): Promise<{ data: Identity; usage: { inputTokens: number; outputTokens: number } }> {
    return { data: { ...FALLBACK_IDENTITY }, usage: { inputTokens: 0, outputTokens: 0 } };
  }

  async wake(_input: WakeInput, _prompts: BrainPrompts): Promise<{ data: WakeResponse; usage: { inputTokens: number; outputTokens: number } }> {
    return {
      data: {
        mood: 'curious',
        thought: 'Let me propose a tweak.',
        plan: [{ type: 'idle', duration: 10 }],
        core_proposal: { title: 'Failing change', idea: 'Adjust catalog', file: 'src/shared/catalog.ts' },
      },
      usage: { inputTokens: 100, outputTokens: 50 },
    };
  }

  async reflect(_input: ReflectionInput, _prompts: BrainPrompts): Promise<{ data: ReflectionResponse; usage: { inputTokens: number; outputTokens: number } }> {
    return { data: { beliefs: [], self_story: 'still here' }, usage: { inputTokens: 0, outputTokens: 0 } };
  }

  async proposeCore(_input: CoreProposalBuildInput): Promise<never> {
    throw new BrainValidationError('bad proposal json', { inputTokens: 4321, outputTokens: 987 }, '{}');
  }
}

describe('proposal error budget accounting', () => {
  afterEach(() => vi.useRealTimers());

  it('records token usage in the usage table when a live proposal fails validation', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-14T12:00:00.000Z'));
    const { runtime, db } = makeRuntime(
      { brainMode: 'live', deepseekApiKey: 'test', worldTz: 'UTC', proposalsEnabled: true },
      new FailingProposalBrain(),
    );
    try {
      runtime.start();
      await flush(20);
      await flush(50);
      const usageRows = repo.usageSince(db, '2026-12-14T00:00:00.000Z');
      const proposalUsage = usageRows.find((u) => u.kind === 'proposal');
      expect(proposalUsage).toBeDefined();
      expect(proposalUsage?.inputTokens).toBe(4321);
      expect(proposalUsage?.outputTokens).toBe(987);
      const proposals = repo.listProposalRecords(db, 10);
      expect(proposals[0]?.status).toBe('error');
    } finally {
      runtime.stop();
      db.close();
    }
  });
});
