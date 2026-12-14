import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/server/server';
import { makeRuntime } from './helpers';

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
});
