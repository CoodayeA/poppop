/**
 * Atomic object custody, gifts, and local barter market.
 * Every lot tracks qty and reserved (0 <= reserved <= qty).
 * Offers reserve seller stock on creation, release it on decline/cancel/expiry,
 * and settle both sides inside one SQLite transaction so items can never be
 * duplicated or lost on simultaneous accepts, refusal, or restart.
 */
import type { Db } from './db';
import { transactional } from './db';
import * as repo from './repo';
import { GOOD_META, MARKET_GOODS, type MarketGood } from '../shared/residents';
import type {
  InventoryLot,
  MarketOffer,
  MarketOfferStatus,
  MarketTransfer,
  MarketView,
  TradeRequest,
} from '../shared/market';

interface OfferDbRow {
  id: number;
  offer_key: string;
  seller_key: string;
  seller_name: string;
  buyer_key: string | null;
  give_item: string;
  give_qty: number;
  want_item: string;
  want_qty: number;
  status: string;
  decline_reason: string | null;
  created_at: string;
  expires_at: string;
  resolved_at: string | null;
}

interface TransferDbRow {
  id: number;
  transfer_key: string;
  kind: string;
  offer_id: number | null;
  from_key: string;
  from_name: string;
  to_key: string;
  to_name: string;
  item: string;
  qty: number;
  counter_item: string | null;
  counter_qty: number | null;
  note: string | null;
  created_at: string;
}

function mapOffer(r: OfferDbRow): MarketOffer {
  return {
    id: r.id,
    offerKey: r.offer_key,
    sellerKey: r.seller_key,
    sellerName: r.seller_name,
    buyerKey: r.buyer_key,
    giveItem: r.give_item as MarketGood,
    giveQty: r.give_qty,
    wantItem: r.want_item as MarketGood,
    wantQty: r.want_qty,
    status: r.status as MarketOfferStatus,
    declineReason: r.decline_reason,
    createdAt: r.created_at,
    expiresAt: r.expires_at,
    resolvedAt: r.resolved_at,
  };
}

function mapTransfer(r: TransferDbRow): MarketTransfer {
  return {
    id: r.id,
    transferKey: r.transfer_key,
    kind: r.kind as 'barter' | 'gift',
    offerId: r.offer_id,
    fromKey: r.from_key,
    fromName: r.from_name,
    toKey: r.to_key,
    toName: r.to_name,
    item: r.item as MarketGood,
    qty: r.qty,
    counterItem: r.counter_item as MarketGood | null,
    counterQty: r.counter_qty,
    note: r.note,
    createdAt: r.created_at,
  };
}

export function emptyStock(): Record<MarketGood, number> {
  return { reeds: 0, berries: 0, clay: 0, wood: 0, lantern: 0, cup: 0, mat: 0 };
}

export function getResidentLots(db: Db, ownerKey: string): InventoryLot[] {
  const rows = db
    .prepare('SELECT owner_key, item, qty, reserved FROM resident_inventory WHERE owner_key = ?')
    .all(ownerKey) as unknown as { owner_key: string; item: string; qty: number; reserved: number }[];
  return rows.map((r) => ({
    ownerKey: r.owner_key,
    item: r.item as MarketGood,
    qty: r.qty,
    reserved: r.reserved,
  }));
}

export function getAvailableStock(db: Db, ownerKey: string): Record<MarketGood, number> {
  const stock = emptyStock();
  for (const lot of getResidentLots(db, ownerKey)) {
    if (lot.item in stock) stock[lot.item] = Math.max(0, lot.qty - lot.reserved);
  }
  return stock;
}

export function getTotalStock(db: Db, ownerKey: string): Record<MarketGood, number> {
  const stock = emptyStock();
  for (const lot of getResidentLots(db, ownerKey)) {
    if (lot.item in stock) stock[lot.item] = lot.qty;
  }
  return stock;
}

