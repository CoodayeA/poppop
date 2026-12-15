/**
 * Server settlement for independent companions: lazy migration of existing companions
 * without changing their identity or home, minute-step errands, and autonomous local
 * market trading (including while the founder sleeps and with zero viewers connected).
 */
import type { Db } from './db';
import { transactional } from './db';
import * as repo from './repo';
import type { PlaceId } from '../shared/catalog';
import { computeSky, legacyWeather, MAX_LANDSCAPE_CATCHUP_MS, type WeatherContext } from '../shared/world-clock';
import { MINUTE_MS } from '../shared/watershed';
import {
  deriveInitialCompanionState,
  starterInventoryForCompanion,
  stepCompanion,
  type CompanionErrand,
  type CompanionKnowledgeItem,
  type CompanionLiveState,
  type CompanionNeeds,
  type CompanionPreferences,
  type MarketGood,
} from '../shared/residents';
import { detectShortageAndSurplus, evaluateOfferForResident } from '../shared/market';
import {
  acceptMarketOffer,
  addStock,
  declineMarketOffer,
  expireStaleOffers,
  getAvailableStock,
  listOpenOffers,
  postMarketOffer,
  removeUnreservedStock,
} from './market';

interface CompanionStateDbRow {
  companion_id: number;
  x: number;
  z: number;
  place: string;
  mood: string;
  needs_json: string;
  preferences_json: string;
  knowledge_json: string;
  errand_json: string;
  last_step_minute: number;
}

function mapState(r: CompanionStateDbRow): CompanionLiveState {
  return {
    companionId: r.companion_id,
    x: r.x,
    z: r.z,
    place: r.place as PlaceId,
    mood: r.mood,
    needs: JSON.parse(r.needs_json) as CompanionNeeds,
    preferences: JSON.parse(r.preferences_json) as CompanionPreferences,
    knowledge: JSON.parse(r.knowledge_json) as CompanionKnowledgeItem[],
    errand: JSON.parse(r.errand_json) as CompanionErrand,
    lastStepMinute: r.last_step_minute,
  };
}

export function saveCompanionState(db: Db, st: CompanionLiveState): void {
  db.prepare(
    `INSERT INTO companion_state (
      companion_id, x, z, place, mood, needs_json, preferences_json, knowledge_json, errand_json, last_step_minute
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(companion_id) DO UPDATE SET
      x = excluded.x,
      z = excluded.z,
      place = excluded.place,
      mood = excluded.mood,
      needs_json = excluded.needs_json,
      preferences_json = excluded.preferences_json,
      knowledge_json = excluded.knowledge_json,
      errand_json = excluded.errand_json,
      last_step_minute = excluded.last_step_minute`,
  ).run(
    st.companionId,
    st.x,
    st.z,
    st.place,
    st.mood,
    JSON.stringify(st.needs),
    JSON.stringify(st.preferences),
    JSON.stringify(st.knowledge.slice(-12)),
    JSON.stringify(st.errand),
    st.lastStepMinute,
  );
}

/**
 * Lazily migrates any existing companion row to have persistent independent state and
 * starter stock without ever modifying its id, name, body, palette, outfit, or home.
 */
export function ensureCompanionStates(db: Db, seed: number, nowMs: number): Map<number, CompanionLiveState> {
  const companions = repo.listCompanions(db, 32);
  const ts = new Date(nowMs).toISOString();
  const out = new Map<number, CompanionLiveState>();
  for (const c of companions) {
    const existing = db
      .prepare('SELECT * FROM companion_state WHERE companion_id = ?')
      .get(c.id) as CompanionStateDbRow | undefined;
    if (existing) {
      out.set(c.id, mapState(existing));
      continue;
    }
    const init = deriveInitialCompanionState({
      companionId: c.id,
      seed,
      homeX: c.homeX,
      homeZ: c.homeZ,
      role: c.role,
      nowMs,
    });
    saveCompanionState(db, init);
    const ownerKey = `companion:${c.id}`;
    const hasLots = (
      db.prepare('SELECT COUNT(*) AS n FROM resident_inventory WHERE owner_key = ?').get(ownerKey) as { n: number }
    ).n;
    if (hasLots === 0) {
      const starter = starterInventoryForCompanion(c.id, init.preferences.favoriteGood);
      for (const [item, qty] of Object.entries(starter)) {
        if (qty > 0) addStock(db, ownerKey, item as MarketGood, qty, ts);
      }
    }
    out.set(c.id, init);
  }
  return out;
}

