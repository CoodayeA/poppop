import { describe, expect, it } from 'vitest';
import { openMemoryDb } from '../src/server/db';
import * as repo from '../src/server/repo';
import { assembleWakeContext } from '../src/server/brain/context';
import { FALLBACK_IDENTITY } from '../src/server/brain/fallback';
import { testConfig } from './helpers';

describe('context token budget trimming', () => {
  it('trims lower-priority recall first when exceeding CONTEXT_TOKEN_BUDGET', () => {
    const db = openMemoryDb();
    const creature = repo.saveCreature(db, FALLBACK_IDENTITY);

    for (let i = 0; i < 10; i += 1) {
      repo.addMemories(db, [{ text: `Memory ${i} `.repeat(30), importance: 0.5 + i * 0.04 }]);
    }
    for (let i = 0; i < 20; i += 1) {
      repo.addEvent(db, { kind: 'wake', summary: `Event ${i} `.repeat(20) });
    }
    for (let i = 0; i < 6; i += 1) {
      repo.addLibraryEntry(db, {
        kind: 'search',
        title: `Reading ${i}`,
        summary: `Summary ${i} `.repeat(30),
      });
    }
    for (let i = 0; i < 3; i += 1) {
      repo.addJournal(db, {
        title: `Entry ${i}`,
        body: `Paragraph ${i} `.repeat(40),
      });
    }

    const loose = assembleWakeContext({
      db,
      config: testConfig({ contextTokenBudget: 50_000 }),
      creature,
      state: { place: creature.favoritePlace, mood: 'calm', weather: 'clear', watchers: 0 },
      now: new Date('2026-12-14T12:00:00.000Z'),
    });
    expect(loose.input.memories).toHaveLength(10);
    expect(loose.input.events).toHaveLength(20);
    expect(loose.input.library).toHaveLength(6);
    expect(loose.input.journal).toHaveLength(3);

    const tight = assembleWakeContext({
      db,
      config: testConfig({ contextTokenBudget: 2500 }),
      creature,
      state: { place: creature.favoritePlace, mood: 'calm', weather: 'clear', watchers: 0 },
      now: new Date('2026-12-14T12:00:00.000Z'),
    });
    expect(tight.input.memories.length).toBeLessThan(10);
    expect(tight.input.memories.length).toBeGreaterThanOrEqual(2);
    expect(tight.input.library.length).toBeLessThan(6);
    expect(tight.prompts.user.length).toBeLessThan(loose.prompts.user.length);
    db.close();
  });
});