/** Ensures founder starts with a small starter stock once, without overwriting existing saves. */
export function ensureFounderStarterStock(db: Db, ts = new Date().toISOString()): void {
  const count = (
    db.prepare("SELECT COUNT(*) AS n FROM resident_inventory WHERE owner_key = 'founder'").get() as { n: number }
  ).n;
  if (count > 0) return;
  addStock(db, 'founder', 'berries', 2, ts);
  addStock(db, 'founder', 'reeds', 2, ts);
  addStock(db, 'founder', 'wood', 1, ts);
}

export function addStock(
  db: Db,
  ownerKey: string,
  item: MarketGood,
  delta: number,
  ts = new Date().toISOString(),
): void {
  if (delta <= 0) return;
  db.prepare(
    `INSERT INTO resident_inventory (owner_key, item, qty, reserved, updated_at)
     VALUES (?, ?, ?, 0, ?)
     ON CONFLICT(owner_key, item) DO UPDATE SET
       qty = qty + excluded.qty,
       updated_at = excluded.updated_at`,
  ).run(ownerKey, item, delta, ts);
}

export function removeUnreservedStock(
  db: Db,
  ownerKey: string,
  item: MarketGood,
  qty: number,
  ts = new Date().toISOString(),
): boolean {
  if (qty <= 0) return false;
  const res = db
    .prepare(
      `UPDATE resident_inventory
       SET qty = qty - ?, updated_at = ?
       WHERE owner_key = ? AND item = ? AND (qty - reserved) >= ?`,
    )
    .run(qty, ts, ownerKey, item, qty);
  return Number(res.changes) > 0;
}

function reserveStock(db: Db, ownerKey: string, item: MarketGood, qty: number, ts: string): boolean {
  const res = db
    .prepare(
      `UPDATE resident_inventory
       SET reserved = reserved + ?, updated_at = ?
       WHERE owner_key = ? AND item = ? AND (qty - reserved) >= ?`,
    )
    .run(qty, ts, ownerKey, item, qty);
  return Number(res.changes) > 0;
}

function releaseReservation(db: Db, ownerKey: string, item: MarketGood, qty: number, ts: string): void {
  db.prepare(
    `UPDATE resident_inventory
     SET reserved = MAX(0, reserved - ?), updated_at = ?
     WHERE owner_key = ? AND item = ?`,
  ).run(qty, ts, ownerKey, item);
}

function consumeReserved(db: Db, ownerKey: string, item: MarketGood, qty: number, ts: string): boolean {
  const res = db
    .prepare(
      `UPDATE resident_inventory
       SET qty = qty - ?, reserved = reserved - ?, updated_at = ?
       WHERE owner_key = ? AND item = ? AND reserved >= ? AND qty >= ?`,
    )
    .run(qty, qty, ts, ownerKey, item, qty, qty);
  return Number(res.changes) > 0;
}

export function listOpenOffers(db: Db): MarketOffer[] {
  const rows = db
    .prepare("SELECT * FROM market_offers WHERE status = 'open' ORDER BY id ASC")
    .all() as unknown as OfferDbRow[];
  return rows.map(mapOffer);
}

export function listRecentOffers(db: Db, limit = 16): MarketOffer[] {
  const rows = db
    .prepare('SELECT * FROM market_offers ORDER BY id DESC LIMIT ?')
    .all(Math.max(1, Math.min(50, limit))) as unknown as OfferDbRow[];
  return rows.map(mapOffer);
}

export function listRecentTransfers(db: Db, limit = 16): MarketTransfer[] {
  const rows = db
    .prepare('SELECT * FROM market_transfers ORDER BY id DESC LIMIT ?')
    .all(Math.max(1, Math.min(50, limit))) as unknown as TransferDbRow[];
  return rows.map(mapTransfer);
}

/**
 * Posts a barter offer and reserves the seller's offered items atomically.
 * Idempotent on `offerKey`.
 */
