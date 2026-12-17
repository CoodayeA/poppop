/**
 * The resident's home: placing keepsakes it owns and furnishings it makes at a few spots around the
 * Hollow. Every item keeps a stable id, its maker and a move count; each change leaves an event.
 */
import type { Db } from './db';
import * as repo from './repo';
import { OFFERINGS, type OfferingId } from '../shared/catalog';
import {
  FURNISHING_META, HOME_SPOT_META, HOME_SPOTS, MAX_HOME_ITEMS,
  type DecorateRequest, type HomeItem, type HomeSpot, type HomeView, type LooseKeepsake,
} from '../shared/home';

interface HomeRow {
  id: number; kind: string; source: string | null; label: string; maker: string;
  spot: string | null; created_at: string; placed_at: string | null; moves: number;
}

function mapRow(r: HomeRow): HomeItem {
  return {
    id: r.id, kind: r.kind as HomeItem['kind'], source: r.source, label: r.label, maker: r.maker,
    spot: (HOME_SPOTS as readonly string[]).includes(r.spot ?? '') ? r.spot as HomeSpot : null,
    createdAt: r.created_at, placedAt: r.placed_at, moves: r.moves,
  };
}

export function listHomeItems(db: Db): HomeItem[] {
  return (db.prepare('SELECT * FROM home_items ORDER BY id').all() as unknown as HomeRow[]).map(mapRow);
}

/** Every keepsake the resident owns: finds it carried home and gifts it has noticed. */
function ownedKeepsakes(db: Db): LooseKeepsake[] {
  const finds = db.prepare(`SELECT event_key FROM landscape_finds WHERE owner_id IS NOT NULL ORDER BY discovered_at`)
    .all() as unknown as { event_key: string }[];
  const gifts = db.prepare(`SELECT id, item, visitor_name FROM offerings WHERE seen_at IS NOT NULL ORDER BY id DESC LIMIT 40`)
    .all() as unknown as { id: number; item: string; visitor_name: string | null }[];
  return [
    ...finds.map(f => ({ source: `find:${f.event_key}`, label: 'a blue glass branch' })),
    ...gifts.map(g => ({
      source: `offering:${g.id}`,
      label: `${(OFFERINGS[g.item as OfferingId]?.label ?? g.item).toLowerCase()} from ${g.visitor_name ?? 'a visitor'}`,
    })),
  ];
}

export function homeView(db: Db): HomeView {
  const items = listHomeItems(db);
  const placed = new Set(items.map(i => i.source).filter(Boolean));
  return { items, loose: ownedKeepsakes(db).filter(k => !placed.has(k.source)).slice(0, 12) };
}

function occupied(db: Db, spot: HomeSpot, exceptId: number | null): number {
  return (db.prepare('SELECT COUNT(*) AS n FROM home_items WHERE spot = ? AND id IS NOT ?').get(spot, exceptId) as { n: number }).n;
}

function itemById(db: Db, ref: string): HomeItem | null {
  const match = /^home:(\d+)$/.exec(ref);
  if (!match) return null;
  const row = db.prepare('SELECT * FROM home_items WHERE id = ?').get(Number(match[1])) as HomeRow | undefined;
  return row ? mapRow(row) : null;
}

