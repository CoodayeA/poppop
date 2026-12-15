import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { openMemoryDb } from '../src/server/db';
import { Hub } from '../src/server/hub';
import { BudgetGuard } from '../src/server/budget';
import { runResearch, sanitizeHttpUrl } from '../src/server/research';
import { ResearchRunner } from '../src/server/runners/research-runner';
import * as repo from '../src/server/repo';
import { FALLBACK_IDENTITY } from '../src/server/brain/fallback';
import { MockBrain } from '../src/server/brain/mock';
import { testConfig } from './helpers';

const servers: { close: () => Promise<void> }[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((s) => s.close()));
});

describe('research URL sanitization and budget guard', () => {
  it('allows only http and https URLs', () => {
    expect(sanitizeHttpUrl('https://example.com/a?b=1')).toBe('https://example.com/a?b=1');
    expect(sanitizeHttpUrl('http://example.com/path')).toBe('http://example.com/path');
    expect(sanitizeHttpUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeHttpUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(sanitizeHttpUrl('file:///etc/passwd')).toBeNull();
    expect(sanitizeHttpUrl('not a url')).toBeNull();
    expect(sanitizeHttpUrl(null)).toBeNull();
  });

  it('drops dangerous search result URLs from DeepSeek search responses', async () => {
    const api = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          results: [
            { title: 'Safe', url: 'https://example.com/safe', summary: 'safe summary' },
            { title: 'Unsafe', url: 'javascript:alert(1)', summary: 'bad url' },
          ],
        }),
      );
    });
    await new Promise<void>((resolve) => api.listen(0, '127.0.0.1', resolve));
    servers.push({ close: () => new Promise<void>((resolve) => api.close(() => resolve())) });
    const port = (api.address() as AddressInfo).port;
    const config = testConfig({
      brainMode: 'live',
      deepseekApiKey: 'test-key',
      deepseekBaseUrl: `http://127.0.0.1:${port}`,
    });
    const entries = await runResearch(config, { query: 'fireflies' });
    expect(entries).toHaveLength(2);
    expect(entries[0].url).toBe('https://example.com/safe');
    expect(entries[1].url).toBeNull();
  });

  it('skips live API research when budget is exhausted and records usage when allowed', async () => {
    const db = openMemoryDb();
    repo.saveCreature(db, FALLBACK_IDENTITY);
    const config = testConfig({
      brainMode: 'live',
      deepseekApiKey: 'test-key',
      maxCallsPerHour: 1,
    });
    repo.addUsage(db, { kind: 'wake', model: 'm', inputTokens: 10, outputTokens: 10, ts: new Date().toISOString() });
    const budget = new BudgetGuard(db, config);
    const hub = new Hub();
    const brain = new MockBrain();
    Object.defineProperty(brain, 'mode', { value: 'live' });
    const runner = new ResearchRunner({
      config,
      db,
      brain,
      budget,
      recordUsage: (kind, usage, now) =>
        repo.addUsage(db, { kind, model: 'm', ...usage, ts: now.toISOString() }),
      recordErrorUsage: () => {},
      broadcastSnapshot: () => hub.broadcast({ type: 'presence', data: { count: 0 } }),
      broadcastAtelier: () => {},
      captureGaze: async () => {},
      log: () => {},
      warn: () => {},
    });

    runner.enqueue({ query: 'moss' });
    await new Promise((r) => setTimeout(r, 30));
    const events = repo.listRecentEvents(db, 10);
    expect(events.some((e) => e.summary.includes('budget is resting'))).toBe(true);
    expect(repo.listPublicLibrary(db, 10)).toHaveLength(0);
    db.close();
  });
});
