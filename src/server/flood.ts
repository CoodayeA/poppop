/**
 * Server settlement for seasonal succession, the floodable reed bank, refuge,
 * and post-flood repair / reinforcement works.
 */
import type { Db } from './db';
import { transactional } from './db';
import * as repo from './repo';
import { computeSky, MAX_LANDSCAPE_CATCHUP_MS, type WeatherContext } from '../shared/world-clock';
import { HOUR_MS } from '../shared/pond-life';
import {
  evaluateFloodExposure,
  FLOOD_GRACE_MS,
  initialSuccession,
  rollFloodHazard,
  stepSuccessionHour,
  type BankProtection,
  type FloodEventRecord,
  type SuccessionState,
} from '../shared/flood';
import { watershedView } from './watershed';
import { recordChronicle } from './chronicle';
import { listCompanionStates, saveCompanionState } from './residents';
import { PLACES } from '../shared/catalog';

const SLOT_MS = 2 * HOUR_MS; // matches 2-hour weather slots

interface BankWorkRow {
  id: number;
  kind: string;
  builder_key: string;
  builder_name: string;
  created_at: string;
}

interface FloodRow {
  id: number;
  event_key: string;
  ts: string;
  slot_index: number;
  hazard_intensity: number;
  bank_height: number;
  raised_shelves: number;
  damaged_units: number;
  path_closed: number;
  repaired: number;
  cause: string;
  outcome: string;
}

export function loadSuccession(db: Db): SuccessionState {
  const raw = repo.getMeta(db, 'patch_succession');
  if (!raw) return initialSuccession();
  try {
    return JSON.parse(raw) as SuccessionState;
  } catch {
    return initialSuccession();
  }
}

export function saveSuccession(db: Db, state: SuccessionState): void {
  repo.setMeta(db, 'patch_succession', JSON.stringify(state));
}

export function getBankProtection(db: Db): BankProtection {
  const works = (
    db.prepare('SELECT id, kind, builder_key, builder_name, created_at FROM bank_works ORDER BY id ASC').all() as unknown as BankWorkRow[]
  ).map((r) => ({
    id: r.id,
    kind: r.kind as 'levee' | 'raised_shelf' | 'repair_path',
    builderKey: r.builder_key,
    builderName: r.builder_name,
    createdAt: r.created_at,
  }));
  const bankHeight = Math.min(4, works.filter((w) => w.kind === 'levee').length);
  const raisedShelves = Math.min(4, works.filter((w) => w.kind === 'raised_shelf').length);
  const latestFlood = db
    .prepare('SELECT * FROM flood_events ORDER BY id DESC LIMIT 1')
    .get() as unknown as FloodRow | undefined;
  const latestRepair = works.filter((w) => w.kind === 'repair_path' || w.kind === 'levee').slice(-1)[0];
  const pathClosed = Boolean(latestFlood && latestFlood.path_closed === 1 && latestFlood.repaired === 0);
  return {
    bankHeight,
    raisedShelves,
    pathClosed,
    lastFloodAtMs: latestFlood ? Date.parse(latestFlood.ts) : null,
    lastRepairAtMs: latestRepair ? Date.parse(latestRepair.createdAt) : null,
    works,
  };
}

export function listFloodEvents(db: Db, limit = 10): FloodEventRecord[] {
  const rows = db
    .prepare('SELECT * FROM flood_events ORDER BY id DESC LIMIT ?')
    .all(Math.max(1, Math.min(30, limit))) as unknown as FloodRow[];
  return rows.map((r) => ({
    id: r.id,
    eventKey: r.event_key,
    ts: r.ts,
    slotIndex: r.slot_index,
    hazardIntensity: r.hazard_intensity,
    bankHeight: r.bank_height,
    raisedShelves: r.raised_shelves,
    damagedUnits: r.damaged_units,
    pathClosed: r.path_closed === 1,
    repaired: r.repaired === 1,
    cause: r.cause,
    outcome: r.outcome,
  }));
}

/**
 * Records a resident-built bank reinforcement (`levee`, `raised_shelf`, or `repair_path`).
 * Reopens a closed low crossing and records a durable Chronicle entry.
 */
