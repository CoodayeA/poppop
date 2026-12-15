import { describe, expect, it } from 'vitest';
import { openMemoryDb } from '../src/server/db';
import * as repo from '../src/server/repo';
import { addWonder, applyMake, listParts, listWonderPages, settleWatershed, watershedView } from '../src/server/watershed';
import { evaporates, MINUTE_MS, rainDrops, totalStored } from '../src/shared/watershed';
import type { WeatherContext } from '../src/shared/world-clock';

const ctx: WeatherContext = { seed: 3536372366, biome: 'meadow' as WeatherContext['biome'], timezone: 'UTC' };

/** First minute of a stretch where it rains for at least two hours, searched from a fixed date. */
function rainyStart(): number {
  let m = Math.floor(Date.UTC(2026, 0, 1) / MINUTE_MS);
  for (let tries = 0; tries < 200_000; tries++, m += 10) {
    let wet = 0;
    for (let k = 0; k < 120; k += 10) if (rainDrops(ctx, m + k) + rainDrops(ctx, m + k + 1) > 0) wet++;
    if (wet === 12) return m * MINUTE_MS;
  }
  throw new Error('no rain found');
}

function world(startMs: number) {
  const db = openMemoryDb();
  settleWatershed(db, ctx, startMs);
  const make = (kind: 'vessel' | 'collector' | 'float' | 'bell', link: number | null) =>
    applyMake(db, { action: 'install', kind, at: 'garden', name: kind, link_to: link }, startMs, 'Mallow');
  make('vessel', null); make('collector', 1); make('float', 1); make('bell', 3);
  return db;
}

describe('watershed settlement', () => {
  const start = rainyStart();

  it('fills the cup and rings the bell once, and settling the same instant again changes nothing', () => {
    const db = world(start);
    settleWatershed(db, ctx, start + 2 * 3_600_000);
    const parts = listParts(db);
    expect(parts[0].contents).toBeGreaterThanOrEqual(12);
    expect(parts[2].active).toBe(true);
    const bells = () => repo.listRecentEvents(db, 50).filter(e => e.kind === 'part_bell').length;
    expect(bells()).toBe(1);
    const before = JSON.stringify(watershedView(db, start));
    expect(settleWatershed(db, ctx, start + 2 * 3_600_000)).toBe(false);
    expect(JSON.stringify(watershedView(db, start))).toBe(before);
    expect(bells()).toBe(1);
  });

  it('stops filling once the collector is removed, and keeps every drop accounted for', () => {
    const db = world(start);
    applyMake(db, { action: 'remove', part_id: 2 }, start, 'Mallow');
    const initial = totalStored(JSON.parse(repo.getMeta(db, 'watershed_state')!), listParts(db));
    settleWatershed(db, ctx, start + 2 * 3_600_000);
    expect(listParts(db).find(p => p.id === 1)!.contents).toBe(0);
    const view = watershedView(db, start);
    const state = JSON.parse(repo.getMeta(db, 'watershed_state')!);
    expect(totalStored(state, view.parts)).toBe(initial + view.ledger.rainIn - view.ledger.evaporated - view.ledger.outflow);
  });

  it('freezes the water through an administrative pause', () => {
    const paused = world(start);
    paused.prepare('INSERT INTO landscape_pause_intervals (paused_at_ms, resumed_at_ms) VALUES (?, ?)').run(start, start + 2 * 3_600_000);
    settleWatershed(paused, ctx, start + 2 * 3_600_000);
    expect(listParts(paused)[0].contents).toBe(0);
    expect(watershedView(paused, start).ledger.rainIn).toBe(0);
  });

  it('checks a written guess at its deadline, not when catch-up happens to run', () => {
    const db = world(start);
    expect(addWonder(db, { question: 'Will the pond rise?', guess: 'yes', watch: 'patch:pond', expect: 'rise', hours: 1 }, start).ok).toBe(true);
    expect(addWonder(db, { question: 'Ghost?', guess: 'no', watch: 'part:99', expect: 'same', hours: 1 }, start).ok).toBe(false);
    expect(addWonder(db, { question: 'Again?', guess: 'yes', watch: 'patch:pond', expect: 'rise', hours: 2 }, start).ok).toBe(false);
    const oneHour = openMemoryDb();
    settleWatershed(oneHour, ctx, start);
    settleWatershed(oneHour, ctx, start + 3_600_000);
    settleWatershed(db, ctx, start + 3 * 3_600_000);
    const [page] = listWonderPages(db);
    expect(page.outcome).toBe('expected');
    expect(page.resolvedAt).toBe(new Date(start + 3_600_000).toISOString());
    // Parts on the meadow do not touch the pond, so a bare world gives the one-hour level.
    expect(page.result).toBe(watershedView(oneHour, start).patches.pond);
    expect(page.result).not.toBe(watershedView(db, start).patches.pond);
  });

  it('marks a guess interrupted when its part is taken apart before the check', () => {
    const db = world(start);
    addWonder(db, { question: 'Will it fill?', guess: 'yes', watch: 'part:1', expect: 'rise', hours: 1 }, start);
    applyMake(db, { action: 'remove', part_id: 1 }, start + 60_000, 'Mallow');
    settleWatershed(db, ctx, start + 2 * 3_600_000);
    expect(listWonderPages(db)[0].outcome).toBe('interrupted');
  });

  it('refuses a link to a missing part', () => {
    const db = world(start);
    const r = applyMake(db, { action: 'install', kind: 'channel', at: 'pond', name: 'x', link_to: 77 }, start, 'Mallow');
    expect(r.ok).toBe(false);
    expect(listParts(db)).toHaveLength(4);
  });

  it('remembers a collector shape, and treats old collectors as flat', () => {
    const db = world(start);
    applyMake(db, { action: 'install', kind: 'collector', at: 'pond', name: 'ribbed leaf', link_to: null, shape: 'grooved' }, start, 'Mallow');
    const parts = listParts(db);
    expect(parts.find(p => p.name === 'ribbed leaf')?.shape).toBe('grooved');
    expect(parts.find(p => p.id === 2)?.shape).toBe('flat');
    expect(parts.find(p => p.id === 1)?.shape).toBeUndefined();
  });
});

