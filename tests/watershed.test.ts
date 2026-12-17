import { describe, expect, it } from 'vitest';
import { openMemoryDb } from '../src/server/db';
import { addWonder, describeWatershedForWake, settleWatershed, WONDER_OPEN_LIMIT } from '../src/server/watershed';
import type { WeatherContext } from '../src/shared/world-clock';
import { initialWatershed, PART_META, stepCover, stepWatershed, totalStored, type WaterPart, type WatershedState } from '../src/shared/watershed';

const part = (p: Partial<WaterPart> & Pick<WaterPart, 'id' | 'kind' | 'patch'>): WaterPart =>
  ({ name: p.kind, linkId: null, contents: 0, active: false, ...p });

function run(state: WatershedState, parts: WaterPart[], minutes: number, rain: (i: number) => number, evap = () => false) {
  const events = [];
  for (let i = 0; i < minutes; i++) {
    const r = stepWatershed(state, parts, rain(i), evap());
    state = r.state; parts = r.parts; events.push(...r.events);
  }
  return { state, parts, events };
}

describe('watershed ledger', () => {
  it('conserves every drop across rain, evaporation, drainage and overflow', () => {
    const start = initialWatershed(0);
    const parts = [part({ id: 1, kind: 'collector', patch: 'ridge', linkId: 2 }), part({ id: 2, kind: 'vessel', patch: 'ridge' })];
    const initial = totalStored(start, parts);
    const { state, parts: after } = run(start, parts, 600, i => (i % 7 === 0 ? 9 : i % 3), () => true);
    const { rainIn, evaporated, outflow } = state.ledger;
    expect(rainIn).toBeGreaterThan(0);
    expect(totalStored(state, after)).toBe(initial + rainIn - evaporated - outflow);
  });

  it('stores what fits and spills the rest onto the patch, without spending a drop twice', () => {
    const start = { ...initialWatershed(0), patches: { ridge: 0, meadow: 0, reed_bank: 0, pond: 0 } };
    const parts = [part({ id: 1, kind: 'collector', patch: 'ridge', linkId: 2 }), part({ id: 2, kind: 'vessel', patch: 'ridge', contents: 22 })];
    const r = stepWatershed(start, parts, 12, false);
    // Collector catches 3 of 12; the vessel has room for 2, so 1 spills; 9 land on the ridge directly.
    expect(r.parts[1].contents).toBe(24);
    expect(r.state.patches.ridge).toBe(10);
    // Each of the 4 patches received 12 drops; nothing drained yet below the 20-drop threshold.
    expect(r.state.ledger.rainIn).toBe(48);
    expect(r.state.patches.meadow + r.state.patches.reed_bank + r.state.patches.pond).toBe(36);
  });

  it('cannot carry water uphill through a reversed channel', () => {
    const start = initialWatershed(0);
    const uphill = [part({ id: 1, kind: 'channel', patch: 'pond', linkId: 2 }), part({ id: 2, kind: 'vessel', patch: 'ridge' })];
    const downhill = [part({ id: 1, kind: 'channel', patch: 'ridge', linkId: 2 }), part({ id: 2, kind: 'vessel', patch: 'pond' })];
    expect(run(start, uphill, 30, () => 0).parts[1].contents).toBe(0);
    expect(run(start, downhill, 3, () => 0).parts[1].contents).toBe(6);
  });

  it('rings a bell once when rain lifts the float, and stops when the invention is removed', () => {
    const start = initialWatershed(0);
    const alarm = [
      part({ id: 1, kind: 'collector', patch: 'meadow', linkId: 2 }),
      part({ id: 2, kind: 'vessel', patch: 'meadow' }),
      part({ id: 3, kind: 'float', patch: 'meadow', linkId: 2 }),
      part({ id: 4, kind: 'bell', patch: 'meadow', linkId: 3 }),
    ];
    const withAlarm = run(start, alarm, 10, () => 3);
    // 3 drops a minute reach the vessel; half of 24 is reached after minute 4.
    expect(withAlarm.events.filter(e => e.kind === 'bell')).toEqual([{ kind: 'bell', partId: 4, minute: 3 }]);
    expect(withAlarm.parts[2].active).toBe(true);

    const withoutCollector = run(start, alarm.filter(p => p.id !== 1), 10, () => 3);
    expect(withoutCollector.events.filter(e => e.kind === 'bell')).toEqual([]);
  });

  it('lets a dry spell empty the vessel and lower the float', () => {
    const start = initialWatershed(0);
    const parts = [
      part({ id: 2, kind: 'vessel', patch: 'meadow', contents: PART_META.vessel.capacity }),
      part({ id: 3, kind: 'float', patch: 'meadow', linkId: 2, active: true }),
    ];
    const dry = run(start, parts, 13, () => 0, () => true);
    expect(dry.parts[0].contents).toBe(11);
    expect(dry.events).toContainEqual({ kind: 'float_fell', partId: 3, minute: 0 + 12 });
  });
});

