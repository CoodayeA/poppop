/**
 * Server persistence for optional aging, atomic farewell & estate succession,
 * dependent guardianship, and read-only Echoes.
 */
import type { Db } from './db';
import { transactional } from './db';
import * as repo from './repo';
import type { PlaceId } from '../shared/catalog';
import {
  DEFAULT_MORTALITY_POLICY,
  deriveLifePassage,
  type LifePassage,
  type MortalityPolicy,
  type ResidentLifecycle,
  type WorldEcho,
} from '../shared/lifecycle';
import { addStock, cancelMarketOffer, getTotalStock, listOpenOffers, removeUnreservedStock } from './market';
import { MARKET_GOODS } from '../shared/residents';
import { adoptResident, listLineages } from './lineage';
import { recordChronicle } from './chronicle';

interface LifecycleRow {
  resident_key: string;
  display_name: string;
  seasons_lived: number;
  passage: string;
  successor_key: string | null;
  departed_at: string | null;
  updated_at: string;
}

interface EchoRow {
  id: number;
  echo_key: string;
  resident_key: string;
  resident_name: string;
  place: string;
  trigger_season: string;
  gesture: string;
  created_at: string;
}

export function getMortalityPolicy(db: Db): MortalityPolicy {
  const raw = repo.getMeta(db, 'mortality_policy');
  if (!raw) return { ...DEFAULT_MORTALITY_POLICY };
  try {
    return { ...DEFAULT_MORTALITY_POLICY, ...(JSON.parse(raw) as Partial<MortalityPolicy>) };
  } catch {
    return { ...DEFAULT_MORTALITY_POLICY };
  }
}

export function setMortalityPolicy(db: Db, patch: Partial<MortalityPolicy>): MortalityPolicy {
  const next = { ...getMortalityPolicy(db), ...patch };
  repo.setMeta(db, 'mortality_policy', JSON.stringify(next));
  return next;
}

function mapLifecycle(r: LifecycleRow): ResidentLifecycle {
  return {
    residentKey: r.resident_key,
    displayName: r.display_name,
    seasonsLived: r.seasons_lived,
    passage: r.passage as LifePassage,
    successorKey: r.successor_key,
    departedAt: r.departed_at,
    updatedAt: r.updated_at,
  };
}

function mapEcho(r: EchoRow): WorldEcho {
  return {
    id: r.id,
    echoKey: r.echo_key,
    residentKey: r.resident_key,
    residentName: r.resident_name,
    place: r.place as PlaceId,
    triggerSeason: r.trigger_season,
    gesture: r.gesture,
    label: 'echo',
    createdAt: r.created_at,
  };
}

export function getLifecycle(db: Db, residentKey: string): ResidentLifecycle | null {
  const row = db
    .prepare('SELECT * FROM resident_lifecycles WHERE resident_key = ?')
    .get(residentKey) as unknown as LifecycleRow | undefined;
  return row ? mapLifecycle(row) : null;
}

export function ensureLifecycle(
  db: Db,
  residentKey: string,
  displayName: string,
  seasonsLived = 4,
  ts = new Date().toISOString(),
): ResidentLifecycle {
  const existing = getLifecycle(db, residentKey);
  if (existing) return existing;
  const policy = getMortalityPolicy(db);
  const passage = deriveLifePassage(seasonsLived, policy, false);
  db.prepare(
    `INSERT OR IGNORE INTO resident_lifecycles (
      resident_key, display_name, seasons_lived, passage, successor_key, departed_at, updated_at
    ) VALUES (?, ?, ?, ?, NULL, NULL, ?)`,
  ).run(residentKey, displayName.slice(0, 40), seasonsLived, passage, ts);
  return getLifecycle(db, residentKey)!;
}

/** Advances a resident's simulated seasons lived. Never departs automatically in an ageless world. */
export function advanceResidentSeasons(
  db: Db,
  residentKey: string,
  deltaSeasons: number,
  nowMs: number,
): ResidentLifecycle | null {
  const cur = getLifecycle(db, residentKey);
  if (!cur || cur.passage === 'departed') return cur;
  const policy = getMortalityPolicy(db);
  const nextSeasons = Math.max(0, cur.seasonsLived + deltaSeasons);
  const nextPassage = deriveLifePassage(nextSeasons, policy, false);
  const ts = new Date(nowMs).toISOString();
  db.prepare('UPDATE resident_lifecycles SET seasons_lived = ?, passage = ?, updated_at = ? WHERE resident_key = ?').run(
    nextSeasons,
    nextPassage,
    ts,
    residentKey,
  );
  return getLifecycle(db, residentKey);
}

