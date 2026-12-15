import { describe, expect, it } from 'vitest';
import { computeLivingNeeds, computeMoodArc } from '../src/shared/needs';
import { composeClearingDialogue } from '../src/shared/dialogues';
import type { WorldSnapshot } from '../src/shared/types';

function mockSnapshot(overrides: Partial<WorldSnapshot> = {}): WorldSnapshot {
  return {
    siteName: 'PopPop',
    timezone: 'America/Chicago',
    worldTime: new Date().toISOString(),
    status: 'sleeping',
    weather: 'clear',
    mood: 'sleepy fond',
    creature: {
      id: 1,
      name: 'Mottle',
      species: 'lantern moth',
      body: { shape: 'round', size: 'medium', eyes: 'wide', limbs: 'feet', ears: 'antennae', wings: 'moth', tail: 'none', crest: 'none', pattern: 'dappled', mark: 'none' },
      palette: ['#e9dfc6', '#d8a657', '#4a5d4e'],
      traits: ['gentle'],
      longing: 'lanterns',
      fear: 'silence',
      favoritePlace: 'hollow',
      birthNote: '',
      createdAt: new Date().toISOString(),
    },
    act: { type: 'sleep', place: 'hollow', summary: 'sleeping', startedAt: new Date().toISOString(), endsAt: new Date().toISOString() },
    companions: [
      {
        id: 2,
        name: 'Pip',
        species: 'moss sprite',
        role: 'lantern keeper',
        personality: 'curious',
        body: { shape: 'round', size: 'tiny', eyes: 'dots', limbs: 'feet', ears: 'tufts', wings: 'none', tail: 'stub', crest: 'leaf', pattern: 'solid', mark: 'none' },
        palette: ['#9ac18a', '#f2d388', '#3e5340'],
        homeX: 2,
        homeZ: 2,
        createdAt: new Date().toISOString(),
      },
    ],
    journal: [
      { id: 1, title: 'Warm dusk', body: 'A bright warm glow across the pond made me happy.', mood: 'fond', createdAt: new Date().toISOString() },
    ],
    projects: [],
    artifacts: [],
    creations: [],
    notes: [],
    offerings: [],
    watchers: 1,
    ...overrides,
  } as WorldSnapshot;
}

describe('living needs, mood arc & dialogues', () => {
  it('derives bounded 5-stat needs for resident and first companion', () => {
    const entries = computeLivingNeeds(mockSnapshot());
    expect(entries).toHaveLength(2);
    expect(entries[0].name).toBe('Mottle');
    expect(entries[1].name).toBe('Pip');
    for (const e of entries) {
      for (const val of Object.values(e.needs)) {
        expect(val).toBeGreaterThanOrEqual(12);
        expect(val).toBeLessThanOrEqual(98);
      }
    }
  });

  it('produces at least 5 normalized mood arc points', () => {
    const arc = computeMoodArc(mockSnapshot());
    expect(arc.points.length).toBeGreaterThanOrEqual(5);
    expect(arc.label).toBe('sleepy fond');
  });

  it('composes a grounded multi-turn dialogue when a companion is present', () => {
    const dlg = composeClearingDialogue(mockSnapshot());
    expect(dlg).not.toBeNull();
    expect(dlg?.title).toBe('Mottle and Pip');
    expect(dlg?.turns.length).toBeGreaterThanOrEqual(2);
  });
});