export function listCompanionStates(db: Db): Map<number, CompanionLiveState> {
  const rows = db.prepare('SELECT * FROM companion_state').all() as unknown as CompanionStateDbRow[];
  const out = new Map<number, CompanionLiveState>();
  for (const r of rows) out.set(r.companion_id, mapState(r));
  return out;
}

/**
 * Settles independent companions and autonomous local market activity up to `nowMs`.
 * Zero paid model calls. Runs even while the founder sleeps and with zero viewers connected.
 */
function settleResidentsInner(db: Db, ctx: WeatherContext, nowMs: number): boolean {
  const companions = repo.listCompanions(db, 32);
  if (companions.length === 0) {
    expireStaleOffers(db, nowMs);
    return false;
  }

  const states = ensureCompanionStates(db, ctx.seed, nowMs);
  const endMinute = Math.floor(nowMs / MINUTE_MS);
  const floorMinute = Math.floor((nowMs - MAX_LANDSCAPE_CATCHUP_MS) / MINUTE_MS);
  const pauseStmt = db.prepare(
    'SELECT resumed_at_ms AS r FROM landscape_pause_intervals WHERE paused_at_ms <= ? AND resumed_at_ms > ? ORDER BY resumed_at_ms DESC LIMIT 1',
  );

  let changed = false;

  // Determine earliest minute to catch up across companions
  let minMinute = endMinute;
  for (const st of states.values()) {
    const start = Math.max(floorMinute, st.lastStepMinute);
    if (start < minMinute) minMinute = start;
  }

  let minute = minMinute;
  while (minute < endMinute) {
    minute += 1;
    const ms = minute * MINUTE_MS;
    const paused = pauseStmt.get(ms, ms) as { r: number } | undefined;
    if (paused) {
      minute = Math.min(endMinute, Math.ceil(paused.r / MINUTE_MS));
      for (const st of states.values()) {
        if (st.lastStepMinute < minute) st.lastStepMinute = minute;
      }
      continue;
    }

    const ts = new Date(ms).toISOString();
    const sky = computeSky(ctx, ms);
    const isNight = sky.bodies.sun.altitude <= 0;
    const isRainy = legacyWeather(sky.weather.condition) === 'rain';

    if (expireStaleOffers(db, ms) > 0) changed = true;
    const openOffers = listOpenOffers(db);

    for (const c of companions) {
      const st = states.get(c.id)!;
      if (st.lastStepMinute >= minute) continue;
      const ownerKey = `companion:${c.id}`;
      const inv = getAvailableStock(db, ownerKey);
      const otherAtBench =
        companions.find((o) => o.id !== c.id && states.get(o.id)?.place === 'bench')?.name ?? null;

      const stepped = stepCompanion({
        state: st,
        homeX: c.homeX,
        homeZ: c.homeZ,
        inventory: inv,
        seed: ctx.seed,
        minute,
        isNight,
        isRainy,
        hasOpenMarketOffers: openOffers.some((o) => o.sellerKey !== ownerKey),
        otherCompanionAtBench: otherAtBench,
      });
      states.set(c.id, stepped.state);
      if (stepped.gathered) {
        addStock(db, ownerKey, stepped.gathered.good, stepped.gathered.qty, ts);
        changed = true;
      }
      if (stepped.consumed) {
        removeUnreservedStock(db, ownerKey, stepped.consumed.good, stepped.consumed.qty, ts);
        changed = true;
      }
    }

    // Autonomous local market evaluation every 5 minutes (works while founder sleeps!)
    if (minute % 5 === 0) {
      // 1. Evaluate open offers addressed to any companion or open to all
      const currentOpen = listOpenOffers(db);
      for (const offer of currentOpen) {
        // Rotate evaluation order deterministically by minute so no actor always wins by id order
        const offset = minute % companions.length;
        const ordered = [...companions.slice(offset), ...companions.slice(0, offset)];
        for (const buyer of ordered) {
          const buyerKey = `companion:${buyer.id}`;
          if (offer.sellerKey === buyerKey) continue;
          if (offer.buyerKey && offer.buyerKey !== buyerKey) continue;
          const buyerState = states.get(buyer.id)!;
          const stock = getAvailableStock(db, buyerKey);
          const evalResult = evaluateOfferForResident({
            offer,
            availableStock: stock,
            needs: buyerState.needs,
            prefs: buyerState.preferences,
          });
          if (evalResult.accept) {
            const res = acceptMarketOffer(db, {
              offerId: offer.id,
              buyerKey,
              buyerName: buyer.name,
              nowMs: ms,
            });
            if (res.ok) {
              buyerState.knowledge = [
                ...buyerState.knowledge.slice(-11),
                { ts, fact: `Traded with ${offer.sellerName} for ${offer.giveQty} ${offer.giveItem}.`, source: 'witnessed' },
              ];
              // Relieve the solved need slightly
              if (offer.giveItem === 'berries') buyerState.needs.food = Math.min(100, buyerState.needs.food + 20);
              if (offer.giveItem === 'wood' || offer.giveItem === 'lantern' || offer.giveItem === 'mat') {
                buyerState.needs.warmth = Math.min(100, buyerState.needs.warmth + 20);
              }
              if (offer.giveItem === 'reeds' || offer.giveItem === 'clay' || offer.giveItem === 'cup') {
                buyerState.needs.craft = Math.min(100, buyerState.needs.craft + 20);
              }
              // Also relieve seller's need if seller is a companion
              if (offer.sellerKey.startsWith('companion:')) {
                const sellerId = Number(offer.sellerKey.split(':')[1]);
                const sellerState = states.get(sellerId);
                if (sellerState) {
                  sellerState.knowledge = [
                    ...sellerState.knowledge.slice(-11),
                    { ts, fact: `${buyer.name} accepted my trade for ${offer.wantQty} ${offer.wantItem}.`, source: 'witnessed' },
                  ];
                  if (offer.wantItem === 'berries') sellerState.needs.food = Math.min(100, sellerState.needs.food + 20);
                  if (offer.wantItem === 'wood' || offer.wantItem === 'lantern' || offer.wantItem === 'mat') {
                    sellerState.needs.warmth = Math.min(100, sellerState.needs.warmth + 20);
                  }
                  if (offer.wantItem === 'reeds' || offer.wantItem === 'clay' || offer.wantItem === 'cup') {
                    sellerState.needs.craft = Math.min(100, sellerState.needs.craft + 20);
                  }
                }
              }
              changed = true;
              break;
            }
          } else if (offer.buyerKey === buyerKey) {
            // Direct offer declined cleanly at zero cost
            const declined = declineMarketOffer(db, {
              offerId: offer.id,
              declinerKey: buyerKey,
              declinerName: buyer.name,
              reason: evalResult.reason,
              nowMs: ms,
            });
            if (declined.ok) {
              buyerState.knowledge = [
                ...buyerState.knowledge.slice(-11),
                { ts, fact: `Declined ${offer.sellerName}'s trade (${evalResult.reason}).`, source: 'witnessed' },
              ];
              changed = true;
              break;
            }
          }
        }
      }

      // 2. Companions with a shortage + surplus post an offer at the local market blanket
      const stillOpen = listOpenOffers(db);
      for (const c of companions) {
        const sellerKey = `companion:${c.id}`;
        if (stillOpen.some((o) => o.sellerKey === sellerKey)) continue;
        const st = states.get(c.id)!;
        const stock = getAvailableStock(db, sellerKey);
        const pair = detectShortageAndSurplus(stock, st.needs);
        if (!pair) continue;
        const posted = postMarketOffer(db, {
          offerKey: `auto:${sellerKey}:${Math.floor(minute / 30)}:${pair.surplus}:${pair.shortage}`,
          sellerKey,
          sellerName: c.name,
          giveItem: pair.surplus,
          giveQty: 1,
          wantItem: pair.shortage,
          wantQty: 1,
          nowMs: ms,
        });
        if (posted.ok) changed = true;
      }
    }
  }

  for (const st of states.values()) saveCompanionState(db, st);
  return changed;
}

export function settleResidents(db: Db, ctx: WeatherContext, nowMs: number): boolean {
  return transactional(db, () => settleResidentsInner(db, ctx, nowMs));
}

export function describeCompanionsForWake(db: Db): string {
  const companions = repo.listCompanions(db, 16);
  if (companions.length === 0) return '';
  const states = listCompanionStates(db);
  return companions
    .map((c) => {
      const st = states.get(c.id);
      if (!st) return `- ${c.name} (${c.role}) [companion:${c.id}]`;
      return `- ${c.name} (${c.role}, mood: ${st.mood}) [companion:${c.id}] near ${st.place.replace(/_/g, ' ')}: ${st.errand.note}`;
    })
    .join('\n');
}