export function applyBankWork(
  db: Db,
  input: {
    kind: 'levee' | 'raised_shelf' | 'repair_path';
    builderKey: string;
    builderName: string;
    nowMs: number;
  },
): { ok: boolean; summary: string } {
  const ts = new Date(input.nowMs).toISOString();
  const cur = getBankProtection(db);
  if (input.kind === 'levee' && cur.bankHeight >= 4) {
    return { ok: false, summary: 'The reed bank embankment is already as high as the valley allows.' };
  }
  if (input.kind === 'raised_shelf' && cur.raisedShelves >= 4) {
    return { ok: false, summary: 'The raised drying shelves are already full height.' };
  }
  const res = db
    .prepare('INSERT INTO bank_works (kind, builder_key, builder_name, created_at) VALUES (?, ?, ?, ?)')
    .run(input.kind, input.builderKey, input.builderName, ts);
  const workId = Number(res.lastInsertRowid);

  if (input.kind === 'repair_path' || input.kind === 'levee') {
    db.prepare('UPDATE flood_events SET repaired = 1 WHERE path_closed = 1 AND repaired = 0').run();
  }

  const label =
    input.kind === 'levee'
      ? 'raised the reed bank with a stone-and-turf levee'
      : input.kind === 'raised_shelf'
        ? 'built a raised shelf above the high-water mark'
        : 'repaired the washed-out crossing by the reed bank';
  const summary = `${input.builderName} ${label}.`;

  recordChronicle(db, {
    entryKey: `bank_work:${workId}`,
    ts,
    kind: 'recovery',
    place: 'pond',
    participants: [input.builderName],
    cause: cur.lastFloodAtMs ? 'After high water reached the low reed bank' : 'Preparing the low bank against future rain',
    outcome: summary,
    witnessScope: 'public',
  });
  repo.addEvent(db, { ts, kind: 'bank_recovery', summary, data: { workId, kind: input.kind }, source: 'world' });
  return { ok: true, summary };
}

/**
 * Evaluates a single flood hazard slot deterministically.
 * Moves any companions near the reed bank/pond to safe refuge at the Hollow; never harms a named life.
 */