/** Applies one decorating change inside the wake transaction. Refusals change nothing. */
export function applyDecorate(db: Db, req: DecorateRequest, nowMs: number, creatureName: string): { ok: boolean; summary: string } {
  const ts = new Date(nowMs).toISOString();
  const refuse = (summary: string) => ({ ok: false, summary });
  const done = (summary: string, memory: string) => {
    repo.addMemories(db, [{ text: memory, importance: 0.5 }], ts);
    return { ok: true, summary };
  };

  if (req.action === 'store') {
    const item = itemById(db, req.item);
    if (!item) return refuse(`${creatureName} looked for something at home that is not there.`);
    if (item.spot === null) return refuse(`${item.label} was already put away.`);
    db.prepare('UPDATE home_items SET spot = NULL WHERE id = ?').run(item.id);
    return done(`${creatureName} put ${item.label} away indoors.`, `I put ${item.label} away for now.`);
  }

  const spot = req.spot;
  const where = HOME_SPOT_META[spot].label;

  if (req.action === 'make') {
    const total = (db.prepare('SELECT COUNT(*) AS n FROM home_items').get() as { n: number }).n;
    if (total >= MAX_HOME_ITEMS) return refuse(`${creatureName} has no room for anything more at home and kept the idea as a sketch.`);
    if (occupied(db, spot, null) >= HOME_SPOT_META[spot].capacity) return refuse(`${creatureName} wanted to make ${req.name} for ${where}, but it is already full.`);
    const name = req.name.trim().slice(0, 40) || req.kind;
    db.prepare(`INSERT INTO home_items (kind, source, label, maker, spot, created_at, placed_at, moves)
      VALUES (?, NULL, ?, ?, ?, ?, ?, 1)`).run(req.kind, name, creatureName, spot, ts, ts);
    return done(
      `${creatureName} made ${name}, a ${req.kind} that ${FURNISHING_META[req.kind]}, and set it on ${where}.`,
      `I made ${name} and put it on ${where}.`,
    );
  }

  // Place: either move something already at home, or bring an owned keepsake out for the first time.
  const bySource = db.prepare('SELECT * FROM home_items WHERE source = ?').get(req.item) as HomeRow | undefined;
  const existing = itemById(db, req.item) ?? (bySource ? mapRow(bySource) : null);
  if (existing) {
    if (existing.spot === spot) return refuse(`${existing.label} is already on ${where}.`);
    if (occupied(db, spot, existing.id) >= HOME_SPOT_META[spot].capacity) return refuse(`${creatureName} wanted to move ${existing.label} to ${where}, but it is already full.`);
    db.prepare('UPDATE home_items SET spot = ?, placed_at = ?, moves = moves + 1 WHERE id = ?').run(spot, ts, existing.id);
    return done(`${creatureName} moved ${existing.label} to ${where}.`, `I moved ${existing.label} to ${where}.`);
  }
  const owned = ownedKeepsakes(db).find(k => k.source === req.item);
  if (!owned) return refuse(`${creatureName} reached for something that is not its to keep.`);
  const total = (db.prepare('SELECT COUNT(*) AS n FROM home_items').get() as { n: number }).n;
  if (total >= MAX_HOME_ITEMS) return refuse(`${creatureName} has no room for anything more at home.`);
  if (occupied(db, spot, null) >= HOME_SPOT_META[spot].capacity) return refuse(`${creatureName} wanted to set ${owned.label} on ${where}, but it is already full.`);
  db.prepare(`INSERT INTO home_items (kind, source, label, maker, spot, created_at, placed_at, moves)
    VALUES ('keepsake', ?, ?, ?, ?, ?, ?, 1)`).run(owned.source, owned.label, owned.source.startsWith('find:') ? 'the storm' : 'a visitor', spot, ts, ts);
  return done(`${creatureName} set ${owned.label} on ${where}.`, `I set ${owned.label} on ${where}.`);
}

/** What the resident can see of its home: each spot's contents and keepsakes still lying loose. */
export function describeHomeForWake(db: Db): string {
  const view = homeView(db);
  const spots = HOME_SPOTS.map(spot => {
    const here = view.items.filter(i => i.spot === spot);
    return `- ${HOME_SPOT_META[spot].label} (room for ${HOME_SPOT_META[spot].capacity}${here.length >= HOME_SPOT_META[spot].capacity ? ', full' : ''}): ${here.length ? here.map(i => `${i.label} [home:${i.id}]`).join(', ') : 'empty'}`;
  }).join('\n');
  const stored = view.items.filter(i => i.spot === null);
  const loose = view.loose.slice(0, 6).map(k => `- ${k.label} [${k.source}]`).join('\n');
  return `${spots}${stored.length ? `\nPut away indoors: ${stored.map(i => `${i.label} [home:${i.id}]`).join(', ')}` : ''}${loose ? `\nThings you own that are not set anywhere yet:\n${loose}` : ''}`;
}
