import { describe, expect, it } from 'vitest';
import { openMemoryDb } from '../src/server/db';
import * as repo from '../src/server/repo';

describe('gaze frames', () => {
  it('stores screenshots and exposes public image URLs', () => {
    const db = openMemoryDb();
    const first = repo.addGazeFrame(db, {
      angle: 'wide',
      filePath: 'gaze/one.jpg',
      caption: 'A wide look across the clearing.',
      ts: '2026-12-14T12:00:00.000Z',
    });
    repo.addGazeFrame(db, {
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
    db.close();
  });
});
