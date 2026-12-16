import { transactional } from '../db';
import * as repo from '../repo';
import { errorMessage } from '../brain/errors';
import { awardSkills } from '../growth';
import { runResearch } from '../research';
import type { ResearchRequest } from '../../shared/types';
import type { RunnerDeps } from './types';

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export class ResearchRunner {
  private queue: ResearchRequest[] = [];
  private running = false;

  constructor(private readonly deps: RunnerDeps) {}

  enqueue(request: ResearchRequest): void {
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

  private async process(request: ResearchRequest): Promise<void> {
    const creature = repo.getCreature(this.deps.db);
    if (!creature) return;

    const usesRemoteApi = Boolean((request.query ?? request.question ?? '').trim() || request.url);
    if (
      this.deps.brain.mode === 'live' &&
      usesRemoteApi &&
      this.deps.config.deepseekBaseUrl !== 'https://api.deepseek.com' &&
      !this.deps.config.deepseekBaseUrl.includes('127.0.0.1') &&
      !this.deps.config.deepseekBaseUrl.includes('localhost')
    ) {
      // Non-DeepSeek OpenAI-compatible providers do not expose /v1/tools/{search,fetch}.
      if (!request.source) return;
      request = { source: request.source };
    }
    if (this.deps.brain.mode === 'live' && usesRemoteApi && !this.deps.budget.check(new Date()).allowed) {
      repo.addEvent(this.deps.db, {
        kind: 'research',
        summary: 'Skipped reading for now because the hourly or daily budget is resting.',
        source: 'tools',
        ts: new Date().toISOString(),
      });
      this.deps.broadcastSnapshot();
      return;
    }

    const researchReserved =
      this.deps.brain.mode === 'live' && usesRemoteApi ? this.deps.budget.beginCall() : false;
    if (this.deps.brain.mode === 'live' && usesRemoteApi && !researchReserved) {
      repo.addEvent(this.deps.db, {
        kind: 'research',
        summary: 'Skipped reading for now because the hourly or daily budget is resting.',
        source: 'tools',
        ts: new Date().toISOString(),
      });
      this.deps.broadcastSnapshot();
      return;
    }

    try {
      const entries = await runResearch(this.deps.config, request);
      const finishedAt = new Date();
      if (this.deps.brain.mode === 'live' && usesRemoteApi) {
        // Estimate tool call footprint against BudgetGuard so search/fetch cannot bypass call caps.
        const estimatedChars = entries.reduce((sum, e) => sum + e.summary.length + e.content.length, 0);
        this.deps.recordUsage(
          'research',
          { inputTokens: 150, outputTokens: Math.max(100, Math.ceil(estimatedChars / 4)) },
          finishedAt,
        );
      }
      if (entries.length === 0) return;

      const ts = finishedAt.toISOString();
      transactional(this.deps.db, () => {
        const events: { kind: string; summary: string; data?: unknown }[] = [];
        for (const entry of entries) {
          const saved = repo.addLibraryEntry(this.deps.db, {
            kind: entry.kind,
            title: entry.title,
            url: entry.url,
            summary: entry.summary,
            content: entry.content,
            query: entry.query,
            sourcePath: entry.sourcePath,
            ts,
          });
          events.push({
            kind: 'research',
            summary: `Read ${entry.kind === 'search' ? 'search results' : entry.kind === 'page' ? 'a page' : 'a file'} about "${truncate(entry.title, 80)}".`,
            data: { libraryId: saved.id, kind: entry.kind },
          });
        }
        awardSkills(this.deps.db, creature, { learning: Math.min(6, entries.length * 2) }, ts, events);
        for (const event of events) {
          repo.addEvent(this.deps.db, { ...event, source: 'tools', ts });
        }
      });
      this.deps.broadcastSnapshot();
    } catch (error) {
      const message = errorMessage(error);
      this.deps.warn('research failed:', message);
      if (this.deps.brain.mode === 'live' && usesRemoteApi) {
        this.deps.recordUsage('research', { inputTokens: 100, outputTokens: 0 }, new Date());
      }
      repo.addEvent(this.deps.db, {
        kind: 'research',
        summary: `An attempt to read failed: ${truncate(message, 200)}`,
        source: 'tools',
        ts: new Date().toISOString(),
      });
      this.deps.broadcastSnapshot();
    } finally {
      if (researchReserved) this.deps.budget.endCall();
    }
  }
}
