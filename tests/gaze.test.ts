import { describe, expect, it } from 'vitest';
import { openMemoryDb } from '../src/server/db';
import * as repo from '../src/server/repo';
import { assembleWakeContext } from '../src/server/brain/context';
import { FALLBACK_IDENTITY } from '../src/server/brain/fallback';
import { buildApp } from '../src/server/server';
import { makeRuntime, testConfig } from './helpers';

describe('gaze frames', () => {
  it('stores screenshots, exposes public image URLs, and tracks seen_at for wake context', () => {
    const db = openMemoryDb();
    const creature = repo.saveCreature(db, FALLBACK_IDENTITY);
    const first = repo.addGazeFrame(db, {
      angle: 'wide',
      filePath: 'gaze/one.jpg',
      caption: 'A wide look across the clearing.',
      ts: '2026-12-14T12:00:00.000Z',
    });
    const second = repo.addGazeFrame(db, {
      angle: 'creature',
      filePath: 'gaze/two.jpg',
      caption: 'A closer look from where you are.',
      ts: '2026-12-14T12:00:00.000Z',
    });
    expect(first.angle).toBe('wide');
    const pub = repo.listPublicGazeFrames(db);
    expect(pub).toHaveLength(2);
    expect(pub[0].imageUrl).toBe('/api/gaze/2/image');
    expect(pub.every((frame) => frame.imageUrl.startsWith('/api/gaze/'))).toBe(true);
    expect(repo.listGazeRecords(db, 1)).toHaveLength(1);

    const config = testConfig();
    const state = { place: creature.favoritePlace, mood: 'calm', weather: 'clear' as const, watchers: 0 };
    const firstWake = assembleWakeContext({ db, config, creature, state, now: new Date('2026-12-14T12:05:00.000Z') });
    expect(firstWake.input.gazeFrames).toHaveLength(2);
    expect(firstWake.seenGazeFrameIds).toEqual([first.id, second.id]);

    repo.markGazeFramesSeen(db, firstWake.seenGazeFrameIds, '2026-12-14T12:05:00.000Z');
    const secondWake = assembleWakeContext({ db, config, creature, state, now: new Date('2026-12-14T12:15:00.000Z') });
    expect(secondWake.input.gazeFrames).toHaveLength(0);
    expect(secondWake.seenGazeFrameIds).toHaveLength(0);
    db.close();
  });

  it('excludes /ws?gaze=1 connections from the public watcher count', async () => {
    const { runtime, db } = makeRuntime();
    const app = await buildApp(runtime);
    try {
      const address = await app.listen({ port: 0, host: '127.0.0.1' });
      const wsUrl = address.replace('http://', 'ws://');
      const gazeWs = new WebSocket(`${wsUrl}/ws?gaze=1`);
      await new Promise<void>((resolve, reject) => {
        gazeWs.addEventListener('open', () => resolve());
        gazeWs.addEventListener('error', () => reject(new Error('ws failed')));
      });
      // Give the server a tick to process the connection.
      await new Promise((r) => setTimeout(r, 30));
      expect(runtime.hub.count()).toBe(0);
      expect(runtime.getSnapshot().watchers).toBe(0);

      const humanWs = new WebSocket(`${wsUrl}/ws`);
      await new Promise<void>((resolve, reject) => {
        humanWs.addEventListener('open', () => resolve());
        humanWs.addEventListener('error', () => reject(new Error('ws failed')));
      });
      await new Promise((r) => setTimeout(r, 30));
      expect(runtime.hub.count()).toBe(1);
      expect(runtime.getSnapshot().watchers).toBe(1);

      gazeWs.close();
      humanWs.close();
      await new Promise((r) => setTimeout(r, 30));
    } finally {
      await app.close();
      runtime.stop();
      db.close();
    }
  });
});