describe('hinge sluice gate', () => {
  const dry = { ridge: 0, meadow: 0, reed_bank: 0, pond: 0 };
  // A full vessel holds its float up, so the hinge stays open without rain.
  const gate = (patch: WaterPart['patch'], hingeOpen: boolean) => [
    part({ id: 1, kind: 'vessel', patch, contents: PART_META.vessel.capacity }),
    part({ id: 2, kind: 'float', patch, linkId: 1, active: true }),
    part({ id: 3, kind: 'hinge', patch, linkId: 2, active: hingeOpen }),
  ];

  it('conserves every drop while an open gate drains over many minutes', () => {
    let state = initialWatershed(0);
    let parts = [
      part({ id: 1, kind: 'collector', patch: 'meadow', linkId: 2, shape: 'grooved' }),
      part({ id: 2, kind: 'vessel', patch: 'meadow' }),
      part({ id: 3, kind: 'float', patch: 'meadow', linkId: 2 }),
      part({ id: 4, kind: 'hinge', patch: 'meadow', linkId: 3 }),
      ...gate('pond', true).map(p => ({ ...p, id: p.id + 10, linkId: p.linkId && p.linkId + 10 })),
    ];
    const initial = totalStored(state, parts);
    let draining = 0;
    for (let i = 0; i < 600; i++) {
      const r = stepWatershed(state, parts, i % 50 < 20 ? 4 : 0, i % 4 === 0);
      if (parts[3].active && r.parts[3].active) draining++;
      state = r.state; parts = r.parts;
      const { rainIn, evaporated, outflow } = state.ledger;
      expect(totalStored(state, parts)).toBe(initial + rainIn - evaporated - outflow);
      expect(Object.values(state.patches).every(v => v >= 0)).toBe(true);
    }
    expect(draining).toBeGreaterThan(20);
  });

  it('drains a rain-filled patch faster once the float has lifted the gate', () => {
    const start = { ...initialWatershed(0), patches: { ...dry } };
    const alarm = [
      part({ id: 1, kind: 'collector', patch: 'meadow', linkId: 2 }),
      part({ id: 2, kind: 'vessel', patch: 'meadow' }),
      part({ id: 3, kind: 'float', patch: 'meadow', linkId: 2 }),
      part({ id: 4, kind: 'hinge', patch: 'meadow', linkId: 3 }),
    ];
    // Rain 5: the flat leaf sends 3 to the vessel and 2 soak into the meadow each minute. The ridge
    // reaches 20 at minute 3 and drains 1 a minute into the meadow from then on, so without a gate the
    // meadow reads 2, 4, 6, 9, 12, 15. The vessel hits 12 at minute 3, the float rises and the gate
    // opens; it releases 2 at minutes 4 and 5 only, so the meadow reads 2, 4, 6, 9, 10, 11.
    const meadowLevels = (parts: WaterPart[]) => {
      let state: WatershedState = start;
      const levels: number[] = [];
      for (let i = 0; i < 6; i++) {
        const r = stepWatershed(state, parts, 5, false);
        state = r.state; parts = r.parts; levels.push(state.patches.meadow);
      }
      return { levels, state, parts };
    };
    const without = meadowLevels(alarm.filter(p => p.id !== 4));
    const withGate = meadowLevels(alarm);
    expect(without.levels).toEqual([2, 4, 6, 9, 12, 15]);
    expect(withGate.levels).toEqual([2, 4, 6, 9, 10, 11]);
    expect(withGate.parts[3].active).toBe(true);
    expect(totalStored(withGate.state, withGate.parts)).toBe(totalStored(without.state, without.parts));
  });

  it('never takes more than the patch holds, even with two gates on it', () => {
    const start = { ...initialWatershed(0), patches: { ...dry, meadow: 5 } };
    const parts = [...gate('meadow', true), part({ id: 4, kind: 'hinge', patch: 'meadow', linkId: 2, active: true })];
    const one = stepWatershed(start, parts, 0, false);
    // Two open gates each want 2: 4 of the 5 drops leave.
    expect(one.state.patches).toEqual({ ...dry, meadow: 1, reed_bank: 4 });
    const two = stepWatershed(one.state, one.parts, 0, false);
    expect(two.state.patches).toEqual({ ...dry, meadow: 0, reed_bank: 5 });
    const three = stepWatershed(two.state, two.parts, 0, false);
    expect(three.state.patches).toEqual({ ...dry, meadow: 0, reed_bank: 5 });
  });

  it('opens one minute, then drains 2 a minute down to empty', () => {
    const start = { ...initialWatershed(0), patches: { ...dry, meadow: 5 } };
    let state: WatershedState = start;
    let parts = gate('meadow', false);
    const levels: number[] = [];
    for (let i = 0; i < 5; i++) {
      const r = stepWatershed(state, parts, 0, false);
      state = r.state; parts = r.parts; levels.push(state.patches.meadow);
    }
    expect(levels).toEqual([5, 3, 1, 0, 0]);
    expect(state.patches.reed_bank).toBe(5);
  });

  it('stops releasing as soon as its float is removed or a gate has none', () => {
    const start = { ...initialWatershed(0), patches: { ...dry, meadow: 10 } };
    const noFloat = gate('meadow', true).filter(p => p.kind !== 'float');
    const r = run(start, noFloat, 3, () => 0);
    expect(r.parts.find(p => p.kind === 'hinge')!.active).toBe(false);
    expect(r.state.patches).toEqual({ ...dry, meadow: 10 });
    const unlinked = [part({ id: 3, kind: 'hinge', patch: 'meadow', active: true })];
    expect(run(start, unlinked, 3, () => 0).state.patches).toEqual({ ...dry, meadow: 10 });
    // A float that is down keeps the gate shut too.
    const lowered = gate('meadow', true).map(p => (p.kind === 'vessel' ? { ...p, contents: 0 } : p));
    expect(run(start, lowered, 3, () => 0).state.patches).toEqual({ ...dry, meadow: 10 });
  });

  it('lets the pond out of the clearing through outflow', () => {
    const start = { ...initialWatershed(0), patches: { ...dry, pond: 240 } };
    const r = run(start, gate('pond', true), 3, () => 0);
    expect(r.state.patches.pond).toBe(234);
    expect(r.state.ledger.outflow).toBe(6);
  });
});