export function listEchoes(db: Db): WorldEcho[] {
  const rows = db.prepare('SELECT * FROM world_echoes ORDER BY id DESC LIMIT 12').all() as unknown as EchoRow[];
  return rows.map(mapEcho);
}

/**
 * Resolves a gentle farewell departure EXACTLY ONCE in a single transaction:
 * - Refuses if the world is ageless (`finiteLives: false`) or already departed
 * - Unwinds all open market offers (releasing reserved stock)
 * - Transfers estate stock to the successor with zero duplication
 * - Assigns a willing surviving guardian to any dependents
 * - Records a read-only Echo (if continuityRule === 'echoes') and a Chronicle entry
 * - NEVER leaks private memories to the successor
 */
export function resolveFarewellDeparture(
  db: Db,
  input: {
    residentKey: string;
    successorKey: string;
    successorName: string;
    place: PlaceId;
    gesture: string;
    triggerSeason?: string;
    nowMs: number;
  },
): { ok: boolean; echo?: WorldEcho | null; transferredItems: number; reason?: string } {
  return transactional(db, () => {
    const policy = getMortalityPolicy(db);
    if (!policy.finiteLives) {
      return { ok: false, transferredItems: 0, reason: 'This world is ageless; natural farewell is disabled.' };
    }
    const lc = getLifecycle(db, input.residentKey);
    if (!lc) return { ok: false, transferredItems: 0, reason: 'Resident lifecycle not found.' };
    if (lc.passage === 'departed') {
      return { ok: false, transferredItems: 0, reason: 'Farewell was already resolved.' };
    }
    if (lc.passage !== 'farewell') {
      return { ok: false, transferredItems: 0, reason: 'Resident is not in a farewell season.' };
    }

    const ts = new Date(input.nowMs).toISOString();

    // 1. Unwind all open market offers owned by this resident (releases reservations cleanly)
    for (const offer of listOpenOffers(db)) {
      if (offer.sellerKey === input.residentKey) {
        cancelMarketOffer(db, { offerId: offer.id, sellerKey: input.residentKey, nowMs: input.nowMs });
      }
    }

    // 2. Transfer estate stock atomically to successor (exact conservation, zero duplication)
    const stock = getTotalStock(db, input.residentKey);
    let transferredItems = 0;
    for (const good of MARKET_GOODS) {
      const qty = stock[good] ?? 0;
      if (qty > 0 && removeUnreservedStock(db, input.residentKey, good, qty, ts)) {
        addStock(db, input.successorKey, good, qty, ts);
        transferredItems += qty;
      }
    }

    // 3. Assign surviving guardian to any dependents cared for by this resident
    for (const lin of listLineages(db)) {
      if (lin.residentKey !== input.residentKey && lin.careParents.includes(input.residentKey)) {
        adoptResident(db, {
          childKey: lin.residentKey,
          guardianKey: input.successorKey,
          nowMs: input.nowMs,
        });
      }
    }

    // 4. Mark departed (and retire companion row if applicable)
    db.prepare(
      "UPDATE resident_lifecycles SET passage = 'departed', successor_key = ?, departed_at = ?, updated_at = ? WHERE resident_key = ?",
    ).run(input.successorKey, ts, ts, input.residentKey);

    if (input.residentKey.startsWith('companion:')) {
      const compId = Number(input.residentKey.split(':')[1]);
      if (Number.isFinite(compId)) {
        db.prepare("UPDATE companions SET status = 'departed' WHERE id = ?").run(compId);
      }
    }

    // 5. Record read-only Echo if world continuity rule is 'echoes'
    let echo: WorldEcho | null = null;
    if (policy.continuityRule === 'echoes') {
      const echoKey = `echo:${input.residentKey}`;
      db.prepare(
        `INSERT OR IGNORE INTO world_echoes (
          echo_key, resident_key, resident_name, place, trigger_season, gesture, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        echoKey,
        input.residentKey,
        lc.displayName,
        input.place,
        input.triggerSeason ?? 'autumn',
        input.gesture.slice(0, 180),
        ts,
      );
      const row = db.prepare('SELECT * FROM world_echoes WHERE echo_key = ?').get(echoKey) as unknown as EchoRow;
      echo = mapEcho(row);
    }

    recordChronicle(db, {
      entryKey: `farewell:${input.residentKey}`,
      ts,
      kind: 'household',
      place: input.place,
      participants: [lc.displayName, input.successorName],
      cause: `After ${lc.seasonsLived} seasons, ${lc.displayName} reached a gentle farewell.`,
      outcome: `${lc.displayName} left ${transferredItems} keepsake/supply unit(s) to ${input.successorName}${echo ? ' and left a quiet echo behind' : ''}.`,
      witnessScope: 'public',
    });

    return { ok: true, echo, transferredItems };
  });
}
