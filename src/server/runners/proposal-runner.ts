import { readFileSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { createTwoFilesPatch } from 'diff';
import * as repo from '../repo';
import { errorMessage } from '../brain/errors';
import { atomicWriteFile } from '../fs-utils';
import { collectSourceFiles, normalizeProposalPath, selectProposalContext } from '../proposal';
import type { CoreProposalRequest } from '../../shared/types';
import type { RunnerDeps } from './types';

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export class ProposalRunner {
  private queue: CoreProposalRequest[] = [];
  private running = false;

  constructor(private readonly deps: RunnerDeps) {}

  enqueue(request: CoreProposalRequest): void {
    if (!this.deps.config.proposalsEnabled) return;
    this.queue.push(request);
    void this.pump();
  }

  private async pump(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      while (this.queue.length > 0) {
        const request = this.queue.shift();
        if (request) await this.process(request);
      }
    } finally {
      this.running = false;
    }
  }

  private updateProposalError(id: number, message: string): void {
    repo.updateProposalRecord(this.deps.db, id, {
      status: 'error',
      testStatus: 'not_run',
      testOutput: truncate(message, 4000),
    });
    this.deps.broadcastSnapshot();
  }

  private async process(request: CoreProposalRequest): Promise<void> {
    if (!this.deps.config.proposalsEnabled) return;
    const creature = repo.getCreature(this.deps.db);
    if (!creature) return;
    if (!this.deps.brain.proposeCore) return;

    const allSource = collectSourceFiles();
    const created = repo.createProposalRecord(this.deps.db, {
      title: request.title,
      summary: request.idea,
      idea: request.idea,
      filePath: request.file ?? '',
    });
    this.deps.broadcastSnapshot();

    if (this.deps.brain.mode === 'live' && !this.deps.budget.check(new Date()).allowed) {
      this.updateProposalError(created.id, 'The proposal could not be drafted because the model budget is exhausted.');
      return;
    }

    const selection = selectProposalContext(request, allSource);
    if (selection.oversizedTarget) {
      this.updateProposalError(
        created.id,
        `The file "${selection.oversizedTarget.path}" is too large (${selection.oversizedTarget.bytes} bytes) for a safe single-file proposal.`,
      );
      return;
    }
    if (selection.files.length === 0) {
      this.updateProposalError(created.id, 'No suitable source files were available for this proposal.');
      return;
    }

    let draft;
    const proposalReserved = this.deps.brain.mode === 'live' ? this.deps.budget.beginCall() : false;
    if (this.deps.brain.mode === 'live' && !proposalReserved) {
      this.updateProposalError(created.id, 'The proposal could not be drafted because the model budget is exhausted.');
      return;
    }
    try {
      draft = await this.deps.brain.proposeCore({
        creatureName: creature.name,
        species: creature.species,
        ownerName: this.deps.config.ownerName,
        request,
        source: selection.files,
        manifest: selection.manifest,
      });
    } catch (error) {
      this.deps.recordErrorUsage('proposal', error, new Date());
      this.updateProposalError(created.id, `The proposal hand could not finish: ${errorMessage(error)}`);
      return;
    } finally {
      if (proposalReserved) this.deps.budget.endCall();
    }
    if (this.deps.brain.mode === 'live') this.deps.recordUsage('proposal', draft.usage, new Date());

    const filePath = normalizeProposalPath(draft.data.file);
    const base = allSource.find((file) => file.path === filePath);
    if (!filePath || !base) {
      this.updateProposalError(created.id, `The proposed file "${draft.data.file}" is not an existing file under src/.`);
      return;
    }
    if (!draft.data.content.trim() || draft.data.content === base.content) {
      this.updateProposalError(created.id, 'The proposal hand returned no actual change to the file.');
      return;
    }
    if (draft.data.content.length > 160_000) {
      this.updateProposalError(created.id, 'The proposed file is too large to review safely.');
      return;
    }

    const diff = createTwoFilesPatch(filePath, filePath, base.content, draft.data.content, 'current', 'proposed');
    const testing = this.deps.config.proposalTestsEnabled;
    repo.updateProposalRecord(this.deps.db, created.id, {
      title: draft.data.title.slice(0, 120),
      summary: draft.data.summary.slice(0, 1600),
      filePath,
      baseContent: base.content,
      proposedContent: draft.data.content,
      diff,
      status: testing ? 'testing' : 'ready',
      testStatus: testing ? 'running' : 'not_run',
      testOutput: testing
        ? 'Waiting for the isolated test sandbox…'
        : 'Automatic sandbox tests are disabled on this instance.',
    });
    this.deps.broadcastSnapshot();

    if (testing) {
      try {
        const jobPath = path.join(this.deps.config.sandboxDir, 'jobs', `${created.id}.json`);
        atomicWriteFile(
          jobPath,
          JSON.stringify(
            {
              id: created.id,
              filePath,
              content: draft.data.content,
              submittedAt: new Date().toISOString(),
            },
            null,
            2,
          ),
        );
      } catch (error) {
        repo.updateProposalRecord(this.deps.db, created.id, {
          status: 'error',
          testStatus: 'error',
          testOutput: `Could not submit the proposal to the test sandbox: ${errorMessage(error)}`,
        });
        this.deps.broadcastSnapshot();
      }
    }
  }

  pollResults(): void {
    if (!this.deps.config.proposalTestsEnabled) return;
    const resultsDir = path.join(this.deps.config.sandboxDir, 'results');
    let names: string[];
    try {
      names = readdirSync(resultsDir).filter((name) => name.endsWith('.json'));
    } catch {
      return;
    }
    for (const name of names) {
      const absolute = path.join(resultsDir, name);
      try {
        const result = JSON.parse(readFileSync(absolute, 'utf8')) as {
          id?: number;
          status?: string;
          output?: string;
        };
        if (typeof result.id === 'number' && repo.getProposalRecord(this.deps.db, result.id)) {
          const passed = result.status === 'passed';
          repo.updateProposalRecord(this.deps.db, result.id, {
            status: result.status === 'error' ? 'error' : passed ? 'ready' : 'tests_failed',
            testStatus: result.status === 'error' ? 'error' : passed ? 'passed' : 'failed',
            testOutput: (result.output ?? '').slice(0, 8000),
          });
          this.deps.broadcastSnapshot();
        }
        rmSync(absolute, { force: true });
      } catch (error) {
        this.deps.warn('could not read a proposal test result:', errorMessage(error));
      }
    }
  }
}
