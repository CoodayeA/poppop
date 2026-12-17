import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/server/server';
import { APP_VERSION, CHANGELOG } from '../src/shared/changelog';
import { makeRuntime } from './helpers';
import pkg from '../package.json' with { type: 'json' };

const semverParts = (v: string) => v.split('.').map(Number);
const compareSemver = (a: string, b: string) => {
  const [pa, pb] = [semverParts(a), semverParts(b)];
  for (let i = 0; i < 3; i += 1) if (pa[i] !== pb[i]) return pa[i] - pb[i];
  return 0;
};

describe('changelog', () => {
  it('leads with the current version, newest first, with well-formed entries', () => {
    expect(CHANGELOG.length).toBeGreaterThan(0);
    expect(CHANGELOG[0].version).toBe(APP_VERSION);
    expect(pkg.version).toBe(APP_VERSION);
    for (let i = 1; i < CHANGELOG.length; i += 1) {
      expect(compareSemver(CHANGELOG[i - 1].version, CHANGELOG[i].version)).toBeGreaterThan(0);
      expect(CHANGELOG[i - 1].date >= CHANGELOG[i].date).toBe(true);
    }
    for (const entry of CHANGELOG) {
      expect(entry.version).toMatch(/^\d+\.\d+\.\d+$/);
      expect(entry.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(entry.title.trim()).not.toBe('');
      expect(entry.sections.length).toBeGreaterThan(0);
      for (const section of entry.sections) {
        expect(['Added', 'Improved', 'Fixed']).toContain(section.label);
        expect(section.items.length).toBeGreaterThan(0);
        for (const item of section.items) expect(item.trim()).not.toBe('');
      }
    }
  });
});

describe('GET /api/whats-new', () => {
  it('serves the changelog publicly and agrees with /api/health', async () => {
    const { runtime, db } = makeRuntime();
    const app = await buildApp(runtime);
    try {
      const res = await app.inject({ method: 'GET', url: '/api/whats-new' });
      expect(res.statusCode).toBe(200);
      const body = res.json() as { version: string; entries: { version: string }[] };
      expect(body.version).toBe(APP_VERSION);
      expect(body.entries.length).toBeGreaterThan(0);
      expect(body.entries[0].version).toBe(APP_VERSION);
      expect(body.entries.map((e) => e.version)).toEqual(CHANGELOG.map((e) => e.version));

      const health = await app.inject({ method: 'GET', url: '/api/health' });
      expect(health.statusCode).toBe(200);
      expect(health.json().version).toBe(APP_VERSION);
    } finally {
      await app.close();
      runtime.stop();
      db.close();
    }
  });
});
