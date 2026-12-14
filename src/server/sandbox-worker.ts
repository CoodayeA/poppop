import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { normalizeProposalPath } from './proposal';

interface SandboxJob {
  id: number;
  filePath: string;
  content: string;
  submittedAt?: string;
}

interface SandboxResult {
  id: number;
  status: 'passed' | 'failed' | 'error';
  output: string;
  finishedAt: string;
}

const root = process.cwd();
const sandboxDir = process.env.SANDBOX_DIR?.trim() || path.join(root, 'data', 'sandbox');

function cleanEnv(): NodeJS.ProcessEnv {
  return {
    PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
    HOME: '/tmp',
    NODE_ENV: 'test',
    CI: '1',
    TZ: 'UTC',
    LANG: 'C.UTF-8',
    NO_COLOR: '1',
    FORCE_COLOR: '0',
  };
}

function run(command: string, args: string[], cwd: string, timeoutMs: number): { ok: boolean; output: string } {
  const result = spawnSync(command, args, {
    cwd,
    env: cleanEnv(),
    timeout: timeoutMs,
    encoding: 'utf8',
    maxBuffer: 20 * 1024 * 1024,
  });
  const output = [result.stdout, result.stderr].filter(Boolean).join('\n').trim();
  if (result.error) {
    return { ok: false, output: `${output}\n${result.error.message}`.trim() };
  }
  return { ok: result.status === 0, output: output || `exit status ${result.status}` };
}

/**
 * Applies one proposed full-file replacement to a throwaway copy of the source and runs
 * typecheck + the existing tests. Nothing in this process touches the live source or data.
 */
export function runProposalJob(job: SandboxJob): SandboxResult {
  const filePath = normalizeProposalPath(job.filePath);
  const result: SandboxResult = {
    id: job.id,
    status: 'error',
    output: '',
    finishedAt: new Date().toISOString(),
  };
  if (!filePath) {
    result.output = 'Rejected: the proposed path is not a file under src/.';
    return result;
  }
  const workdir = path.join(os.tmpdir(), `poppop-proposal-${job.id}-${process.pid}-${Date.now()}`);
  try {
    mkdirSync(workdir, { recursive: true });
    cpSync(path.join(root, 'src'), path.join(workdir, 'src'), { recursive: true });
    cpSync(path.join(root, 'tests'), path.join(workdir, 'tests'), { recursive: true });
    for (const file of ['package.json', 'pnpm-workspace.yaml', 'tsconfig.json', 'vitest.config.ts']) {
      if (existsSync(path.join(root, file))) cpSync(path.join(root, file), path.join(workdir, file));
    }
    symlinkSync(path.join(root, 'node_modules'), path.join(workdir, 'node_modules'), 'dir');
    writeFileSync(path.join(workdir, filePath), job.content, 'utf8');

    const tsc = run(
      process.execPath,
      [path.join(workdir, 'node_modules/typescript/bin/tsc'), '--noEmit', '-p', 'tsconfig.json'],
      workdir,
      180_000,
    );
    if (!tsc.ok) {
      result.status = 'failed';
      result.output = `Typecheck failed:\n${tsc.output}`.slice(0, 12_000);
      return result;
    }
    const tests = run(
      process.execPath,
      [path.join(workdir, 'node_modules/vitest/vitest.mjs'), 'run'],
      workdir,
      240_000,
    );
    result.status = tests.ok ? 'passed' : 'failed';
    result.output = `Typecheck passed.\n\nTests ${tests.ok ? 'passed' : 'failed'}:\n${tests.output}`.slice(0, 12_000);
    return result;
  } catch (error) {
    result.status = 'error';
    result.output = `Sandbox error: ${error instanceof Error ? error.message : String(error)}`;
    return result;
  } finally {
    rmSync(workdir, { recursive: true, force: true });
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main(): Promise<void> {
  const jobsDir = path.join(sandboxDir, 'jobs');
  const resultsDir = path.join(sandboxDir, 'results');
  mkdirSync(jobsDir, { recursive: true });
  mkdirSync(resultsDir, { recursive: true });
  console.log('[sandbox] listening in', sandboxDir);
  for (;;) {
    let names: string[] = [];
    try {
      names = readdirSync(jobsDir).filter((name) => name.endsWith('.json')).sort();
    } catch {
      // Ignore transient directory errors.
    }
    for (const name of names) {
      const absolute = path.join(jobsDir, name);
      try {
        const job = JSON.parse(readFileSync(absolute, 'utf8')) as SandboxJob;
        if (typeof job.id !== 'number' || typeof job.filePath !== 'string' || typeof job.content !== 'string') {
          rmSync(absolute, { force: true });
          continue;
        }
        console.log('[sandbox] running proposal', job.id);
        const result = runProposalJob(job);
        writeFileSync(path.join(resultsDir, `${job.id}.json`), JSON.stringify(result, null, 2));
        rmSync(absolute, { force: true });
        console.log('[sandbox] proposal', job.id, result.status);
      } catch (error) {
        console.warn('[sandbox] job failed:', error instanceof Error ? error.message : String(error));
        // Keep malformed jobs from blocking the queue forever.
        rmSync(absolute, { force: true });
      }
    }
    await sleep(1_000);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  void main();
}
