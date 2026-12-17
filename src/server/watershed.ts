/**
 * Server settlement for the watershed, functional parts, pond food web and Wonder Book.
 * The server advances minute water steps and hourly pond-life steps from the landscape clock,
 * skips administrative pauses, and catches up at most a day. Clients only render the result.
 */
import type { Db } from './db';
import { transactional } from './db';
import * as repo from './repo';
import type { PlaceId } from '../shared/catalog';
import type { MakeRequest, WatershedView, WonderPage, WonderRequest } from '../shared/types';
import { computeSky, MAX_LANDSCAPE_CATCHUP_MS, type WeatherContext } from '../shared/world-clock';
import {
  evaporates, INITIAL_COVER, initialWatershed, shadedPatches, stepCover, type PatchCover, MAX_PARTS, MINUTE_MS, PART_META, PATCH_IDS, PATCH_META, PLACE_PATCH, WONDER_OPEN_LIMIT,
  rainDrops, stepWatershed, type CollectorShape, type PartKind, type PatchId, type StepEvent, type WaterPart, type WatershedState,
} from '../shared/watershed';
import { initialMeadowLife, stepMeadowLife, visiblePollinators, type MeadowLife } from '../shared/meadow-life';
import { HOUR_MS, heronVisits, initialPondLife, stepPondLife, visibleMoonfin, type PondLife } from '../shared/pond-life';
import { effectivePondFrozen, effectiveTemperature } from '../shared/world-laws';
import { getActivePhysicalLaws } from './world-laws';

export { WONDER_OPEN_LIMIT };

interface PartRow { id: number; kind: string; patch: string; name: string; link_id: number | null; contents: number; active: number; shape: string | null }

export function listParts(db: Db): WaterPart[] {
  return (db.prepare(`SELECT id, kind, patch, name, link_id, contents, active, shape FROM world_parts
    WHERE removed_at IS NULL ORDER BY id`).all() as unknown as PartRow[]).map(r => ({
    id: r.id, kind: r.kind as PartKind, patch: r.patch as PatchId, name: r.name,
    linkId: r.link_id, contents: r.contents, active: r.active === 1,
    ...(r.kind === 'collector' ? { shape: (r.shape === 'grooved' ? 'grooved' : 'flat') as CollectorShape } : {}),
  }));
}

function loadState(db: Db, nowMs: number): { water: WatershedState; life: PondLife; cover: PatchCover } {
  const water = repo.getMeta(db, 'watershed_state');
  const life = repo.getMeta(db, 'pond_life');
  const cover = repo.getMeta(db, 'patch_cover');
  return {
    water: water ? JSON.parse(water) as WatershedState : initialWatershed(Math.floor(nowMs / MINUTE_MS)),
    life: life ? JSON.parse(life) as PondLife : initialPondLife(Math.floor(nowMs / HOUR_MS)),
    cover: cover ? JSON.parse(cover) as PatchCover : { ...INITIAL_COVER },
  };
}

function saveState(db: Db, water: WatershedState, life: PondLife, cover?: PatchCover): void {
  repo.setMeta(db, 'watershed_state', JSON.stringify(water));
  repo.setMeta(db, 'pond_life', JSON.stringify(life));
  if (cover) repo.setMeta(db, 'patch_cover', JSON.stringify(cover));
}

function pausedUntil(db: Db, ms: number): number | null {
  const row = db.prepare(`SELECT resumed_at_ms AS r FROM landscape_pause_intervals
    WHERE paused_at_ms <= ? AND resumed_at_ms > ? ORDER BY resumed_at_ms DESC LIMIT 1`).get(ms, ms) as { r: number } | undefined;
  return row?.r ?? null;
}

function subjectValue(water: WatershedState, parts: WaterPart[], subject: string): number | null {
  const [kind, id] = subject.split(':');
  if (kind === 'patch') return (PATCH_IDS as readonly string[]).includes(id) ? water.patches[id as PatchId] : null;
  const part = parts.find(p => p.id === Number(id));
  if (!part) return null;
  return part.kind === 'vessel' ? part.contents : part.active ? 1 : 0;
}