export function postMarketOffer(
  db: Db,
  input: {
    offerKey: string;
    sellerKey: string;
    sellerName: string;
    buyerKey?: string | null;
    giveItem: MarketGood;
    giveQty: number;
    wantItem: MarketGood;
    wantQty: number;
    nowMs: number;
    ttlMs?: number;
  },
): { ok: boolean; offer?: MarketOffer; reason?: string } {
  if (input.giveItem === input.wantItem) return { ok: false, reason: 'Cannot swap an item for itself.' };
  if (input.giveQty <= 0 || input.wantQty <= 0) return { ok: false, reason: 'Quantities must be positive.' };
  const ts = new Date(input.nowMs).toISOString();
  const expiresAt = new Date(input.nowMs + (input.ttlMs ?? 6 * 3600_000)).toISOString();

  const existing = db.prepare('SELECT * FROM market_offers WHERE offer_key = ?').get(input.offerKey) as
    | OfferDbRow
    | undefined;
  if (existing) return { ok: true, offer: mapOffer(existing) };

  if (!reserveStock(db, input.sellerKey, input.giveItem, input.giveQty, ts)) {
    return { ok: false, reason: `${input.sellerName} does not have ${input.giveQty} ${input.giveItem} available.` };
  }

  const res = db
    .prepare(
      `INSERT INTO market_offers (
        offer_key, seller_key, seller_name, buyer_key, give_item, give_qty,
        want_item, want_qty, status, created_at, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`,
    )
    .run(
      input.offerKey,
      input.sellerKey,
      input.sellerName,
      input.buyerKey ?? null,
      input.giveItem,
      input.giveQty,
      input.wantItem,
      input.wantQty,
      ts,
      expiresAt,
    );
  const row = db.prepare('SELECT * FROM market_offers WHERE id = ?').get(Number(res.lastInsertRowid)) as unknown as OfferDbRow;
  return { ok: true, offer: mapOffer(row) };
}

/**
 * Accepts an open offer atomically. Validates both sides, moves reserved seller stock
 * to buyer and unreserved buyer stock to seller, marks offer accepted, and writes a
 * durable transfer record — all in one transaction. Safe against simultaneous accepts.
 */
