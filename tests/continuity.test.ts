import { describe, expect, it } from 'vitest';
import { openMemoryDb } from '../src/server/db';
import * as repo from '../src/server/repo';
import { resumePausedPlan } from '../src/server/continuity';

describe('administrative continuity', () => {
  it('preserves act deadlines across a saved pause and resumes exactly once', () => {
    const db = openMemoryDb();
    try {
      repo.createPlan(db, { trigger: 'test', model: 'mock', thinkingEffort: null, inputTokens: 0,
        outputTokens: 0, output: null, startedAt: new Date(1000).toISOString(), endsAt: new Date(10000).toISOString(),
        resolved: [{ type: 'fish', place: 'pond', startMs: 1000, endMs: 10000 }] });
      repo.setMeta(db, 'administrative_paused_at', '4000');
      expect(resumePausedPlan(db, 104000)?.resolved?.[0]).toMatchObject({ startMs: 101000, endMs: 110000 });
      expect(resumePausedPlan(db, 105000)).toBeNull();
      expect(repo.getLatestPlan(db)?.resolved?.[0].endMs).toBe(110000);
    } finally { db.close(); }
  });
});
