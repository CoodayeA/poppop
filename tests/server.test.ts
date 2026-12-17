import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/server/server';
import { makeRuntime } from './helpers';
import * as repo from '../src/server/repo';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

afterEach(() => {
  // no globals to restore; each test closes its own app/runtime
});

describe('HTTP API', () => {
  it('reports health and returns a world snapshot', async () => {
    const { runtime, db } = makeRuntime();
    const app = await buildApp(runtime);
    try {
      const health = await app.inject({ method: 'GET', url: '/api/health' });
      expect(health.statusCode).toBe(200);
      expect(health.json()).toMatchObject({ ok: true, brain: 'mock' });

      const world = await app.inject({ method: 'GET', url: '/api/world' });
      expect(world.statusCode).toBe(200);
      const snapshot = world.json();
      expect(snapshot).toHaveProperty('status');
      expect(snapshot).toHaveProperty('notes');
      expect(Array.isArray(snapshot.notes)).toBe(true);
    } finally {
      await app.close();
      runtime.stop();
      db.close();
    }
  });

  it('serves the library on its own route instead of inside every snapshot', async () => {
    const { runtime, db } = makeRuntime();
    repo.addLibraryEntry(db, {
      kind: 'search',
      title: 'Fireflies',
      url: 'https://example.com/fireflies',
      summary: 'They glow because of luciferin.',
      content: 'Longer page content.',
      query: 'why do fireflies glow',
    });
    const app = await buildApp(runtime);
    try {
      const world = await app.inject({ method: 'GET', url: '/api/world' });
      const snapshot = world.json();
      expect(snapshot.library).toBeUndefined();
      expect(snapshot.eyesEnabled).toBe(false);

      const library = await app.inject({ method: 'GET', url: '/api/library' });
      expect(library.statusCode).toBe(200);
      expect(library.json()).toHaveLength(1);
      expect(library.json()[0].title).toBe('Fireflies');
    } finally {
      await app.close();
      runtime.stop();
      db.close();
    }
  });

  it('validates note and offering payloads, creates them, and rate limits abuse', async () => {
    const { runtime, db } = makeRuntime();
    const app = await buildApp(runtime);
    try {
      const bad = await app.inject({ method: 'POST', url: '/api/notes', payload: { body: '' } });
      expect(bad.statusCode).toBe(400);

      const tooLong = await app.inject({ method: 'POST', url: '/api/offerings', payload: { item: 'nope' } });
      expect(tooLong.statusCode).toBe(400);

      const first = await app.inject({ method: 'POST', url: '/api/notes', payload: { name: 'Tester', body: 'Hello there.' } });
      expect(first.statusCode).toBe(201);
      expect(first.json()).toMatchObject({ visitorName: 'Tester', body: 'Hello there.' });

      const offering = await app.inject({
        method: 'POST',
        url: '/api/offerings',
        payload: { name: 'Tester', item: 'acorn', body: 'For later.' },
      });
      expect(offering.statusCode).toBe(201);
      expect(offering.json().item).toBe('acorn');

      const second = await app.inject({ method: 'POST', url: '/api/notes', payload: { body: 'One more.' } });
      expect(second.statusCode).toBe(201);
      const third = await app.inject({ method: 'POST', url: '/api/notes', payload: { body: 'Too many.' } });
      expect(third.statusCode).toBe(429);
      expect(third.headers['retry-after']).toBeDefined();

      const world = await app.inject({ method: 'GET', url: '/api/world' });
      expect(world.json().notes).toHaveLength(2);
      expect(world.json().offerings).toHaveLength(1);
    } finally {
      await app.close();
      runtime.stop();
      db.close();
    }
  });

  it('renders a sandboxed web creation with a restrictive CSP', async () => {
    const { runtime, db } = makeRuntime();
    const app = await buildApp(runtime);
    try {
      const creation = repo.createCreationRecord(db, {
        kind: 'web',
        title: 'A window',
        description: 'A little window.',
        accent: '#f1c46b',
        anchor: { place: 'garden', offsetX: 1, offsetZ: 1 },
        data: '<!doctype html><html><body><h1>Hello</h1></body></html>',
      });
      const response = await app.inject({ method: 'GET', url: `/api/creations/${creation.id}/render` });
      expect(response.statusCode).toBe(200);
      expect(response.headers['content-type']).toContain('text/html');
      expect(response.headers['content-security-policy']).toContain("default-src 'none'");
      expect(response.headers['content-security-policy']).toContain('sandbox');
      expect(response.body).toContain('<h1>Hello</h1>');
      const list = await app.inject({ method: 'GET', url: '/api/creations' });
      expect(list.json()).toHaveLength(1);
    } finally {
      await app.close();
      runtime.stop();
      db.close();
    }
  });

  it('serves gaze screenshots from the data directory', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'poppop-gaze-'));
    mkdirSync(path.join(dir, 'gaze'));
    writeFileSync(path.join(dir, 'gaze', 'one.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
    const { runtime, db } = makeRuntime({ dataDir: dir });
    const app = await buildApp(runtime);
    try {
      const frame = repo.addGazeFrame(db, {
        angle: 'wide',
        filePath: 'gaze/one.jpg',
        caption: 'A wide look.',
      });
      const response = await app.inject({ method: 'GET', url: `/api/gaze/${frame.id}/image` });
      expect(response.statusCode).toBe(200);
      expect(response.headers['content-type']).toContain('image/jpeg');
      expect(response.rawPayload[0]).toBe(0xff);
    } finally {
      await app.close();
      runtime.stop();
      db.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('offers a complete proposed file for human review', async () => {
    const { runtime, db } = makeRuntime();
    const app = await buildApp(runtime);
    try {
      const proposal = repo.createProposalRecord(db, {
        title: 'A change',
        summary: 'Changes a thing.',
        idea: 'idea',
        filePath: 'src/server/example.ts',
        baseContent: 'old',
        proposedContent: 'new content\n',
        diff: '--- a\n+++ b\n',
        status: 'ready',
        testStatus: 'passed',
      });
      const response = await app.inject({ method: 'GET', url: `/api/proposals/${proposal.id}/file` });
      expect(response.statusCode).toBe(200);
      expect(response.body).toBe('new content\n');
      expect(response.headers['content-disposition']).toContain('attachment');
      expect(response.headers['content-disposition']).toContain('example.ts');
      const missing = await app.inject({ method: 'GET', url: '/api/proposals/999/file' });
      expect(missing.statusCode).toBe(404);
    } finally {
      await app.close();
      runtime.stop();
      db.close();
    }
  });

  it('returns 404 for unknown artifacts and API paths', async () => {
    const { runtime, db } = makeRuntime();
    const app = await buildApp(runtime);
    try {
      const missing = await app.inject({ method: 'GET', url: '/api/artifacts/12/image.svg' });
      expect(missing.statusCode).toBe(404);
      const api404 = await app.inject({ method: 'GET', url: '/api/nope' });
      expect(api404.statusCode).toBe(404);
      expect(api404.json().error.code).toBe('not_found');
    } finally {
      await app.close();
      runtime.stop();
      db.close();
    }
  });

  it('caches hashed assets forever, root files for a day, and never the page', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'poppop-client-'));
    mkdirSync(path.join(dir, 'assets'));
    writeFileSync(path.join(dir, 'index.html'), '<html><head><title>x</title></head><body></body></html>');
    writeFileSync(path.join(dir, 'assets', 'app-abc123.js'), 'console.log(1);');
    writeFileSync(path.join(dir, 'favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
    const { runtime, db } = makeRuntime({ clientDist: dir });
    const app = await buildApp(runtime);
    try {
      const asset = await app.inject({ method: 'GET', url: '/assets/app-abc123.js' });
      expect(asset.statusCode).toBe(200);
      expect(asset.headers['cache-control']).toBe('public, max-age=31536000, immutable');

      const icon = await app.inject({ method: 'GET', url: '/favicon.svg' });
      expect(icon.statusCode).toBe(200);
      expect(icon.headers['cache-control']).toBe('public, max-age=86400');

      for (const url of ['/', '/c/somewhere', '/index.html']) {
        const page = await app.inject({ method: 'GET', url });
        expect(page.statusCode).toBe(200);
        expect(page.headers['cache-control']).toBe('no-cache');
      }
    } finally {
      await app.close();
      runtime.stop();
      db.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