export function acceptMarketOffer(
  db: Db,
  input: { offerId: number; buyerKey: string; buyerName: string; nowMs: number },
): { ok: boolean; transfer?: MarketTransfer; reason?: string } {
  const ts = new Date(input.nowMs).toISOString();
  const row = db.prepare('SELECT * FROM market_offers WHERE id = ?').get(input.offerId) as OfferDbRow | undefined;
  if (!row) return { ok: false, reason: 'Offer not found.' };
  if (row.status !== 'open') return { ok: false, reason: `Offer is already ${row.status}.` };
  if (row.seller_key === input.buyerKey) return { ok: false, reason: 'Cannot accept your own offer.' };
  if (row.buyer_key && row.buyer_key !== input.buyerKey) return { ok: false, reason: 'Offer was addressed to someone else.' };
  if (Date.parse(row.expires_at) <= input.nowMs) return { ok: false, reason: 'Offer has expired.' };

  // Revalidate buyer stock and atomically claim the offer first.
  const claim = db
    .prepare("UPDATE market_offers SET status = 'accepted', buyer_key = ?, resolved_at = ? WHERE id = ? AND status = 'open'")
    .run(input.buyerKey, ts, row.id);
  if (Number(claim.changes) === 0) return { ok: false, reason: 'Offer was already settled.' };

  if (!removeUnreservedStock(db, input.buyerKey, row.want_item as MarketGood, row.want_qty, ts)) {
    // Roll back offer status cleanly by throwing if in transaction, or reverting directly.
    db.prepare("UPDATE market_offers SET status = 'open', buyer_key = ?, resolved_at = NULL WHERE id = ?").run(
      row.buyer_key,
      row.id,
    );
    return { ok: false, reason: `${input.buyerName} lacks ${row.want_qty} ${row.want_item}.` };
  }

  if (!consumeReserved(db, row.seller_key, row.give_item as MarketGood, row.give_qty, ts)) {
    // Restore buyer stock and offer status
    addStock(db, input.buyerKey, row.want_item as MarketGood, row.want_qty, ts);
    db.prepare("UPDATE market_offers SET status = 'open', buyer_key = ?, resolved_at = NULL WHERE id = ?").run(
      row.buyer_key,
      row.id,
    );
    return { ok: false, reason: 'Seller reservation was missing.' };
  }

  addStock(db, input.buyerKey, row.give_item as MarketGood, row.give_qty, ts);
  addStock(db, row.seller_key, row.want_item as MarketGood, row.want_qty, ts);

  const transferKey = `barter:${row.offer_key}`;
  db.prepare(
    `INSERT OR IGNORE INTO market_transfers (
      transfer_key, kind, offer_id, from_key, from_name, to_key, to_name,
      item, qty, counter_item, counter_qty, note, created_at
    ) VALUES (?, 'barter', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    transferKey,
    row.id,
    row.seller_key,
    row.seller_name,
    input.buyerKey,
    input.buyerName,
    row.give_item,
    row.give_qty,
    row.want_item,
    row.want_qty,
    `${row.seller_name} traded ${row.give_qty} ${row.give_item} to ${input.buyerName} for ${row.want_qty} ${row.want_item}.`,
    ts,
  );
  const transferRow = db
    .prepare('SELECT * FROM market_transfers WHERE transfer_key = ?')
    .get(transferKey) as unknown as TransferDbRow;

  repo.addEvent(db, {
    ts,
    kind: 'market_trade',
    summary: `${row.seller_name} and ${input.buyerName} swapped ${row.give_qty} ${GOOD_META[row.give_item as MarketGood]?.label ?? row.give_item} for ${row.want_qty} ${GOOD_META[row.want_item as MarketGood]?.label ?? row.want_item}.`,
    data: { offerId: row.id, seller: row.seller_key, buyer: input.buyerKey },
    source: 'world',
  });

  return { ok: true, transfer: mapTransfer(transferRow) };
}

/**
 * Declines an open offer. Releases the seller's reservation cleanly and costs nothing.
 */
export function declineMarketOffer(
  db: Db,
  input: { offerId: number; declinerKey: string; declinerName: string; reason?: string; nowMs: number },
): { ok: boolean; reason?: string } {
  const ts = new Date(input.nowMs).toISOString();
  const row = db.prepare('SELECT * FROM market_offers WHERE id = ?').get(input.offerId) as OfferDbRow | undefined;
  if (!row) return { ok: false, reason: 'Offer not found.' };
  if (row.status !== 'open') return { ok: false, reason: `Offer is already ${row.status}.` };

  const declineReason = (input.reason ?? `${input.declinerName} declined the trade.`).slice(0, 160);
  const res = db
    .prepare("UPDATE market_offers SET status = 'declined', decline_reason = ?, resolved_at = ? WHERE id = ? AND status = 'open'")
    .run(declineReason, ts, row.id);
  if (Number(res.changes) === 0) return { ok: false, reason: 'Offer already settled.' };

  releaseReservation(db, row.seller_key, row.give_item as MarketGood, row.give_qty, ts);
  repo.addEvent(db, {
    ts,
    kind: 'market_declined',
    summary: `${input.declinerName} declined ${row.seller_name}'s offer of ${row.give_qty} ${row.give_item} for ${row.want_qty} ${row.want_item}.`,
    data: { offerId: row.id, decliner: input.declinerKey },
    source: 'world',
  });
  return { ok: true };
}

/** Cancels the seller's own open offer and releases its reservation. */
export function cancelMarketOffer(
  db: Db,
  input: { offerId: number; sellerKey: string; nowMs: number },
): { ok: boolean; reason?: string } {
  const ts = new Date(input.nowMs).toISOString();
  const row = db.prepare('SELECT * FROM market_offers WHERE id = ?').get(input.offerId) as OfferDbRow | undefined;
  if (!row || row.seller_key !== input.sellerKey) return { ok: false, reason: 'Offer not found.' };
  if (row.status !== 'open') return { ok: false, reason: `Offer is already ${row.status}.` };
  db.prepare("UPDATE market_offers SET status = 'cancelled', resolved_at = ? WHERE id = ? AND status = 'open'").run(
    ts,
    row.id,
  );
  releaseReservation(db, row.seller_key, row.give_item as MarketGood, row.give_qty, ts);
  return { ok: true };
}

