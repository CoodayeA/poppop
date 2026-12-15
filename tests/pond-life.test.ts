import { describe, expect, it } from 'vitest';
import { heronVisits, initialPondLife, stepPondLife, type PondLife } from '../src/shared/pond-life';

function simulate(hours: number, pressure: number, water = 140): PondLife[] {
  let life = initialPondLife(0);
  const out = [life];
  for (let h = 0; h < hours; h++) {
    const light = h % 24 >= 7 && h % 24 < 19 ? 1 : 0;
    life = stepPondLife(life, { light, water, frozen: false }, heronVisits(1234, h, water, pressure));
    out.push(life);
  }
  return out;
}

describe('pond food web', () => {
  it('fewer herons means more moonfin, fewer grazers and more film, after a lag', () => {
    const herons = simulate(24 * 20, 1);
    const fewer = simulate(24 * 20, 0);
    // The first hour is identical: consumers read the previous hour's stocks.
    expect(fewer[1].grazers).toBeCloseTo(herons[1].grazers, 9);
    const end = (s: PondLife[]) => s[s.length - 1];
    expect(end(fewer).moonfin).toBeGreaterThan(end(herons).moonfin * 1.5);
    expect(end(fewer).grazers).toBeLessThan(end(herons).grazers);
    expect(end(fewer).film).toBeGreaterThan(end(herons).film);
  });

  it('deep water shelters moonfin from herons', () => {
    const shallowVisits = Array.from({ length: 500 }, (_, h) => heronVisits(9, h, 120)).reduce((a, b) => a + b, 0);
    const deepVisits = Array.from({ length: 500 }, (_, h) => heronVisits(9, h, 320)).reduce((a, b) => a + b, 0);
    expect(deepVisits).toBeLessThan(shallowVisits / 2);
  });

  it('never rounds a small population to zero', () => {
    let life: PondLife = { hour: 0, film: 1, grazers: 0.3, moonfin: 0.3, herons: 0 };
    for (let h = 0; h < 2000; h++) life = stepPondLife(life, { light: 0, water: 10, frozen: false }, 1);
    expect(life.moonfin).toBeGreaterThan(0);
    expect(life.grazers).toBeGreaterThan(0);
  });
});

describe('reed shelter', () => {
  it('dense reeds leave more moonfin under the same heron visits', () => {
    const run = (reedCover: number) => {
      let life = initialPondLife(0);
      for (let h = 0; h < 24 * 15; h++) {
        life = stepPondLife(life, { light: h % 24 >= 7 && h % 24 < 19 ? 1 : 0, water: 140, frozen: false, reedCover }, heronVisits(1234, h, 140));
      }
      return life.moonfin;
    };
    expect(run(90)).toBeGreaterThan(run(10) * 1.5);
  });
});
