import { describe, expect, it } from 'vitest';
import { openMemoryDb } from '../src/server/db';
import * as repo from '../src/server/repo';
import { addChronicleAccount, listChronicle, recordChronicle } from '../src/server/chronicle';
import { initialSuccession, stepSuccessionHour } from '../src/shared/flood';
import { applyBankWork, getBankProtection, resolveFloodSlot } from '../src/server/flood';
import { addStock, getTotalStock, giveGiftTx } from '../src/server/market';
import { ensureCompanionStates } from '../src/server/residents';
import {
  listApprenticeships,
  listHouseholds,
  listTraditions,
  recordApprenticeshipSession,
  recordPractice,
  settleVillageCulture,
} from '../src/server/culture';
import type { BodySpec } from '../src/shared/types';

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

describe('Milestone 4: A village remembers', () => {
  it('preserves causal Chronicle facts after raw events are pruned and keeps resident accounts separate', () => {
    const db = openMemoryDb();
    const ts = '2026-12-15T14:00:00Z';
    repo.addEvent(db, { ts, kind: 'flood', summary: 'Water topped the bank.' });
    recordChronicle(db, {
      entryKey: 'flood:100',
      ts,
      kind: 'flood',
      place: 'pond',
      participants: ['Pip', 'Fern'],
      cause: 'Heavy storm on saturated ridge.',
      outcome: 'Water topped the reed bank and closed the crossing.',
      witnessScope: 'public',
    });
    addChronicleAccount(db, 'flood:100', {
      residentKey: 'companion:1',
      residentName: 'Pip',
      account: 'The creek rose before the thunder even started.',
      ts,
    });
    addChronicleAccount(db, 'flood:100', {
      residentKey: 'companion:2',
      residentName: 'Fern',
      account: 'It was mostly runoff from the meadow path.',
      ts,
    });

    // Prune all raw events — Chronicle must survive completely intact!
    db.exec('DELETE FROM events');
    const entries = listChronicle(db, 10);
    expect(entries.length).toBe(1);
    expect(entries[0].outcome).toContain('Water topped the reed bank');
    expect(entries[0].accounts.length).toBe(2);
    expect(entries[0].accounts[0].account).not.toBe(entries[0].accounts[1].account);
    db.close();
  });

  it('uses hysteresis for seasonal succession so one rainy afternoon never flips the reed bank', () => {
    let state = initialSuccession();
    const cover = { ridge: 60, meadow: 60, reed_bank: 60, pond: 0 };

    // 4 wet hours (one rainy afternoon) -> still grass
    for (let h = 0; h < 4; h += 1) {
      state = stepSuccessionHour(state, { ridge: 20, meadow: 20, reed_bank: 55, pond: 240 }, cover).state;
    }
    expect(state.reed_bank.habitat).toBe('grass');

    // 12 total sustained wet hours -> transitions to sedge
    for (let h = 0; h < 8; h += 1) {
      state = stepSuccessionHour(state, { ridge: 20, meadow: 20, reed_bank: 55, pond: 240 }, cover).state;
    }
    expect(state.reed_bank.habitat).toBe('sedge');

    // 24 total sustained wet hours -> transitions to marsh
    for (let h = 0; h < 12; h += 1) {
      state = stepSuccessionHour(state, { ridge: 20, meadow: 20, reed_bank: 55, pond: 240 }, cover).state;
    }
    expect(state.reed_bank.habitat).toBe('marsh');

    // 18 sustained dry hours -> steps back to sedge
    for (let h = 0; h < 18; h += 1) {
      state = stepSuccessionHour(state, { ridge: 10, meadow: 10, reed_bank: 10, pond: 200 }, cover).state;
    }
    expect(state.reed_bank.habitat).toBe('sedge');
  });

  it('GATE: a second equal-seed flood plays out differently after residents learn and rebuild', () => {
    const db = openMemoryDb();
    const t0 = Date.parse('2026-12-15T12:00:00Z');
    const pip = repo.createCompanion(db, {
      name: 'Pip',
      species: 'moss vole',
      role: 'mason',
      personality: 'steady',
      body: BODY,
      palette: ['#c88d55'],
      homeX: 2,
      homeZ: 1,
    });
    const states = ensureCompanionStates(db, 1234, t0);
    // Place Pip at the pond to verify gentle refuge (never harmed!)
    const pipState = states.get(pip.id)!;
    pipState.place = 'pond';
    addStock(db, `companion:${pip.id}`, 'reeds', 4);

    // Flood 1: unreinforced bank (height 0, raised shelves 0), hazard intensity 60
    const flood1 = resolveFloodSlot(db, {
      seed: 1234,
      slotIndex: 500,
      upstreamWater: 140,
      heavyRain: true,
      nowMs: t0,
      forceHazardIntensity: 60,
    });
    expect(flood1).not.toBeNull();
    expect(flood1!.damagedUnits).toBeGreaterThan(0);
    expect(flood1!.pathClosed).toBe(true);
    // Pip is still alive and moved to refuge
    expect(repo.listCompanions(db, 16).length).toBe(1);

    // Residents learn and rebuild: raise 3 levee tiers + 1 raised shelf so the bank holds a 60-intensity surge
    expect(applyBankWork(db, { kind: 'levee', builderKey: `companion:${pip.id}`, builderName: 'Pip', nowMs: t0 + 3600_000 }).ok).toBe(true);
    expect(applyBankWork(db, { kind: 'levee', builderKey: 'founder', builderName: 'Mallow', nowMs: t0 + 7200_000 }).ok).toBe(true);
    expect(applyBankWork(db, { kind: 'levee', builderKey: `companion:${pip.id}`, builderName: 'Pip', nowMs: t0 + 9000_000 }).ok).toBe(true);
    expect(applyBankWork(db, { kind: 'raised_shelf', builderKey: `companion:${pip.id}`, builderName: 'Pip', nowMs: t0 + 10800_000 }).ok).toBe(true);

    const prot = getBankProtection(db);
    expect(prot.bankHeight).toBe(3);
    expect(prot.raisedShelves).toBe(1);
    expect(prot.pathClosed).toBe(false);

    // Replenish stock so exposed supply is comparable before Flood 2
    addStock(db, `companion:${pip.id}`, 'reeds', 4);
    const stockBeforeFlood2 = getTotalStock(db, `companion:${pip.id}`).reeds;

    // Flood 2: EXACT SAME hazard intensity (60), after rebuilding
    const flood2 = resolveFloodSlot(db, {
      seed: 1234,
      slotIndex: 520,
      upstreamWater: 140,
      heavyRain: true,
      nowMs: t0 + 30 * 3600_000,
      forceHazardIntensity: 60,
    });
    expect(flood2).not.toBeNull();
    // Strictly lower exposure & damage: raised bank holds the 60-intensity surge completely!
    expect(flood2!.damagedUnits).toBe(0);
    expect(flood2!.damagedUnits).toBeLessThan(flood1!.damagedUnits);
    expect(flood2!.pathClosed).toBe(false);
    expect(getTotalStock(db, `companion:${pip.id}`).reeds).toBe(stockBeforeFlood2);
    db.close();
  });

  it('GATE: solitary habit stays a habit, while a witnessed custom continues without its founder', () => {
    const db = openMemoryDb();
    const t0 = Date.parse('2026-12-15T12:00:00Z');
    const pip = repo.createCompanion(db, {
      name: 'Pip',
      species: 'moss vole',
      role: 'lantern keeper',
      personality: 'observant',
      body: BODY,
      palette: ['#d4a359'],
      homeX: 2,
      homeZ: 2,
    });

    // Solitary repetition by founder (no witnesses) stays a 'habit' — never a custom
    recordPractice(db, {
      traditionKey: 'solitary_tea',
      label: 'Pouring tea at dawn',
      actionKind: 'tea',
      place: 'bench',
      actorKey: 'founder',
      actorName: 'Mallow',
      witnessKeys: [],
      nowMs: t0,
    });
    const solitary = recordPractice(db, {
      traditionKey: 'solitary_tea',
      label: 'Pouring tea at dawn',
      actionKind: 'tea',
      place: 'bench',
      actorKey: 'founder',
      actorName: 'Mallow',
      witnessKeys: [],
      nowMs: t0 + 3600_000,
    });
    expect(solitary.stage).toBe('habit');

    // Witnessed practice: Pip watches Mallow light the fork lantern
    recordPractice(db, {
      traditionKey: 'fork_lantern',
      label: 'Lighting a lantern at the fork',
      actionKind: 'lamp',
      place: 'hollow',
      actorKey: 'founder',
      actorName: 'Mallow',
      witnessKeys: [`companion:${pip.id}`],
      nowMs: t0,
    });

    // Now the founder is ABSENT (founderPresent = false). Pip carries the practice on autonomously!
    settleVillageCulture(db, t0 + 40 * 60_000, false);
    const afterPip = listTraditions(db).find((t) => t.traditionKey === 'fork_lantern')!;
    expect(afterPip.stage).toBe('custom');
    expect(afterPip.practitioners).toContain(`companion:${pip.id}`);

    // Solitary tea had NO witness, so Pip never spontaneously adopted it!
    const solitaryAfter = listTraditions(db).find((t) => t.traditionKey === 'solitary_tea')!;
    expect(solitaryAfter.stage).toBe('habit');
    expect(solitaryAfter.practitioners).toEqual(['founder']);

    // Continued shared repetitions promote to an institution
    settleVillageCulture(db, t0 + 80 * 60_000, false);
    settleVillageCulture(db, t0 + 120 * 60_000, false);
    const institution = listTraditions(db).find((t) => t.traditionKey === 'fork_lantern')!;
    expect(institution.stage).toBe('institution');
    expect(listChronicle(db, 20).some((c) => c.kind === 'institution')).toBe(true);
    db.close();
  });

  it('supports apprenticeships and voluntary household formation from repeated neighborly exchanges', () => {
    const db = openMemoryDb();
    const t0 = Date.parse('2026-12-15T12:00:00Z');
    const pip = repo.createCompanion(db, {
      name: 'Pip',
      species: 'moss vole',
      role: 'potter',
      personality: 'warm',
      body: BODY,
      palette: ['#c88d55'],
      homeX: 2,
      homeZ: 1,
    });
    const fern = repo.createCompanion(db, {
      name: 'Fern',
      species: 'berry finch',
      role: 'weaver',
      personality: 'curious',
      body: BODY,
      palette: ['#6ca06e'],
      homeX: -2,
      homeZ: 1,
    });

    // Apprenticeship graduates after 2 sessions
    const s1 = recordApprenticeshipSession(db, {
      mentorKey: `companion:${pip.id}`,
      mentorName: 'Pip',
      apprenticeKey: `companion:${fern.id}`,
      apprenticeName: 'Fern',
      craft: 'pottery',
      nowMs: t0,
    });
    expect(s1.graduated).toBe(false);
    const s2 = recordApprenticeshipSession(db, {
      mentorKey: `companion:${pip.id}`,
      mentorName: 'Pip',
      apprenticeKey: `companion:${fern.id}`,
      apprenticeName: 'Fern',
      craft: 'pottery',
      nowMs: t0 + 3600_000,
    });
    expect(s2.graduated).toBe(true);
    expect(listApprenticeships(db)[0].graduated).toBe(true);

    // Two gifts between Pip and Fern -> voluntary household forms on culture settlement
    addStock(db, `companion:${pip.id}`, 'clay', 3);
    giveGiftTx(db, {
      transferKey: 'hh:g1',
      fromKey: `companion:${pip.id}`,
      fromName: 'Pip',
      toKey: `companion:${fern.id}`,
      toName: 'Fern',
      item: 'clay',
      qty: 1,
      nowMs: t0,
    });
    giveGiftTx(db, {
      transferKey: 'hh:g2',
      fromKey: `companion:${pip.id}`,
      fromName: 'Pip',
      toKey: `companion:${fern.id}`,
      toName: 'Fern',
      item: 'clay',
      qty: 1,
      nowMs: t0 + 1000,
    });
    settleVillageCulture(db, t0 + 60_000, true);
    const households = listHouseholds(db);
    expect(households.length).toBe(1);
    expect(households[0].members.map((m) => m.name)).toEqual(['Pip', 'Fern']);
    db.close();
  });
});
