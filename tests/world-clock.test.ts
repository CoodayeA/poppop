import { describe, expect, it } from 'vitest';
import { computeSky, frontAt, localParts, rand01, seasonInfo, skyBodies, weatherForSlot, FRONT_MS } from '../src/shared/world-clock';

const ctx = { seed: 12345, biome: 'meadow' as const, timezone: 'UTC' };

describe('landscape clock', () => {
  it('is identical for independent viewers and after reconstruction', () => {
    const now = Date.parse('2026-06-21T12:00:00Z');
    expect(computeSky(ctx, now)).toEqual(computeSky({ ...ctx }, now));
    expect(rand01(123, 4, 1)).not.toBe(rand01(123, 4, 2));
  });

  it('uses the local calendar and falls back safely for unknown timezones', () => {
    const now = Date.parse('2026-01-01T01:00:00Z');
    expect(localParts(now, 'America/Chicago').dayIndex).toBe(localParts(now, 'UTC').dayIndex - 1);
    expect(localParts(now, 'not/a-zone')).toEqual(localParts(now, 'UTC'));
  });

  it('cycles seasons every seven days and moves the sun across the sky', () => {
    expect(seasonInfo(0, 0, 0).season).toBe('spring');
    expect(seasonInfo(7, 0, 0).season).toBe('summer');
    expect(seasonInfo(28, 0, 0).season).toBe('spring');
    expect(skyBodies(0, 9, 0).sun.dir.x).toBeLessThan(0);
    expect(skyBodies(0, 15, 0).sun.dir.x).toBeGreaterThan(0);
    expect(skyBodies(0, 0, 0).sun.altitude).toBeLessThan(0);
    expect(skyBodies(4, 0, 0).moonIllumination).toBe(1);
  });

  it('gives every slot within a front the same durable identity', () => {
    for (let slot = 248000; slot < 248180; slot++) {
      const front = frontAt(ctx, slot);
      for (let s = front.startSlot; s <= front.endSlot; s++) {
        expect(frontAt(ctx, s).eventKey).toBe(front.eventKey);
        expect(weatherForSlot(ctx, s).condition).toBe(front.condition);
      }
      expect(front.startMs).toBe(front.startSlot * FRONT_MS);
    }
  });

  it('keeps landscape outputs bounded through all seasons', () => {
    for (let hour = 0; hour < 28 * 24; hour += 3) {
      const sky = computeSky(ctx, Date.UTC(2026, 0, 1) + hour * 3600000);
      for (const n of [sky.wetness, sky.snowCover, sky.mist, sky.rainbow, sky.weather.intensity, sky.bodies.moonIllumination]) {
        expect(n).toBeGreaterThanOrEqual(0);
        expect(n).toBeLessThanOrEqual(1);
      }
    }
  });
});