export function subjectLabel(db: Db, subject: string): string {
  const [kind, id] = subject.split(':');
  if (kind === 'patch') return PATCH_META[id as PatchId]?.name ?? id;
  const row = db.prepare('SELECT name, kind FROM world_parts WHERE id = ?').get(Number(id)) as { name: string; kind: string } | undefined;
  return row ? `${row.name} (${row.kind})` : 'a part that is gone';
}

function resolveWonders(db: Db, water: WatershedState, parts: WaterPart[], nowMs: number): number {
  const due = db.prepare(`SELECT id, created_at, question, guess, subject, expect, baseline, check_after FROM wonder_pages
    WHERE outcome IS NULL AND check_after <= ? ORDER BY id`).all(new Date(nowMs).toISOString()) as unknown as
    { id: number; created_at: string; question: string; guess: string; subject: string; expect: string; baseline: number; check_after: string }[];
  const pauseOverlap = db.prepare('SELECT 1 FROM landscape_pause_intervals WHERE paused_at_ms < ? AND resumed_at_ms > ? LIMIT 1');
  for (const page of due) {
    const value = subjectValue(water, parts, page.subject);
    // A pause during the test confounds it, so the page says so instead of claiming a result.
    const pausedDuring = pauseOverlap.get(Date.parse(page.check_after), Date.parse(page.created_at));
    const observed = value === null ? null : value > page.baseline ? 'rise' : value < page.baseline ? 'fall' : 'same';
    const outcome = value === null || pausedDuring ? 'interrupted' : observed === page.expect ? 'expected' : 'surprise';
    const ts = page.check_after;
    db.prepare('UPDATE wonder_pages SET result = ?, outcome = ?, resolved_at = ? WHERE id = ? AND outcome IS NULL')
      .run(value, outcome, ts, page.id);
    const label = subjectLabel(db, page.subject);
    const summary = outcome === 'interrupted'
      ? `The test of "${page.question}" was interrupted before it could be read.`
      : `Checked ${label}: it went from ${page.baseline} to ${value}. The guess "${page.guess}" ${outcome === 'expected' ? 'held up this time' : 'did not match what happened'}.`;
    repo.addEvent(db, { ts, kind: 'wonder_checked', summary, data: { pageId: page.id, outcome }, source: 'world' });
    repo.addMemories(db, [{ text: summary, importance: outcome === 'surprise' ? 0.75 : 0.55 }], ts);
  }
  return due.length;
}

/**
 * Settles water minutes and pond hours up to `nowMs`. Must run inside a transaction.
 * Returns true when something a viewer would notice changed.
 */
