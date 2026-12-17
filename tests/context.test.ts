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

  it('trims creations and expeditions when recall trimming alone cannot fit the budget', () => {
    const db = openMemoryDb();
    const creature = repo.saveCreature(db, FALLBACK_IDENTITY);
    for (let i = 0; i < 12; i += 1) {
      repo.createCreationRecord(db, {
        kind: 'object',
        title: `Creation ${i} ${'with a fairly long descriptive title'.repeat(3)}`,
        description: `Description ${i} `.repeat(24),
        accent: '#e8be56',
        anchor: { place: 'garden', offsetX: i * 0.1, offsetZ: 0 },
        data: JSON.stringify({ shapes: [] }),
      });
    }

    const loose = assembleWakeContext({
      db,
      config: testConfig({ contextTokenBudget: 500_000 }),
      creature,
      state: { place: creature.favoritePlace, mood: 'calm', weather: 'clear', watchers: 0 },
      now: new Date('2026-12-14T12:00:00.000Z'),
    });
    expect(loose.input.creations.length).toBeGreaterThanOrEqual(10);

    const tight = assembleWakeContext({
      db,
      config: testConfig({ contextTokenBudget: 2500 }),
      creature,
      state: { place: creature.favoritePlace, mood: 'calm', weather: 'clear', watchers: 0 },
      now: new Date('2026-12-14T12:00:00.000Z'),
    });
    expect(tight.input.creations.length).toBeLessThan(loose.input.creations.length);
    db.close();
  });
});

describe('capacity guidance in the wake prompt', () => {
  it('tells the resident about Wonder Book and home spot limits', () => {
    const db = openMemoryDb();
    const creature = repo.saveCreature(db, FALLBACK_IDENTITY);
    const { prompts } = assembleWakeContext({
      db,
      config: testConfig(),
      creature,
      state: { place: creature.favoritePlace, mood: 'calm', weather: 'clear', watchers: 0 },
      now: new Date('2026-12-14T12:00:00.000Z'),
    });
    expect(prompts.system).toContain('The Wonder Book holds at most 4 open questions at once; if the context below says it is full, do not add a new wonder this waking');
    expect(prompts.system).toContain('Spots have limited room — check which spots are full');
    db.close();
  });

  it('tells the resident its level and next growth milestone', () => {
    const db = openMemoryDb();
    const creature = repo.saveCreature(db, FALLBACK_IDENTITY);
    repo.saveCreatureSkills(db, { noticing: 1398 });
    const { prompts } = assembleWakeContext({
      db,
      config: testConfig(),
      creature,
      state: { place: creature.favoritePlace, mood: 'calm', weather: 'clear', watchers: 0 },
    });
    const all = `${prompts.system}\n${prompts.user}`;
    expect(all).toContain('You are Level 10 (Young); 173 xp to Level 11; Grown at Level 14.');
    db.close();
  });
});