export function resolveFloodSlot(
  db: Db,
  params: {
    seed: number;
    slotIndex: number;
    upstreamWater: number;
    heavyRain: boolean;
    nowMs: number;
    /** Optional explicit hazard intensity override for deterministic equal-seed tests. */
    forceHazardIntensity?: number;
  },
): FloodEventRecord | null {
  const eventKey = `flood:${params.slotIndex}`;
  const existing = db
    .prepare('SELECT * FROM flood_events WHERE event_key = ?')
    .get(eventKey) as unknown as FloodRow | undefined;
  if (existing) {
    return listFloodEvents(db, 30).find((e) => e.eventKey === eventKey) ?? null;
  }

  const prot = getBankProtection(db);
  const inGracePeriod =
    params.forceHazardIntensity === undefined &&
    prot.lastFloodAtMs !== null &&
    params.nowMs - prot.lastFloodAtMs < FLOOD_GRACE_MS;

  const hazardIntensity =
    params.forceHazardIntensity !== undefined
      ? params.forceHazardIntensity
      : rollFloodHazard({
          seed: params.seed,
          slotIndex: params.slotIndex,
          upstreamWater: params.upstreamWater,
          heavyRain: params.heavyRain,
          inGracePeriod,
        });

  if (hazardIntensity <= 0) return null;

  // Exposed units: total loose reeds/clay/berries stored by residents (gentle, capped at 4)
  const stockRow = db
    .prepare("SELECT COALESCE(SUM(qty - reserved), 0) AS n FROM resident_inventory WHERE item IN ('reeds','clay','berries')")
    .get() as { n: number };
  const exposedUnits = Math.min(6, Number(stockRow.n ?? 0));

  const exposure = evaluateFloodExposure({
    hazardIntensity,
    bankHeight: prot.bankHeight,
    raisedShelves: prot.raisedShelves,
    exposedUnits,
  });

  const ts = new Date(params.nowMs).toISOString();

  // Gentle refuge: move any companion near the pond to the Hollow without harming anyone.
  const refuge = PLACES.hollow.nav;
  for (const st of listCompanionStates(db).values()) {
    if (st.place === 'pond') {
      st.place = 'hollow';
      st.x = refuge.x;
      st.z = refuge.z;
      st.mood = 'alert';
      st.knowledge = [
        ...st.knowledge.slice(-11),
        { ts, fact: 'High water surged across the reed bank; took shelter at the Hollow.', source: 'witnessed' },
      ];
      saveCompanionState(db, st);
    }
  }

  // Apply gentle material loss only if exposed & unprotected
  let remainingLoss = exposure.damagedUnits;
  if (remainingLoss > 0) {
    const lots = db
      .prepare(
        "SELECT owner_key, item, qty, reserved FROM resident_inventory WHERE item IN ('reeds','clay','berries') AND (qty - reserved) > 0 ORDER BY owner_key, item",
      )
      .all() as unknown as { owner_key: string; item: string; qty: number; reserved: number }[];
    for (const lot of lots) {
      if (remainingLoss <= 0) break;
      const take = Math.min(remainingLoss, lot.qty - lot.reserved);
      if (take > 0) {
        db.prepare('UPDATE resident_inventory SET qty = qty - ?, updated_at = ? WHERE owner_key = ? AND item = ?').run(
          take,
          ts,
          lot.owner_key,
          lot.item,
        );
        remainingLoss -= take;
      }
    }
  }

  const cause = `Heavy rain on saturated upstream ground (intensity ${hazardIntensity}, bank height ${prot.bankHeight}, raised shelves ${prot.raisedShelves}).`;
  const outcome =
    exposure.overflowDepth === 0
      ? `High water pressed against the raised reed bank and held; nothing was lost.`
      : exposure.damagedUnits > 0
        ? `Water topped the reed bank, closed the low crossing, and swept away ${exposure.damagedUnits} unstored bundle${exposure.damagedUnits === 1 ? '' : 's'}. Everyone reached dry ground safely.`
        : `Water spilled briefly over the reed bank${exposure.pathClosed ? ' and muddied the crossing' : ''}, but raised shelves kept stored goods dry.`;

  db.prepare(
    `INSERT INTO flood_events (
      event_key, ts, slot_index, hazard_intensity, bank_height, raised_shelves,
      damaged_units, path_closed, repaired, cause, outcome
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    eventKey,
    ts,
    params.slotIndex,
    hazardIntensity,
    prot.bankHeight,
    prot.raisedShelves,
    exposure.damagedUnits,
    exposure.pathClosed ? 1 : 0,
    exposure.pathClosed ? 0 : 1,
    cause,
    outcome,
  );

  recordChronicle(db, {
    entryKey: eventKey,
    ts,
    kind: 'flood',
    place: 'pond',
    participants: ['the reed bank'],
    cause,
    outcome,
    witnessScope: 'public',
  });
  repo.addEvent(db, { ts, kind: 'flood', summary: outcome, data: { eventKey, hazardIntensity, damaged: exposure.damagedUnits }, source: 'world' });

  return listFloodEvents(db, 1)[0] ?? null;
}

/**
 * Advances hourly seasonal succession and checks due flood slots up to `nowMs`.
 * Also lets independent companions repair/reinforce the bank after a flood!
 */
export function settleVillageEcologyAndFloods(db: Db, ctx: WeatherContext, nowMs: number): boolean {
  return transactional(db, () => {
    const view = watershedView(db, nowMs);
    let succession = loadSuccession(db);
    const lastHourRaw = repo.getMeta(db, 'succession_last_hour');
    const endHour = Math.floor(nowMs / HOUR_MS);
    const floorHour = Math.floor((nowMs - MAX_LANDSCAPE_CATCHUP_MS) / HOUR_MS);
    let hour = lastHourRaw ? Math.max(floorHour, Number(lastHourRaw)) : endHour;
    let changed = false;

    while (hour < endHour) {
      hour += 1;
      const ms = hour * HOUR_MS;
      const footfall: Partial<Record<'ridge' | 'meadow' | 'reed_bank', number>> = {};
      for (const st of listCompanionStates(db).values()) {
        if (st.place === 'garden' || st.place === 'bench') footfall.meadow = (footfall.meadow ?? 0) + 1;
        else if (st.place === 'old_tree') footfall.ridge = (footfall.ridge ?? 0) + 1;
        else if (st.place === 'pond') footfall.reed_bank = (footfall.reed_bank ?? 0) + 1;
      }
      const stepped = stepSuccessionHour(succession, view.patches, view.cover, footfall);
      succession = stepped.state;
      for (const tr of stepped.transitions) {
        const ts = new Date(ms).toISOString();
        recordChronicle(db, {
          entryKey: `succession:${tr.patch}:${tr.to}:${hour}`,
          ts,
          kind: 'succession',
          place: tr.patch === 'reed_bank' ? 'pond' : tr.patch === 'ridge' ? 'old_tree' : 'garden',
          cause: `Sustained local moisture and footfall on ${tr.patch.replace(/_/g, ' ')}.`,
          outcome: `The ${tr.patch.replace(/_/g, ' ')} gradually shifted from ${tr.from} to ${tr.to}.`,
          witnessScope: 'public',
        });
        changed = true;
      }

      // Check flood slot on every 2-hour boundary
      if (hour % 2 === 0) {
        const slotIndex = Math.floor(ms / SLOT_MS);
        const sky = computeSky(ctx, ms);
        const heavyRain = sky.weather.condition === 'storm' || sky.weather.condition === 'rain';
        const upstream = view.patches.ridge + view.patches.meadow + view.patches.reed_bank;
        const flood = resolveFloodSlot(db, {
          seed: ctx.seed,
          slotIndex,
          upstreamWater: upstream,
          heavyRain,
          nowMs: ms,
        });
        if (flood) changed = true;
      }
    }

    saveSuccession(db, succession);
    repo.setMeta(db, 'succession_last_hour', String(endHour));

    // Autonomous post-flood recovery: if a flood closed the crossing or caused damage,
    // a companion who experienced it repairs & reinforces the bank on their own!
    const prot = getBankProtection(db);
    if (prot.pathClosed) {
      const companions = repo.listCompanions(db, 16);
      if (companions.length > 0) {
        const builder = companions[endHour % companions.length];
        const kind = prot.bankHeight < 2 ? 'levee' : 'repair_path';
        const res = applyBankWork(db, {
          kind,
          builderKey: `companion:${builder.id}`,
          builderName: builder.name,
          nowMs,
        });
        if (res.ok) changed = true;
      }
    }

    return changed;
  });
}
