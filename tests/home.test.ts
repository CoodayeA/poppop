import { describe, expect, it } from 'vitest';
import { openMemoryDb } from '../src/server/db';
import * as repo from '../src/server/repo';
import { applyDecorate, describeHomeForWake, homeView, listHomeItems } from '../src/server/home';
import { MAX_HOME_ITEMS } from '../src/shared/home';
import { wakeResponseSchema } from '../src/server/brain/schema';

const NOW = Date.UTC(2026, 11, 15, 12);

function world() {
  const db = openMemoryDb();
  db.prepare(`INSERT INTO creature (id, name, species, body_json, palette_json, traits_json, longing, fear, favorite_place, birth_note, created_at)
    SELECT 1, 'Mallow', 'meadow pip', '{}', '[]', '[]', '', '', 'pond', '', ? WHERE NOT EXISTS (SELECT 1 FROM creature)`).run(new Date(NOW).toISOString());
  // One glass branch the resident carried home, one it has not found yet.
  db.prepare(`INSERT INTO landscape_traces (event_key, created_at, kind, summary) VALUES ('v1:storm:1:storm_glass', ?, 'storm_glass', ''), ('v1:storm:2:storm_glass', ?, 'storm_glass', '')`).run(new Date(NOW).toISOString(), new Date(NOW).toISOString());
  db.prepare(`INSERT INTO landscape_finds (event_key, created_at, owner_id, place, discovered_at) VALUES ('v1:storm:1:storm_glass', ?, 1, 'hollow', ?), ('v1:storm:2:storm_glass', ?, NULL, 'old_tree', NULL)`)
    .run(new Date(NOW).toISOString(), new Date(NOW).toISOString(), new Date(NOW).toISOString());
  // A gift the resident has noticed, and one still unseen on the offering stone.
  db.prepare(`INSERT INTO offerings (ts, visitor_name, item, ip_hash, seen_at) VALUES (?, 'Cody', 'feather', 'x', ?), (?, 'Sam', 'pebble', 'y', NULL)`)
    .run(new Date(NOW).toISOString(), new Date(NOW).toISOString(), new Date(NOW).toISOString());
  return db;
}

const place = (db: ReturnType<typeof world>, item: string, spot: 'doorstep' | 'windowsill' | 'garden_edge' | 'shelf') =>
  applyDecorate(db, { action: 'place', item, spot }, NOW, 'Mallow');

describe('home decorating', () => {
  it('lists only owned keepsakes as loose, and places one with a stable id that survives moves', () => {
    const db = world();
    expect(homeView(db).loose.map(k => k.source)).toEqual(['find:v1:storm:1:storm_glass', 'offering:1']);

    expect(place(db, 'find:v1:storm:1:storm_glass', 'windowsill').ok).toBe(true);
    const [glass] = listHomeItems(db);
    expect(glass).toMatchObject({ kind: 'keepsake', spot: 'windowsill', moves: 1, maker: 'the storm' });
    expect(homeView(db).loose.map(k => k.source)).toEqual(['offering:1']);

    // Moving by source or by home id keeps one row and the same id.
    expect(place(db, 'find:v1:storm:1:storm_glass', 'shelf').ok).toBe(true);
    expect(place(db, `home:${glass.id}`, 'doorstep').ok).toBe(true);
    const items = listHomeItems(db);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ id: glass.id, spot: 'doorstep', moves: 3 });
    expect(repo.listMemories(db).some(m => m.text.includes('the doorstep'))).toBe(true);
  });

  it('refuses things the resident does not own, without changing anything', () => {
    const db = world();
    expect(place(db, 'find:v1:storm:2:storm_glass', 'windowsill').ok).toBe(false); // still under the old tree
    expect(place(db, 'offering:2', 'windowsill').ok).toBe(false); // never noticed
    expect(place(db, 'offering:99', 'windowsill').ok).toBe(false);
    expect(place(db, 'home:5', 'windowsill').ok).toBe(false);
    expect(listHomeItems(db)).toEqual([]);
  });

  it('respects spot capacity for making and moving, and storing frees the spot', () => {
    const db = world();
    const make = (name: string) => applyDecorate(db, { action: 'make', kind: 'lamp', name, spot: 'doorstep' }, NOW, 'Mallow');
    expect(make('a').ok).toBe(true);
    expect(make('b').ok).toBe(true);
    expect(make('c').ok).toBe(false); // doorstep holds 2
    expect(place(db, 'offering:1', 'doorstep').ok).toBe(false);
    const [a] = listHomeItems(db);
    expect(a.maker).toBe('Mallow');
    expect(applyDecorate(db, { action: 'store', item: `home:${a.id}` }, NOW, 'Mallow').ok).toBe(true);
    expect(applyDecorate(db, { action: 'store', item: `home:${a.id}` }, NOW, 'Mallow').ok).toBe(false);
    expect(place(db, 'offering:1', 'doorstep').ok).toBe(true);
    expect(listHomeItems(db).find(i => i.id === a.id)?.spot).toBeNull();
    // A stored item can come back out where there is room.
    expect(place(db, `home:${a.id}`, 'garden_edge').ok).toBe(true);
  });

  it('marks a spot full in the wake context only once its room is used up', () => {
    const db = world();
    const doorstep = () => describeHomeForWake(db).split('\n').find(l => l.startsWith('- the doorstep'))!;
    const make = (name: string) => applyDecorate(db, { action: 'make', kind: 'lamp', name, spot: 'doorstep' }, NOW, 'Mallow');
    expect(doorstep()).toMatch(/\(room for 2\): empty$/);
    expect(make('a').ok).toBe(true);
    expect(doorstep()).toContain('(room for 2):');
    expect(make('b').ok).toBe(true);
    expect(doorstep()).toContain('(room for 2, full):');
    expect(describeHomeForWake(db)).not.toMatch(/windowsill.*full/);
  });

  it('stops making once the home holds its limit, counting stored things too', () => {
    const db = world();
    const spots = ['doorstep', 'windowsill', 'garden_edge', 'shelf'] as const;
    let made = 0;
    for (let i = 0; i < MAX_HOME_ITEMS * 3; i++) {
      const spot = spots[i % spots.length];
      const r = applyDecorate(db, { action: 'make', kind: 'seat', name: `seat ${i}`, spot }, NOW, 'Mallow');
      if (r.ok) made++;
      else {
        const full = listHomeItems(db).find(x => x.spot === spot);
        if (full) applyDecorate(db, { action: 'store', item: `home:${full.id}` }, NOW, 'Mallow');
      }
    }
    expect(made).toBe(MAX_HOME_ITEMS);
    expect(listHomeItems(db)).toHaveLength(MAX_HOME_ITEMS);
  });

  it('accepts the decorate field from the model and drops malformed references', () => {
    const base = { mood: 'calm', thought: 'hm', plan: [{ type: 'idle' }] };
    expect(wakeResponseSchema.parse({ ...base, decorate: { action: 'place', item: 'find:v1:storm:1:storm_glass', spot: 'windowsill' } }).decorate)
      .toEqual({ action: 'place', item: 'find:v1:storm:1:storm_glass', spot: 'windowsill' });
    expect(wakeResponseSchema.parse({ ...base, decorate: { action: 'place', item: 'drop table', spot: 'windowsill' } }).decorate).toBeUndefined();
    expect(wakeResponseSchema.parse({ ...base, decorate: { action: 'make', kind: 'throne', name: 'x', spot: 'roof' } }).decorate).toBeUndefined();
  });
});
