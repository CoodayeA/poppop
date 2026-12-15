import { describe, expect, it } from 'vitest';
import { initialMeadowLife, stepMeadowLife, visiblePollinators, type MeadowHour, type MeadowLife } from '../src/shared/meadow-life';

/** Sun up from 6 to 18, peaking at noon. */
function hourEnv(h: number, over: Partial<MeadowHour> = {}, nightLamps = 0): MeadowHour {
  const t = h % 24;
  const light = t >= 6 && t < 18 ? Math.sin(((t - 6 + 0.5) / 12) * Math.PI) : 0;
  const night = light === 0;
  return { light, night, meadowCover: 60, ridgeCover: 70, temperature: 18, lampsLit: night ? nightLamps : 0, ...over };
}

function run(life: MeadowLife, hours: number, env: (h: number) => MeadowHour): MeadowLife {
  for (let i = 0; i < hours; i++) life = stepMeadowLife(life, env(life.hour));
  return life;
}

describe('meadow pollination', () => {
  it('lamps at night lower next-cycle fruit while flower cover stays the same', () => {
    // Settle through four day boundaries; the fruit on day 4 was set by day 3's pollen.
    const dark = run(initialMeadowLife(0), 24 * 4 + 1, h => hourEnv(h));
    const lit = run(initialMeadowLife(0), 24 * 4 + 1, h => hourEnv(h, {}, 4));
    expect(dark.fruit).toBeGreaterThan(0);
    expect(lit.fruit).toBeLessThan(dark.fruit * 0.85);
    expect(lit.pollenYesterday).toBeLessThan(dark.pollenYesterday);
  });

  it('abundant day puffs make up for moths lost to lamps', () => {
    const lampEffect = (honeyPuffs: number) => {
      const start = { ...initialMeadowLife(0), honeyPuffs };
      // One full day of foraging, then the boundary hour that sets the fruit.
      const dark = run(start, 25, h => hourEnv(h));
      const lit = run(start, 25, h => hourEnv(h, {}, 4));
      return dark.fruit - lit.fruit;
    };
    const scarce = lampEffect(2);
    const abundant = lampEffect(60);
    expect(scarce).toBeGreaterThan(2);
    expect(abundant).toBeGreaterThanOrEqual(0);
    expect(abundant).toBeLessThan(scarce * 0.25);
  });

  it('fruit lags pollination by one day boundary', () => {
    // Two meadows differ only in day-1 lamps (hours 24..47).
    const lamps = (h: number) => hourEnv(h, {}, h >= 24 && h < 48 ? 6 : 0);
    let a = initialMeadowLife(0);
    let b = initialMeadowLife(0);
    for (let h = 0; h < 48; h++) {
      a = stepMeadowLife(a, hourEnv(h));
      b = stepMeadowLife(b, lamps(h));
      // During day 1 the pollen differs but the fruit (set from day 0) does not.
      expect(b.fruit).toBe(a.fruit);
    }
    expect(b.pollenToday).toBeLessThan(a.pollenToday);
    // The day 1 -> 2 boundary is settled with hour 48.
    a = stepMeadowLife(a, hourEnv(48));
    b = stepMeadowLife(b, lamps(48));
    expect(b.fruit).toBeLessThan(a.fruit);
  });

  it('a parched meadow sets less fruit than a lush one', () => {
    const parched = run(initialMeadowLife(0), 24 * 3 + 1, h => hourEnv(h, { meadowCover: 15 }));
    const lush = run(initialMeadowLife(0), 24 * 3 + 1, h => hourEnv(h, { meadowCover: 80 }));
    expect(lush.fruit).toBeGreaterThan(parched.fruit * 2);
  });

  it('cold keeps pollinators off the flowers', () => {
    const cold = run(initialMeadowLife(0), 24, h => hourEnv(h, { temperature: 2 }));
    expect(cold.pollenToday).toBe(0);
  });

  it('populations never reach zero and a remnant recovers', () => {
    const harsh = (h: number) => hourEnv(h, { meadowCover: 0, ridgeCover: 0, temperature: -5 }, 10);
    let life = run(initialMeadowLife(0), 24 * 150, harsh);
    expect(life.honeyPuffs).toBeGreaterThan(0);
    expect(life.wickmoths).toBeGreaterThan(0);
    const remnant = { puffs: life.honeyPuffs, moths: life.wickmoths };
    life = run(life, 24 * 60, h => hourEnv(h));
    expect(life.honeyPuffs).toBeGreaterThan(remnant.puffs * 3);
    expect(life.wickmoths).toBeGreaterThan(remnant.moths * 3);
  });

  it('shows a small flock of the active group', () => {
    const life = { ...initialMeadowLife(0), honeyPuffs: 100, wickmoths: 0.3 };
    expect(visiblePollinators(life, false)).toBe(6);
    expect(visiblePollinators(life, true)).toBe(0);
  });
});