function settleInner(db: Db, ctx: WeatherContext, nowMs: number): boolean {
  let { water, life, cover } = loadState(db, nowMs);
  const meadowRaw = repo.getMeta(db, 'meadow_life');
  let meadow: MeadowLife = meadowRaw ? JSON.parse(meadowRaw) as MeadowLife : initialMeadowLife(life.hour);
  // Lamps set out around the Hollow draw night moths away from the meadow flowers.
  const lampsLit = (db.prepare(`SELECT COUNT(*) AS n FROM home_items WHERE kind = 'lamp' AND spot IS NOT NULL AND spot != 'shelf'`).get() as { n: number }).n;
  let parts = listParts(db);
  const coverBand = (c: PatchCover) => PATCH_IDS.map(id => Math.floor(c[id] / 10)).join();
  const before = JSON.stringify([parts, Math.round(life.moonfin), coverBand(cover)]);
  let shaded = shadedPatches(cover);
  const endMinute = Math.floor(nowMs / MINUTE_MS);
  const floorMinute = Math.floor((nowMs - MAX_LANDSCAPE_CATCHUP_MS) / MINUTE_MS);
  if (water.minute < floorMinute) water = { ...water, minute: floorMinute };
  if (life.hour < Math.floor(floorMinute / 60)) life = { ...life, hour: Math.floor(floorMinute / 60) };
  const events: StepEvent[] = [];
  const nextCheckStmt = db.prepare('SELECT MIN(check_after) AS t FROM wonder_pages WHERE outcome IS NULL');
  const nextCheck = () => { const t = (nextCheckStmt.get() as { t: string | null }).t; return t ? Date.parse(t) : Infinity; };
  let checkAt = nextCheck();
  let resolved = 0;
  while (water.minute < endMinute) {
    if (water.minute * MINUTE_MS >= checkAt) {
      resolved += resolveWonders(db, water, parts, water.minute * MINUTE_MS);
      checkAt = nextCheck();
    }
    const resume = pausedUntil(db, water.minute * MINUTE_MS);
    if (resume !== null) {
      // Pauses freeze the world: skip straight to the resume minute.
      const to = Math.min(endMinute, Math.ceil(resume / MINUTE_MS));
      water = { ...water, minute: Math.max(water.minute + 1, to) };
      life = { ...life, hour: Math.max(life.hour, Math.floor(water.minute / 60)) };
      meadow = { ...meadow, hour: Math.max(meadow.hour, life.hour) };
      continue;
    }
    const r = stepWatershed(water, parts, rainDrops(ctx, water.minute), evaporates(ctx, water.minute), shaded);
    water = r.state; parts = r.parts; events.push(...r.events);
    while ((life.hour + 1) * 60 <= water.minute) {
      const midMs = life.hour * HOUR_MS + HOUR_MS / 2;
      const sky = computeSky(ctx, midMs);
      const activeLaws = getActivePhysicalLaws(db);
      const tempC = effectiveTemperature(sky.weather.temperature, activeLaws);
      const frozen = effectivePondFrozen(sky.pondFrozen, activeLaws);
      const light = Math.max(0, sky.bodies.sun.altitude) * (1 - sky.weather.cloudCover * 0.6);
      if (meadow.hour <= life.hour) {
        meadow = stepMeadowLife({ ...meadow, hour: life.hour }, {
          light, night: sky.bodies.sun.altitude <= 0, meadowCover: cover.meadow, ridgeCover: cover.ridge,
          temperature: tempC, lampsLit,
        });
      }
      life = stepPondLife(life, { light, water: water.patches.pond, frozen, reedCover: cover.reed_bank },
        heronVisits(ctx.seed, life.hour, water.patches.pond));
      cover = stepCover(cover, water.patches, light, tempC);
      shaded = shadedPatches(cover);
    }
  }
  const update = db.prepare('UPDATE world_parts SET contents = ?, active = ? WHERE id = ?');
  for (const p of parts) update.run(p.contents, p.active ? 1 : 0, p.id);
  saveState(db, water, life, cover);
  repo.setMeta(db, 'meadow_life', JSON.stringify(meadow));
  // Record only a few notable moments per settlement so a rainy day cannot flood the history.
  const firstFull = new Map<number, StepEvent>();
  for (const e of events) if (e.kind === 'vessel_full' && !firstFull.has(e.partId)) firstFull.set(e.partId, e);
  const notable = [...events.filter(e => e.kind === 'bell').slice(-6), ...[...firstFull.values()].slice(0, 4)]
    .sort((a, b) => a.minute - b.minute);
  for (const e of notable) {
    const part = parts.find(p => p.id === e.partId);
    if (!part) continue;
    repo.addEvent(db, {
      ts: new Date(e.minute * MINUTE_MS).toISOString(),
      kind: e.kind === 'bell' ? 'part_bell' : 'part_full',
      summary: e.kind === 'bell' ? `${part.name} rang by itself.` : `${part.name} filled to the brim and began to spill.`,
      data: { partId: part.id }, source: 'world',
    });
  }
  resolved += resolveWonders(db, water, parts, nowMs);
  return resolved > 0 || events.length > 0 || before !== JSON.stringify([parts, Math.round(life.moonfin), coverBand(cover)]);
}