/** Start of a 36-hour stretch with no rain and regular warm drying, searched from a fixed date. */
function dryStart(): number {
  let m = Math.floor(Date.UTC(2026, 5, 1) / MINUTE_MS);
  for (let tries = 0; tries < 50_000; tries++, m += 120) {
    let rain = 0; let dry = 0;
    for (let k = 0; k < 36 * 60; k += 1) { rain += rainDrops(ctx, m + k); if (evaporates(ctx, m + k)) dry++; }
    if (rain === 0 && dry >= 40) return m * MINUTE_MS;
  }
  throw new Error('no dry spell found');
}

describe('a dry season plays out differently', () => {
  it('parches the meadow and keeps the alarm quiet, while rain greens it and rings the bell', () => {
    const span = 36 * 3_600_000;
    const outcome = (startMs: number) => {
      const db = world(startMs);
      // A running server settles every minute; hourly is enough to stay inside the one-day catch-up limit.
      for (let t = startMs + 3_600_000; t <= startMs + span; t += 3_600_000) settleWatershed(db, ctx, t);
      return {
        cover: watershedView(db, startMs).cover.meadow,
        bells: repo.listRecentEvents(db, 200).filter(e => e.kind === 'part_bell').length,
      };
    };
    const dry = outcome(dryStart());
    const wet = outcome(rainyStart());
    expect(dry.bells).toBe(0);
    expect(wet.bells).toBeGreaterThan(0);
    expect(dry.cover).toBeLessThan(60);
    expect(wet.cover).toBeGreaterThan(dry.cover);
  });
});

describe('home lamps and the meadow', () => {
  it('a lamp set out at the Hollow leaves fewer berries on the meadow days later', () => {
    const startMs = rainyStart();
    const berries = (lamp: boolean) => {
      const db = world(startMs);
      if (lamp) {
        db.prepare(`INSERT INTO home_items (kind, source, label, maker, spot, created_at, placed_at, moves)
          VALUES ('lamp', NULL, 'moss lamp', 'Mallow', 'doorstep', ?, ?, 1)`).run(new Date(startMs).toISOString(), new Date(startMs).toISOString());
      }
      for (let t = startMs + 3_600_000; t <= startMs + 4 * 86_400_000; t += 3_600_000) settleWatershed(db, ctx, t);
      return watershedView(db, startMs).meadowLife;
    };
    const dark = berries(false);
    const lit = berries(true);
    expect(dark.fruit).toBeGreaterThan(0);
    expect(lit.wickmoths).toBeLessThan(dark.wickmoths);
    expect(lit.fruit).toBeLessThan(dark.fruit);
  });
});
