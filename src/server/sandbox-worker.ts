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
import { atomicWriteFile } from './fs-utils';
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

function cleanEnv(workdir: string): NodeJS.ProcessEnv {
  const cacheDir = path.join(workdir, '.cache');
  return {
    PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
    HOME: '/tmp',
    NODE_ENV: 'test',
    CI: '1',
    TZ: 'UTC',
    LANG: 'C.UTF-8',
    NO_COLOR: '1',
    FORCE_COLOR: '0',
    VITEST_CACHE_DIR: cacheDir,
    VITE_CACHE_DIR: cacheDir,
  };
}

function run(command: string, args: string[], cwd: string, timeoutMs: number): { ok: boolean; output: string } {
  const result = spawnSync(command, args, {
    cwd,
    env: cleanEnv(cwd),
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
 * typecheck, the existing tests, and the client bundle check. Nothing touches live source or data.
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
    mkdirSync(path.join(workdir, '.cache'), { recursive: true });
    cpSync(path.join(root, 'src'), path.join(workdir, 'src'), { recursive: true });
    cpSync(path.join(root, 'tests'), path.join(workdir, 'tests'), { recursive: true });
    for (const file of ['package.json', 'pnpm-workspace.yaml', 'tsconfig.json', 'vite.config.ts', 'vitest.config.ts', 'index.html']) {
      if (existsSync(path.join(root, file))) cpSync(path.join(root, file), path.join(workdir, file));
    }
    if (existsSync(path.join(root, 'public'))) {
      cpSync(path.join(root, 'public'), path.join(workdir, 'public'), { recursive: true });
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
    if (!tests.ok) {
      result.status = 'failed';
      result.output = `Typecheck passed.\n\nTests failed:\n${tests.output}`.slice(0, 12_000);
      return result;
    }

    const buildOut = path.join(workdir, 'dist-check');
    const build = run(
      process.execPath,
      [path.join(workdir, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', buildOut],
      workdir,
      180_000,
    );
    result.status = build.ok ? 'passed' : 'failed';
    result.output = `Typecheck passed.\n\nTests passed:\n${tests.output}\n\nClient build ${build.ok ? 'passed' : 'failed'}:\n${build.output}`.slice(
      0,
      12_000,
    );
    return result;
  } catch (error) {
    result.status = 'error';
    result.output = `Sandbox error: ${error instanceof Error ? error.message : String(error)}`;
    return result;
  } finally {
    rmSync(workdir, { recursive: true, force: true });
  }
}

function listFiles(dir: string): Set<string> {
  try {
    return new Set(readdirSync(dir));
  } catch {
    return new Set();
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
        const raw = readFileSync(absolute, 'utf8');
        // Delete the job file before running untrusted code so it cannot be replayed or inspected.
        rmSync(absolute, { force: true });
        const job = JSON.parse(raw) as SandboxJob;
        if (typeof job.id !== 'number' || typeof job.filePath !== 'string' || typeof job.content !== 'string') {
          continue;
        }
        const beforeResults = listFiles(resultsDir);
        console.log('[sandbox] running proposal', job.id);
        const result = runProposalJob(job);
        // Sweep any files created in resultsDir by untrusted code during the run.
        for (const afterName of listFiles(resultsDir)) {
          if (!beforeResults.has(afterName)) {
            rmSync(path.join(resultsDir, afterName), { recursive: true, force: true });
          }
        }
        atomicWriteFile(path.join(resultsDir, `${job.id}.json`), JSON.stringify(result, null, 2));
        console.log('[sandbox] proposal', job.id, result.status);
      } catch (error) {
        console.warn('[sandbox] job failed:', errorMessage(error));
        rmSync(absolute, { force: true });
      }
    }
    await sleep(1_000);
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  void main();
}