/** Expires stale open offers and releases their reservations. */
export function expireStaleOffers(db: Db, nowMs: number): number {
  const ts = new Date(nowMs).toISOString();
  const stale = db
    .prepare("SELECT * FROM market_offers WHERE status = 'open' AND expires_at <= ?")
    .all(ts) as unknown as OfferDbRow[];
  for (const row of stale) {
    const res = db
      .prepare("UPDATE market_offers SET status = 'expired', resolved_at = ? WHERE id = ? AND status = 'open'")
      .run(ts, row.id);
    if (Number(res.changes) > 0) {
      releaseReservation(db, row.seller_key, row.give_item as MarketGood, row.give_qty, ts);
    }
  }
  return stale.length;
}

/** Gives an unreserved item with no strings attached. Atomic and idempotent on `transferKey`. */
export function giveGift(
  db: Db,
  input: {
    transferKey: string;
    fromKey: string;
    fromName: string;
    toKey: string;
    toName: string;
    item: MarketGood;
    qty: number;
    note?: string;
    nowMs: number;
  },
): { ok: boolean; transfer?: MarketTransfer; reason?: string } {
  if (input.qty <= 0) return { ok: false, reason: 'Gift quantity must be positive.' };
  if (input.fromKey === input.toKey) return { ok: false, reason: 'Cannot gift to yourself.' };
  const ts = new Date(input.nowMs).toISOString();
  const existing = db
    .prepare('SELECT * FROM market_transfers WHERE transfer_key = ?')
    .get(input.transferKey) as TransferDbRow | undefined;
  if (existing) return { ok: true, transfer: mapTransfer(existing) };

  if (!removeUnreservedStock(db, input.fromKey, input.item, input.qty, ts)) {
    return { ok: false, reason: `${input.fromName} does not have ${input.qty} ${input.item} to give.` };
  }
  addStock(db, input.toKey, input.item, input.qty, ts);
  db.prepare(
    `INSERT INTO market_transfers (
      transfer_key, kind, offer_id, from_key, from_name, to_key, to_name,
      item, qty, note, created_at
    ) VALUES (?, 'gift', NULL, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    input.transferKey,
    input.fromKey,
    input.fromName,
    input.toKey,
    input.toName,
    input.item,
    input.qty,
    input.note?.slice(0, 140) ?? null,
    ts,
  );
  const row = db
    .prepare('SELECT * FROM market_transfers WHERE transfer_key = ?')
    .get(input.transferKey) as unknown as TransferDbRow;
  repo.addEvent(db, {
    ts,
    kind: 'market_gift',
    summary: `${input.fromName} gave ${input.qty} ${GOOD_META[input.item].label} to ${input.toName}${input.note ? ` (“${input.note.slice(0, 80)}”)` : ''}.`,
    data: { from: input.fromKey, to: input.toKey, item: input.item, qty: input.qty },
    source: 'world',
  });
  return { ok: true, transfer: mapTransfer(row) };
}

/** Transactional wrappers for callers outside an existing transaction. */
export function acceptMarketOfferTx(
  db: Db,
  input: { offerId: number; buyerKey: string; buyerName: string; nowMs: number },
) {
  return transactional(db, () => acceptMarketOffer(db, input));
}

export function postMarketOfferTx(
  db: Db,
  input: Parameters<typeof postMarketOffer>[1],
) {
  return transactional(db, () => postMarketOffer(db, input));
}

export function declineMarketOfferTx(
  db: Db,
  input: Parameters<typeof declineMarketOffer>[1],
) {
  return transactional(db, () => declineMarketOffer(db, input));
}

export function giveGiftTx(db: Db, input: Parameters<typeof giveGift>[1]) {
  return transactional(db, () => giveGift(db, input));
}

/** Applies a founder's optional `trade` wake action inside the wake transaction. */
export function applyFounderTrade(
  db: Db,
  req: TradeRequest,
  nowMs: number,
  founderName: string,
): { ok: boolean; summary: string } {
  ensureFounderStarterStock(db, new Date(nowMs).toISOString());
  if (req.action === 'offer') {
    const res = postMarketOffer(db, {
      offerKey: `founder:${nowMs}:${req.give}:${req.want}`,
      sellerKey: 'founder',
      sellerName: founderName,
      buyerKey: req.to ?? null,
      giveItem: req.give,
      giveQty: req.give_qty,
      wantItem: req.want,
      wantQty: req.want_qty,
      nowMs,
    });
    return res.ok
      ? { ok: true, summary: `${founderName} laid out ${req.give_qty} ${req.give} at the market blanket, hoping for ${req.want_qty} ${req.want}.` }
      : { ok: false, summary: res.reason ?? 'Could not post offer.' };
  }
  if (req.action === 'accept') {
    const res = acceptMarketOffer(db, { offerId: req.offer_id, buyerKey: 'founder', buyerName: founderName, nowMs });
    return res.ok
      ? { ok: true, summary: res.transfer?.note ?? `${founderName} completed a trade.` }
      : { ok: false, summary: res.reason ?? 'Could not accept offer.' };
  }
  if (req.action === 'decline') {
    const res = declineMarketOffer(db, {
      offerId: req.offer_id,
      declinerKey: 'founder',
      declinerName: founderName,
      reason: req.reason,
      nowMs,
    });
    return res.ok
      ? { ok: true, summary: `${founderName} declined offer #${req.offer_id}.` }
      : { ok: false, summary: res.reason ?? 'Could not decline offer.' };
  }
  if (req.action === 'cancel') {
    const res = cancelMarketOffer(db, { offerId: req.offer_id, sellerKey: 'founder', nowMs });
    return res.ok
      ? { ok: true, summary: `${founderName} packed away offer #${req.offer_id}.` }
      : { ok: false, summary: res.reason ?? 'Could not cancel offer.' };
  }
  // gift
  const targetCompanion = req.to.startsWith('companion:')
    ? repo.listCompanions(db, 32).find((c) => `companion:${c.id}` === req.to)
    : null;
  if (!targetCompanion) return { ok: false, summary: `${founderName} looked for someone to gift to, but they were not here.` };
  const res = giveGift(db, {
    transferKey: `gift:founder:${nowMs}:${req.to}:${req.item}`,
    fromKey: 'founder',
    fromName: founderName,
    toKey: req.to,
    toName: targetCompanion.name,
    item: req.item,
    qty: req.qty,
    note: req.note,
    nowMs,
  });
  return res.ok
    ? { ok: true, summary: `${founderName} gifted ${req.qty} ${req.item} to ${targetCompanion.name}.` }
    : { ok: false, summary: res.reason ?? 'Could not give gift.' };
}

export function marketView(db: Db): MarketView {
  ensureFounderStarterStock(db);
  return {
    offers: listRecentOffers(db, 12),
    recentTransfers: listRecentTransfers(db, 12),
    founderStock: getAvailableStock(db, 'founder'),
  };
}

export function describeMarketForWake(db: Db): string {
  const view = marketView(db);
  const stockLine = MARKET_GOODS.filter((g) => view.founderStock[g] > 0)
    .map((g) => `${view.founderStock[g]} ${g}`)
    .join(', ');
  const open = view.offers.filter((o) => o.status === 'open');
  const openLines = open.length
    ? open
        .map(
          (o) =>
            `- offer #${o.id}: ${o.sellerName} offers ${o.giveQty} ${o.giveItem} for ${o.wantQty} ${o.wantItem}${o.buyerKey ? ` (for ${o.buyerKey})` : ''}`,
        )
        .join('\n')
    : '- (no open offers at the market blanket)';
  return `Your supplies: ${stockLine || 'none'}.\nMarket blanket:\n${openLines}`;
}