describe('plant cover', () => {
  const water = (meadow: number) => ({ ridge: 15, meadow, reed_bank: 15, pond: 240 });

  it('grows with water, wilts when dry, and holds in between', () => {
    const start = { ridge: 50, meadow: 50, reed_bank: 50, pond: 0 };
    expect(stepCover(start, water(14), 1, 18).meadow).toBeGreaterThan(50);
    expect(stepCover(start, water(2), 1, 18).meadow).toBeLessThan(50);
    expect(stepCover(start, water(8), 1, 18).meadow).toBe(50);
    // Cold stops growth even with water.
    expect(stepCover(start, water(14), 1, 0).meadow).toBe(50);
  });

  it('thick cover shades its soil so a dry spell drains it more slowly', () => {
    const run = (shaded: Set<'meadow'>) => {
      let state = { ...initialWatershed(0), patches: { ridge: 0, meadow: 18, reed_bank: 0, pond: 0 } };
      for (let i = 0; i < 20; i++) state = stepWatershed(state, [], 0, true, shaded).state;
      return state.patches.meadow;
    };
    expect(run(new Set())).toBe(0);
    expect(run(new Set(['meadow']))).toBe(8);
  });
});

describe("blueprint fixture: a flat and a grooved leaf share 24 drops", () => {
  it('stores 10 in cups, sheds 14 to the ground, and a second tilt spends nothing', () => {
    const start = { ...initialWatershed(0), patches: { ridge: 0, meadow: 0, reed_bank: 0, pond: 0 } };
    const parts = [
      part({ id: 1, kind: 'collector', patch: 'ridge', linkId: 2, shape: 'flat' }),
      part({ id: 2, kind: 'vessel', patch: 'ridge' }),
      part({ id: 3, kind: 'collector', patch: 'meadow', linkId: 4, shape: 'grooved' }),
      part({ id: 4, kind: 'vessel', patch: 'meadow', contents: PART_META.vessel.capacity - 7 }),
    ];
    const once = stepWatershed(start, parts, 12, false);
    const cupGain = once.parts[1].contents - 0 + once.parts[3].contents - (PART_META.vessel.capacity - 7);
    // Flat: 3 to its cup, 9 shed. Grooved: 9 toward a cup with 7 free; stores 7, spills 2, sheds 3.
    expect(once.parts[1].contents).toBe(3);
    expect(once.parts[3].contents).toBe(PART_META.vessel.capacity);
    expect(cupGain).toBe(10);
    expect(once.state.patches.ridge + once.state.patches.meadow).toBe(14);
    const twice = stepWatershed(once.state, once.parts, 0, false);
    expect(twice.parts[1].contents).toBe(3);
    expect(twice.parts[3].contents).toBe(PART_META.vessel.capacity);
  });
});

