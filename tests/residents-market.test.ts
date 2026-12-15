import { describe, expect, it } from 'vitest';
import { openMemoryDb } from '../src/server/db';
import * as repo from '../src/server/repo';
import type { WeatherContext } from '../src/shared/world-clock';
import { evaluateOfferForResident } from '../src/shared/market';
import {
  acceptMarketOfferTx,
  addStock,
  declineMarketOfferTx,
  getAvailableStock,
  getResidentLots,
  getTotalStock,
  giveGiftTx,
  listRecentOffers,
  listRecentTransfers,
  postMarketOfferTx,
} from '../src/server/market';
import { ensureCompanionStates, listCompanionStates, saveCompanionState, settleResidents } from '../src/server/residents';
import type { BodySpec } from '../src/shared/types';

const CTX: WeatherContext = { seed: 424242, biome: 'meadow', timezone: 'UTC' };

const BODY: BodySpec = {
  body: 'round',
  ears: 'pointed',
  wings: 'none',
  tail: 'bushy',
  horns: 'none',
  legs: 'two',
  pattern: 'spots',
  size: 'small',
};

describe('independent companions and local market (Milestone 3 gate)', () => {
  it('migrates existing companions without changing identity or home', () => {
    const db = openMemoryDb();
    const created = repo.createCompanion(db, {
      name: 'Pip',
      species: 'moss vole',
      role: 'lantern keeper',
      personality: 'steady and warm',
      body: BODY,
      palette: ['#d9a066', '#5b7a5e'],
      homeX: 3.5,
      homeZ: -2.25,
    });
    const t0 = Date.parse('2026-12-15T12:00:00Z');
    const states = ensureCompanionStates(db, CTX.seed, t0);
    const st = states.get(created.id);
    expect(st).toBeDefined();
    expect(st!.x).toBe(3.5);
    expect(st!.z).toBe(-2.25);

    const reloaded = repo.listCompanions(db, 16)[0];
    expect(reloaded.id).toBe(created.id);
    expect(reloaded.name).toBe('Pip');
    expect(reloaded.homeX).toBe(3.5);
    expect(reloaded.homeZ).toBe(-2.25);
    db.close();
  });

  it('lets a resident decline an unfavorable trade at zero cost and conserves all stock', () => {
    const db = openMemoryDb();
    const t0 = Date.parse('2026-12-15T12:00:00Z');
    addStock(db, 'founder', 'reeds', 3);
    addStock(db, 'companion:1', 'lantern', 1);

    // Founder offers 1 reed for companion:1's only lantern — steep/unfavorable
    const posted = postMarketOfferTx(db, {
      offerKey: 'test:steep:1',
      sellerKey: 'founder',
      sellerName: 'Mallow',
      buyerKey: 'companion:1',
      giveItem: 'reeds',
      giveQty: 1,
      wantItem: 'lantern',
      wantQty: 1,
      nowMs: t0,
    });
    expect(posted.ok).toBe(true);
    // Seller's 1 reed is reserved while open
    expect(getAvailableStock(db, 'founder').reeds).toBe(2);
    expect(getTotalStock(db, 'founder').reeds).toBe(3);

    // Companion evaluates and declines
    const evalRes = evaluateOfferForResident({
      offer: posted.offer!,
      availableStock: getAvailableStock(db, 'companion:1'),
      needs: { food: 70, warmth: 20, craft: 80, company: 70 },
      prefs: { favoriteGood: 'lantern', favoritePlace: 'hollow', generosity: 30, caution: 75 },
    });
    expect(evalRes.accept).toBe(false);

    const declined = declineMarketOfferTx(db, {
      offerId: posted.offer!.id,
      declinerKey: 'companion:1',
      declinerName: 'Pip',
      reason: evalRes.reason,
      nowMs: t0 + 60_000,
    });
    expect(declined.ok).toBe(true);

    // Refusal costs nothing: reservations released, totals completely unchanged
    expect(getAvailableStock(db, 'founder').reeds).toBe(3);
    expect(getTotalStock(db, 'founder').reeds).toBe(3);
    expect(getAvailableStock(db, 'companion:1').lantern).toBe(1);
    expect(getResidentLots(db, 'founder').every((l) => l.reserved === 0)).toBe(true);
    expect(listRecentTransfers(db).length).toBe(0);
    db.close();
  });

  it('settles atomic swaps once and prevents duplication on simultaneous accepts', () => {
    const db = openMemoryDb();
    const t0 = Date.parse('2026-12-15T12:00:00Z');
    addStock(db, 'companion:1', 'wood', 2);
    addStock(db, 'companion:2', 'berries', 2);
    addStock(db, 'companion:3', 'berries', 2);

    const posted = postMarketOfferTx(db, {
      offerKey: 'test:atomic:1',
      sellerKey: 'companion:1',
      sellerName: 'Pip',
      giveItem: 'wood',
      giveQty: 1,
      wantItem: 'berries',
      wantQty: 1,
      nowMs: t0,
    });
    expect(posted.ok).toBe(true);

    const first = acceptMarketOfferTx(db, {
      offerId: posted.offer!.id,
      buyerKey: 'companion:2',
      buyerName: 'Fern',
      nowMs: t0 + 1000,
    });
    const second = acceptMarketOfferTx(db, {
      offerId: posted.offer!.id,
      buyerKey: 'companion:3',
      buyerName: 'Bram',
      nowMs: t0 + 1001,
    });
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(false);

    // Total wood across all 3 residents = 2, total berries = 4 (exact conservation)
    const totalWood =
      getTotalStock(db, 'companion:1').wood +
      getTotalStock(db, 'companion:2').wood +
      getTotalStock(db, 'companion:3').wood;
    const totalBerries =
      getTotalStock(db, 'companion:1').berries +
      getTotalStock(db, 'companion:2').berries +
      getTotalStock(db, 'companion:3').berries;
    expect(totalWood).toBe(2);
    expect(totalBerries).toBe(4);
    expect(getTotalStock(db, 'companion:1').berries).toBe(1);
    expect(getTotalStock(db, 'companion:2').wood).toBe(1);
    expect(getTotalStock(db, 'companion:3').berries).toBe(2);
    db.close();
  });

  it('lets two companions solve a shortage while the founder sleeps with zero model calls', () => {
    const db = openMemoryDb();
    const t0 = Date.parse('2026-12-15T02:00:00Z'); // night, founder asleep

    const pip = repo.createCompanion(db, {
      name: 'Pip',
      species: 'moss vole',
      role: 'woodcutter',
      personality: 'generous',
      body: BODY,
      palette: ['#c88d55'],
      homeX: 2.5,
      homeZ: 1.5,
    });
    const fern = repo.createCompanion(db, {
      name: 'Fern',
      species: 'berry finch',
      role: 'forager',
      personality: 'practical',
      body: BODY,
      palette: ['#6ca06e'],
      homeX: -2.5,
      homeZ: -1.5,
    });

    const states = ensureCompanionStates(db, CTX.seed, t0);
    // Clear starter stock and create complementary shortages:
    // Pip is hungry (food=20, 0 berries) with surplus wood (3 wood).
    // Fern is chilly (warmth=20, 0 wood) with surplus berries (3 berries).
    db.exec('DELETE FROM resident_inventory');
    addStock(db, `companion:${pip.id}`, 'wood', 3);
    addStock(db, `companion:${fern.id}`, 'berries', 3);

    const pipState = states.get(pip.id)!;
    pipState.needs = { food: 20, warmth: 80, craft: 80, company: 80 };
    pipState.preferences = { ...pipState.preferences, generosity: 65, caution: 30 };
    saveCompanionState(db, pipState);

    const fernState = states.get(fern.id)!;
    fernState.needs = { food: 80, warmth: 20, craft: 80, company: 80 };
    fernState.preferences = { ...fernState.preferences, generosity: 65, caution: 30 };
    saveCompanionState(db, fernState);

    // Advance 20 simulated minutes with no viewers and no model calls (founder sleeps)
    settleResidents(db, CTX, t0 + 20 * 60_000);

    const transfers = listRecentTransfers(db);
    expect(transfers.length).toBeGreaterThanOrEqual(1);
    expect(transfers.some((tr) => tr.kind === 'barter')).toBe(true);
    // Pip now has berries, Fern now has wood!
    expect(getTotalStock(db, `companion:${pip.id}`).berries).toBeGreaterThanOrEqual(1);
    expect(getTotalStock(db, `companion:${fern.id}`).wood).toBeGreaterThanOrEqual(1);
    // Zero paid model calls
    const usageCount = (db.prepare('SELECT COUNT(*) AS n FROM usage').get() as { n: number }).n;
    expect(usageCount).toBe(0);
    db.close();
  });

  it('supports atomic idempotent gifts and matches outcomes across a restart', () => {
    const setupDb = () => {
      const db = openMemoryDb();
      repo.createCompanion(db, {
        name: 'Pip',
        species: 'moss vole',
        role: 'potter',
        personality: 'calm',
        body: BODY,
        palette: ['#c88d55'],
        homeX: 2,
        homeZ: 2,
      });
      return db;
    };

    const t0 = Date.parse('2026-12-15T12:00:00Z');
    const continuous = setupDb();
    ensureCompanionStates(continuous, CTX.seed, t0);
    settleResidents(continuous, CTX, t0 + 30 * 60_000);

    const restarted = setupDb();
    ensureCompanionStates(restarted, CTX.seed, t0);
    settleResidents(restarted, CTX, t0 + 15 * 60_000);
    settleResidents(restarted, CTX, t0 + 30 * 60_000);

    expect(listCompanionStates(restarted).get(1)).toEqual(listCompanionStates(continuous).get(1));
    expect(listRecentOffers(restarted)).toEqual(listRecentOffers(continuous));

    // Gift test (idempotent on transferKey)
    addStock(continuous, 'founder', 'berries', 2);
    const g1 = giveGiftTx(continuous, {
      transferKey: 'gift:1',
      fromKey: 'founder',
      fromName: 'Mallow',
      toKey: 'companion:1',
      toName: 'Pip',
      item: 'berries',
      qty: 1,
      note: 'for the cold evening',
      nowMs: t0,
    });
    const g2 = giveGiftTx(continuous, {
      transferKey: 'gift:1',
      fromKey: 'founder',
      fromName: 'Mallow',
      toKey: 'companion:1',
      toName: 'Pip',
      item: 'berries',
      qty: 1,
      note: 'for the cold evening',
      nowMs: t0,
    });
    expect(g1.ok).toBe(true);
    expect(g2.ok).toBe(true);
    expect(getTotalStock(continuous, 'founder').berries).toBe(1);

    continuous.close();
    restarted.close();
  });
});