export function settleWatershed(db: Db, ctx: WeatherContext, nowMs: number): boolean {
  return transactional(db, () => settleInner(db, ctx, nowMs));
}

export function watershedView(db: Db, nowMs: number): WatershedView {
  const { water, life, cover } = loadState(db, nowMs);
  const meadowRaw = repo.getMeta(db, 'meadow_life');
  const meadow = meadowRaw ? JSON.parse(meadowRaw) as MeadowLife : initialMeadowLife(life.hour);
  return {
    meadowLife: {
      honeyPuffs: Math.round(meadow.honeyPuffs), wickmoths: Math.round(meadow.wickmoths), fruit: Math.round(meadow.fruit),
      visibleByDay: visiblePollinators(meadow, false), visibleByNight: visiblePollinators(meadow, true),
    },
    patches: water.patches,
    cover: Object.fromEntries(PATCH_IDS.map(id => [id, Math.round(cover[id])])) as PatchCover,
    ledger: water.ledger,
    parts: listParts(db),
    pondLife: {
      film: Math.round(life.film), grazers: Math.round(life.grazers), moonfin: Math.round(life.moonfin),
      herons: life.herons, visibleMoonfin: visibleMoonfin(life),
    },
  };
}

/** Applies a resident's install or remove inside the wake transaction. Returns an event summary or a refusal. */
export function applyMake(db: Db, req: MakeRequest, nowMs: number, creatureName: string): { ok: boolean; summary: string } {
  const ts = new Date(nowMs).toISOString();
  const parts = listParts(db);
  if (req.action === 'remove') {
    const part = parts.find(p => p.id === req.part_id);
    if (!part) return { ok: false, summary: `${creatureName} looked for a part that is not there.` };
    const { water, life } = loadState(db, nowMs);
    // Whatever the part held goes back onto its patch rather than vanishing.
    water.patches[part.patch] += part.contents;
    saveState(db, water, life);
    db.prepare('UPDATE world_parts SET removed_at = ?, contents = 0 WHERE id = ?').run(ts, part.id);
    return { ok: true, summary: `${creatureName} took apart ${part.name}${part.contents ? `, tipping ${part.contents} drops onto ${PATCH_META[part.patch]?.name ?? part.patch}` : ''}.` };
  }
  if (parts.length >= MAX_PARTS) return { ok: false, summary: `${creatureName} had no room left for another part and left the idea as a sketch.` };
  const patch = PLACE_PATCH[req.at as PlaceId];
  const link = req.link_to ?? null;
  if (link !== null && !parts.some(p => p.id === link)) {
    return { ok: false, summary: `${creatureName} tried to connect ${req.name} to a part that is not there.` };
  }
  const shape = req.kind === 'collector' ? req.shape ?? 'flat' : null;
  const result = db.prepare(`INSERT INTO world_parts (kind, patch, name, link_id, created_at, installed_at, shape)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run(req.kind, patch, req.name.slice(0, 40), link, ts, ts, shape);
  return { ok: true, summary: `${creatureName} installed ${req.name}, a ${shape ? `${shape} ` : ''}${PART_META[req.kind]?.label ?? req.kind}, on ${PATCH_META[patch]?.name ?? 'the clearing'} (part ${Number(result.lastInsertRowid)}).` };
}

/** Writes a Wonder Book page with its prediction and baseline before anything is measured. */
export function addWonder(db: Db, req: WonderRequest, nowMs: number): { ok: boolean; summary: string } {
  const { water } = loadState(db, nowMs);
  const baseline = subjectValue(water, listParts(db), req.watch);
  if (baseline === null) return { ok: false, summary: 'A question pointed at something that is not there.' };
  const open = db.prepare('SELECT COUNT(*) AS n FROM wonder_pages WHERE outcome IS NULL').get() as { n: number };
  if (open.n >= WONDER_OPEN_LIMIT) return { ok: false, summary: 'Too many open questions already; this one waits.' };
  const same = db.prepare('SELECT 1 FROM wonder_pages WHERE outcome IS NULL AND subject = ? AND expect = ?').get(req.watch, req.expect);
  if (same) return { ok: false, summary: 'That question is already waiting to be checked.' };
  const ts = new Date(nowMs).toISOString();
  db.prepare(`INSERT INTO wonder_pages (created_at, question, guess, subject, expect, baseline, check_after)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run(ts, req.question, req.guess, req.watch, req.expect, baseline,
    new Date(nowMs + req.hours * HOUR_MS).toISOString());
  return { ok: true, summary: `Wrote in the Wonder Book: "${req.question}" Guess: ${req.guess}` };
}

export function listWonderPages(db: Db, limit = 24): WonderPage[] {
  const rows = db.prepare(`SELECT id, created_at, question, guess, subject, expect, baseline, check_after, result, outcome, resolved_at
    FROM wonder_pages ORDER BY id DESC LIMIT ?`).all(limit) as unknown as Record<string, unknown>[];
  return rows.map(r => ({
    id: r.id as number, createdAt: r.created_at as string, question: r.question as string, guess: r.guess as string,
    subject: r.subject as string, subjectLabel: subjectLabel(db, r.subject as string), expect: r.expect as WonderPage['expect'],
    baseline: r.baseline as number, checkAfter: r.check_after as string, result: r.result as number | null,
    outcome: r.outcome as WonderPage['outcome'], resolvedAt: r.resolved_at as string | null,
  }));
}

/** Short lines the resident can perceive: water levels, its parts, open questions. */
export function describeWatershedForWake(db: Db, nowMs: number): string {
  const view = watershedView(db, nowMs);
  const growth = (c: number) => (c >= 75 ? 'lush' : c >= 45 ? 'green' : c >= 20 ? 'thin' : 'parched');
  const levels = PATCH_IDS.map(id => `${PATCH_META[id].name} holds ${view.patches[id]} drops${id === 'pond' ? '' : ` and looks ${growth(view.cover[id])}`}`).join('; ');
  const parts = view.parts.length
    ? view.parts.map(p => `- part ${p.id}: ${p.name} (${p.kind}) on ${PATCH_META[p.patch]?.name ?? p.patch}${p.linkId ? `, linked to part ${p.linkId}` : ''}${p.shape ? `, ${p.shape}` : ''}${p.kind === 'vessel' ? `, holding ${p.contents}/${PART_META.vessel.capacity}` : ''}${p.active ? ', raised' : ''}`).join('\n')
    : '- (you have not installed any working parts)';
  const openCount = (db.prepare('SELECT COUNT(*) AS n FROM wonder_pages WHERE outcome IS NULL').get() as { n: number }).n;
  const open = listWonderPages(db, 6).filter(p => p.outcome === null)
    .map(p => `- waiting to check: "${p.question}" (${p.subjectLabel}, guessed ${p.expect})`).join('\n');
  const full = openCount >= WONDER_OPEN_LIMIT ? '\nThe Wonder Book is full — no new question can be added until one resolves.' : '';
  const fish = view.pondLife.visibleMoonfin === 0 ? 'no moonfin shadows in the pond lately' : `${view.pondLife.visibleMoonfin} moonfin shadows in the pond`;
  const berries = view.meadowLife.fruit === 0 ? 'no berries on the meadow shrubs' : `${view.meadowLife.fruit} berries on the meadow shrubs`;
  return `Water: ${levels}. You notice ${fish}${view.pondLife.herons ? ' and a heron waiting in the shallows' : ''}, and ${berries}.\nYour working parts:\n${parts}${openCount > 0 ? `\nOpen questions in your Wonder Book (${openCount}/${WONDER_OPEN_LIMIT} open):\n${open}${full}` : ''}`;
}