describe('Wonder Book capacity in the wake context', () => {
  const ctx: WeatherContext = { seed: 3536372366, biome: 'meadow' as WeatherContext['biome'], timezone: 'UTC' };
  const t0 = Date.UTC(2026, 0, 1);
  const patches = ['ridge', 'meadow', 'reed_bank', 'pond'] as const;
  const wonder = (db: ReturnType<typeof openMemoryDb>, i: number, expect: 'rise' | 'fall' | 'same' = 'rise') =>
    addWonder(db, { question: `Question ${i}?`, guess: 'yes', watch: `patch:${patches[i % 4]}`, expect, hours: 6 }, t0);

  it('omits the block with nothing open, shows occupancy, and says when the book is full', () => {
    const db = openMemoryDb();
    settleWatershed(db, ctx, t0);
    expect(WONDER_OPEN_LIMIT).toBe(4);
    expect(describeWatershedForWake(db, t0)).not.toContain('Open questions');

    expect(wonder(db, 0).ok).toBe(true);
    const one = describeWatershedForWake(db, t0);
    expect(one).toContain('Open questions in your Wonder Book (1/4 open):');
    expect(one).toContain('Question 0?');
    expect(one).not.toContain('The Wonder Book is full');

    for (let i = 1; i < 4; i++) expect(wonder(db, i).ok).toBe(true);
    const four = describeWatershedForWake(db, t0);
    expect(four).toContain('(4/4 open)');
    expect(four).toContain('The Wonder Book is full — no new question can be added until one resolves.');

    expect(wonder(db, 0, 'fall')).toEqual({ ok: false, summary: 'Too many open questions already; this one waits.' });
    db.close();
  });
});
