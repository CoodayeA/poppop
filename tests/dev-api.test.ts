import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/server/server';
import { makeRuntime } from './helpers';

describe('dev/agent API (DEV_API_ENABLED)', () => {
  it('is not registered by default', async () => {
    const { runtime, db } = makeRuntime();
    const app = await buildApp(runtime);
    try {
      const res = await app.inject({ method: 'POST', url: '/api/dev/wake' });
      expect(res.statusCode).toBe(404);
    } finally {
      await app.close();
      runtime.stop();
      db.close();
    }
  });

  it('reports state and commits an injected wake through the normal path', async () => {
    const { runtime, db } = makeRuntime({ devApiEnabled: true });
    const app = await buildApp(runtime);
    try {
      await (runtime as unknown as { runGenesis: () => Promise<void> }).runGenesis();
      (runtime as unknown as { started: boolean }).started = true;

      const state = await app.inject({ method: 'GET', url: '/api/dev/state' });
      expect(state.statusCode).toBe(200);
      expect(state.json().creature.name).toBeTruthy();
      expect(state.json().counts.journal).toBe(0);

      const injected = await app.inject({
        method: 'POST',
        url: '/api/dev/inject-wake',
        payload: {
          mood: 'curious',
          thought: 'An agent asked me to write this down.',
          plan: [{ type: 'idle', duration: 30 }],
          journal: { title: 'Written by an agent', body: 'The dev API knocked politely and I wrote it down.' },
          memories: [{ text: 'An outside agent once wrote a journal entry through me.', importance: 0.8 }],
        },
      });
      expect(injected.statusCode).toBe(201);
      expect(injected.json().planId).toBeGreaterThan(0);

      const snap = runtime.getSnapshot();
      expect(snap.journal.some((j) => j.title === 'Written by an agent')).toBe(true);

      const invalid = await app.inject({
        method: 'POST',
        url: '/api/dev/inject-wake',
        payload: { mood: 'x' },
      });
      expect(invalid.statusCode).toBe(400);
    } finally {
      await app.close();
      runtime.stop();
      db.close();
    }
  });
});
