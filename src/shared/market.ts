/**
 * Pure local market, gifts, and private valuation logic.
 * Every resident estimates value from their own needs, stock scarcity, and preferences.
 * A resident may decline any trade at zero cost; accepted swaps settle atomically.
 */
import {
  GOOD_META,
  MARKET_GOODS,
  type CompanionNeeds,
  type CompanionPreferences,
  type MarketGood,
} from './residents';

export type MarketOfferStatus = 'open' | 'accepted' | 'declined' | 'cancelled' | 'expired';

export interface InventoryLot {
  ownerKey: string; // 'founder' | 'companion:<id>'
  item: MarketGood;
  qty: number;
  reserved: number;
}

export interface MarketOffer {
  id: number;
  offerKey: string; // stable idempotent ID
  sellerKey: string;
  sellerName: string;
  buyerKey: string | null; // null = open to any resident at the market blanket
  giveItem: MarketGood;
  giveQty: number;
  wantItem: MarketGood;
  wantQty: number;
  status: MarketOfferStatus;
  declineReason: string | null;
  createdAt: string;
  expiresAt: string;
  resolvedAt: string | null;
}

export interface MarketTransfer {
  id: number;
  transferKey: string;
  kind: 'barter' | 'gift';
  offerId: number | null;
  fromKey: string;
  fromName: string;
  toKey: string;
  toName: string;
  item: MarketGood;
  qty: number;
  counterItem: MarketGood | null;
  counterQty: number | null;
  note: string | null;
  createdAt: string;
}

export interface MarketView {
  offers: MarketOffer[];
  recentTransfers: MarketTransfer[];
  founderStock: Record<MarketGood, number>;
}

export type TradeRequest =
  | {
      action: 'offer';
      give: MarketGood;
      give_qty: number;
      want: MarketGood;
      want_qty: number;
      to?: string;
    }
  | { action: 'accept'; offer_id: number }
  | { action: 'decline'; offer_id: number; reason?: string }
  | { action: 'cancel'; offer_id: number }
  | { action: 'gift'; to: string; item: MarketGood; qty: number; note?: string };

/**
 * Private marginal value of one unit of `item` for a resident given their needs,
 * current available stock, and preferences. No universal price!
 */
export function privateUnitValue(
  item: MarketGood,
  stock: Record<MarketGood, number>,
  needs: CompanionNeeds,
  prefs: CompanionPreferences,
): number {
  const have = Math.max(0, stock[item] ?? 0);
  const needKind = GOOD_META[item].baseNeed;
  const needUrgency = (100 - needs[needKind]) / 100; // 0..1, higher when more urgent
  const scarcity = have === 0 ? 1.8 : have === 1 ? 1.25 : have >= 4 ? 0.6 : 0.9;
  const prefBoost = prefs.favoriteGood === item ? 1.25 : 1.0;
  return Number(((1.0 + needUrgency * 1.4) * scarcity * prefBoost).toFixed(3));
}

export interface OfferEvaluation {
  accept: boolean;
  reason: string;
  gainScore: number;
}

/**
 * Evaluates an open offer from the prospective buyer's point of view.
 * Buyer receives `offer.giveItem * offer.giveQty` and gives `offer.wantItem * offer.wantQty`.
 * Returns `accept: false` when the buyer lacks stock, doesn't want the item, or the
 * trade feels unfavorable relative to their caution and generosity.
 */
export function evaluateOfferForResident(params: {
  offer: Pick<MarketOffer, 'giveItem' | 'giveQty' | 'wantItem' | 'wantQty'>;
  availableStock: Record<MarketGood, number>;
  needs: CompanionNeeds;
  prefs: CompanionPreferences;
}): OfferEvaluation {
  const { offer, availableStock, needs, prefs } = params;
  const haveWanted = availableStock[offer.wantItem] ?? 0;
  if (haveWanted < offer.wantQty) {
    return {
      accept: false,
      reason: `not enough ${GOOD_META[offer.wantItem].label} to spare`,
      gainScore: -1,
    };
  }
  // Never give away the very last unit of a critically needed good unless receiving something even more urgent.
  const receiveVal = privateUnitValue(offer.giveItem, availableStock, needs, prefs) * offer.giveQty;
  const giveVal = privateUnitValue(offer.wantItem, availableStock, needs, prefs) * offer.wantQty;
  // Cautious residents demand a clearer surplus; generous ones accept closer to even.
  const threshold = 0.85 + (prefs.caution - prefs.generosity) * 0.004;
  const ratio = giveVal > 0 ? receiveVal / giveVal : 2;
  if (ratio >= threshold) {
    return {
      accept: true,
      reason: `glad to swap ${offer.wantQty} ${offer.wantItem} for ${offer.giveQty} ${offer.giveItem}`,
      gainScore: Number((receiveVal - giveVal).toFixed(3)),
    };
  }
  return {
    accept: false,
    reason: `declined: ${offer.wantQty} ${offer.wantItem} feels too steep for ${offer.giveQty} ${offer.giveItem}`,
    gainScore: Number((receiveVal - giveVal).toFixed(3)),
  };
}

/**
 * Detects if a companion has a real shortage (a needed good at 0 stock with urgent need)
 * and a surplus good (available >= 2) they could offer at the local market blanket.
 */
export function detectShortageAndSurplus(
  availableStock: Record<MarketGood, number>,
  needs: CompanionNeeds,
): { shortage: MarketGood; surplus: MarketGood } | null {
  let shortage: MarketGood | null = null;
  let highestUrgency = 0;

  for (const good of MARKET_GOODS) {
    const have = availableStock[good] ?? 0;
    const needKind = GOOD_META[good].baseNeed;
    const urgency = 100 - needs[needKind];
    if (have === 0 && urgency >= 45 && urgency > highestUrgency) {
      shortage = good;
      highestUrgency = urgency;
    }
  }
  if (!shortage) return null;

  let surplus: MarketGood | null = null;
  let maxSpare = 1;
  for (const good of MARKET_GOODS) {
    if (good === shortage) continue;
    const have = availableStock[good] ?? 0;
    if (have >= 2 && have > maxSpare) {
      surplus = good;
      maxSpare = have;
    }
  }
  if (!surplus) return null;
  return { shortage, surplus };
}
