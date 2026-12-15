import { describe, expect, it } from 'vitest';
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
