import { describe, expect, it } from 'vitest';
import { openMemoryDb } from '../src/server/db';
import * as repo from '../src/server/repo';
import { composeDream, dreamProgress } from '../src/shared/dreams';
import { applyDueDreamFragments, ensureDreamForSleep, getDreamView } from '../src/server/dreams';
import { selectMemories } from '../src/server/brain/context';

describe('dreams and memory cues', () => {
  it('composes a deterministic dream labeled imagination with fallback motifs for a new resident', () => {
    const start = Date.parse('2026-12-15T04:00:00Z');
    const end = Date.parse('2026-12-15T04:10:00Z');
    const a = composeDream({
      seed: 12345,
      planId: 7,
      actStartMs: start,
      actEndMs: end,
      motifs: [],
      place: 'hollow',
      mood: 'calm',
      creaturePalette: ['#f2c27b'],
    });
    const b = composeDream({
      seed: 12345,
      planId: 7,
      actStartMs: start,
      actEndMs: end,
      motifs: [],
      place: 'hollow',
      mood: 'calm',
      creaturePalette: ['#f2c27b'],
    });
    expect(a).toEqual(b);
    expect(a.label).toBe('imagination');
    expect(a.motifs.length).toBe(2);
    expect(dreamProgress(a, start + 5 * 60_000)).toBeCloseTo(0.5, 4);
  });

  it('persists one dream per sleep act across restarts and applies at most one imagination fragment on wake', () => {
    const db = openMemoryDb();
    repo.addMemoriesWithMeta(
      db,
      [{ text: 'Shared tea beside the pond with Pip.', importance: 0.7, cue: 'tea' }],
      '2026-12-15T02:00:00Z',
    );
    const start = Date.parse('2026-12-15T03:00:00Z');
    const end = Date.parse('2026-12-15T03:15:00Z');

    // Pick a seed that produces a waking fragment
    let chosenSeed = 42;
    for (let s = 1; s < 30; s += 1) {
      const probe = composeDream({ seed: s, planId: 3, actStartMs: start, actEndMs: end, motifs: ['a blue cup'], place: 'hollow', mood: 'calm' });
      if (probe.wakingFragment) {
        chosenSeed = s;
        break;
      }
    }

    const first = ensureDreamForSleep(db, {
      seed: chosenSeed,
      planId: 3,
      actStartMs: start,
      actEndMs: end,
      place: 'hollow',
      mood: 'calm',
      nowMs: start + 1000,
    });
    // Restart / second viewer sees the exact same dream
    const second = ensureDreamForSleep(db, {
      seed: chosenSeed,
      planId: 3,
      actStartMs: start,
      actEndMs: end,
      place: 'hollow',
      mood: 'calm',
      nowMs: start + 60_000,
    });
    expect(second.id).toBe(first.id);
    expect(second.dreamKey).toBe(first.dreamKey);
    expect(getDreamView(db, start + 60_000).active?.id).toBe(first.id);

    // Before wake: fragment is not applied
    expect(applyDueDreamFragments(db, end - 1000)).toBe(0);

    // After wake: fragment is applied exactly once and labeled dream/imagination
    expect(applyDueDreamFragments(db, end + 1000)).toBe(1);
    expect(applyDueDreamFragments(db, end + 5000)).toBe(0);

    const dreamMemories = repo.listMemories(db).filter((m) => m.source === 'dream');
    expect(dreamMemories.length).toBe(1);
    expect(dreamMemories[0].text).toContain('imagination');
    expect(getDreamView(db, end + 5000).active).toBeNull();
    expect(getDreamView(db, end + 5000).recent[0].fragmentApplied).toBe(true);
    db.close();
  });

  it('surfaces a low-importance quiet memory via cue-based recall without exceeding the recall limit', () => {
    const db = openMemoryDb();
    const oldTs = '2026-10-01T10:00:00Z';
    const recentTs = '2026-12-15T10:00:00Z';
    const [quietId] = repo.addMemoriesWithMeta(
      db,
      [{ text: 'Heard a silver spoon clink against a teacup on the jetty.', importance: 0.1, cue: 'chime' }],
      oldTs,
    );
    repo.recordMemoryAssociation(db, 'chime', quietId, 0.85, oldTs);

    // Add 10 higher-importance recent memories that would normally crowd out the quiet one
    for (let i = 0; i < 10; i += 1) {
      repo.addMemories(db, [{ text: `Important recent project milestone ${i}`, importance: 0.9 }], recentTs);
    }

    const all = repo.listBoundedMemories(db);
    const withoutCue = selectMemories(all, 'project milestone', Date.parse(recentTs), 5);
    expect(withoutCue.some((m) => m.id === quietId)).toBe(false);

    const cueHits = repo.findCueMemories(db, ['chime'], [], 2);
    const withCue = selectMemories(all, 'project milestone', Date.parse(recentTs), 5, cueHits);
    expect(withCue.length).toBe(5);
    expect(withCue.some((m) => m.id === quietId)).toBe(true);
    db.close();
  });
});
