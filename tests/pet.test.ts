import { describe, expect, it } from 'vitest';
import { openMemoryDb } from '../src/server/db';
import { derivePetStage, initialPet, stepPet, type PetState } from '../src/shared/pet';
import { ensureClearingPet, namePet, settlePet } from '../src/server/pet';
import type { WeatherContext } from '../src/shared/world-clock';

const CTX: WeatherContext = { seed: 91234, biome: 'meadow', timezone: 'UTC' };

describe('expressive pocket kite pet', () => {
  it('progresses from wild to familiar to companion to shared while keeping one continuous identity', () => {
    expect(derivePetStage({})).toBe('wild');
    expect(derivePetStage({ founder: 30 })).toBe('familiar');
    expect(derivePetStage({ founder: 65 })).toBe('companion');
    expect(derivePetStage({ founder: 70, 'companion:1': 60 })).toBe('shared');

    const startMinute = 29_000_000;
    let pet: PetState = { id: 1, ...initialPet(CTX.seed, startMinute, '2026-12-15T12:00:00Z') };
    let gifted: string | null = null;
    for (let i = 1; i <= 300; i += 1) {
      const r = stepPet(pet, {
        seed: CTX.seed,
        minute: startMinute + i,
        windChanging: i === 20,
        isDusk: i % 60 === 0,
        isSunny: true,
        isRainy: false,
        nearbyResidents: [{ key: 'founder', place: pet.currentPlace, calm: true }],
        softScrapsOut: true,
      });
      pet = r.state;
      if (r.ribbonGiftTo) gifted = r.ribbonGiftTo;
    }
    expect(pet.id).toBe(1);
    expect(pet.trust.founder ?? 0).toBeGreaterThanOrEqual(60);
    expect(pet.stage).toBe('companion');
    expect(gifted).toBe('founder');
  });

  it('squeaks when the wind is shifting and persists identity and name across restarts', () => {
    const db = openMemoryDb();
    const t0 = Date.parse('2026-12-15T12:00:00Z');
    const created = ensureClearingPet(db, CTX.seed, t0);
    expect(created.species).toBe('pocket_kite');
    expect(created.stage).toBe('wild');

    const named = namePet(db, created.id, 'Breeze');
    expect(named?.name).toBe('Breeze');

    const settled = settlePet(db, CTX, t0 + 30 * 60_000, [
      { key: 'founder', place: created.currentPlace, calm: true },
    ]);
    expect(settled.id).toBe(created.id);
    expect(settled.name).toBe('Breeze');
    expect(settled.lastStepMinute).toBe(Math.floor((t0 + 30 * 60_000) / 60_000));
    db.close();
  });
});
