import { describe, expect, it } from 'vitest';
import { openMemoryDb } from '../src/server/db';
import * as repo from '../src/server/repo';
import { inheritBirthPattern, type BirthPattern } from '../src/shared/lineage';
import { adoptResident, createWishseed, ensureLineage, getLineage, hatchWishseed } from '../src/server/lineage';
import {
  advanceResidentSeasons,
  ensureLifecycle,
  listEchoes,
  resolveFarewellDeparture,
  setMortalityPolicy,
} from '../src/server/lifecycle';
import { isEchoActiveInSeason } from '../src/shared/lifecycle';
import { addStock, getTotalStock, listOpenOffers, postMarketOfferTx } from '../src/server/market';
import { effectivePondFrozen, effectiveTemperature } from '../src/shared/world-laws';
import { applyLawRevision, discoverLocalMystery, getActivePhysicalLaws, listLawEras } from '../src/server/world-laws';
import { addWonder, listWonderPages } from '../src/server/watershed';
import { listChronicle } from '../src/server/chronicle';
import type { BodySpec } from '../src/shared/types';

const BODY: BodySpec = {
  body: 'round',
  ears: 'pointed',
  wings: 'none',
  tail: 'bushy',
  horns: 'none',
  legs: 'two',
  pattern: 'solid',
  size: 'small',
};

describe('Milestone 6: Generations and creation', () => {
  it('GATE: 3-generation inheritance lets a tucked trait skip a generation, keeps adoption separate from kin, and hatches each wishseed once', () => {
    const db = openMemoryDb();
    const t0 = Date.parse('2026-12-15T12:00:00Z');

    // Gen 1: Grandma carries tucked 'stripes' behind visible 'solid'
    const grandmaPattern: BirthPattern = {
      ears: { visible: 'long', tucked: 'round' },
      tail: { visible: 'bushy', tucked: 'curly' },
      pattern: { visible: 'solid', tucked: 'stripes' },
      accent: { visible: '#e2b56e', tucked: '#5b8fa8' },
      birthSeed: 101,
    };
    const grandpaPattern: BirthPattern = {
      ears: { visible: 'pointed', tucked: 'pointed' },
      tail: { visible: 'thin', tucked: 'thin' },
      pattern: { visible: 'solid', tucked: 'stripes' },
      accent: { visible: '#8ab89c', tucked: '#8ab89c' },
      birthSeed: 102,
    };

    ensureLineage(db, { residentKey: 'founder', displayName: 'Mallow', birthPattern: grandmaPattern, generation: 1 });
    ensureLineage(db, { residentKey: 'companion:100', displayName: 'Bram', birthPattern: grandpaPattern, generation: 1 });

    // Find a deterministic seed where Gen 2 displays 'solid' while tucking 'stripes'
    let gen2Seed = 1;
    for (let s = 1; s < 500; s += 1) {
      const p = inheritBirthPattern(grandmaPattern, grandpaPattern, s);
      if (p.pattern.visible === 'solid' && p.pattern.tucked === 'stripes') {
        gen2Seed = s;
        break;
      }
    }

    const ws1 = createWishseed(db, {
      wishseedKey: 'ws:gen2',
      parentAKey: 'founder',
      parentBKey: 'companion:100',
      parentAConsent: true,
      parentBConsent: true,
      childName: 'Clover',
      birthSeed: gen2Seed,
      nowMs: t0,
    });
    expect(ws1.ok).toBe(true);

    // Hatching twice (simulating reload mid-hatch) produces EXACTLY ONE child!
    const h1 = hatchWishseed(db, 'ws:gen2', t0 + 1000);
    const h2 = hatchWishseed(db, 'ws:gen2', t0 + 2000);
    expect(h1.ok).toBe(true);
    expect(h2.residentKey).toBe(h1.residentKey);
    expect(repo.listCompanions(db, 32).length).toBe(1);
    expect(h1.lineage!.generation).toBe(2);
    expect(h1.lineage!.birthPattern.pattern.visible).toBe('solid');
    expect(h1.lineage!.birthPattern.pattern.tucked).toBe('stripes');

    // Close-kin wishseed between parent ('founder') and child ('Clover') is refused!
    const closeKin = createWishseed(db, {
      wishseedKey: 'ws:close-kin',
      parentAKey: 'founder',
      parentBKey: h1.residentKey!,
      parentAConsent: true,
      parentBConsent: true,
      childName: 'Invalid',
      birthSeed: 99,
      nowMs: t0 + 3000,
    });
    expect(closeKin.ok).toBe(false);

    // Adoption adds guardian to Care tree WITHOUT altering biological Kin or birth pattern
    ensureLineage(db, { residentKey: 'companion:200', displayName: 'Oren', birthPattern: grandpaPattern, generation: 1 });
    const adopted = adoptResident(db, { childKey: h1.residentKey!, guardianKey: 'companion:200', nowMs: t0 + 4000 });
    expect(adopted.ok).toBe(true);
    expect(adopted.lineage!.careParents).toContain('companion:200');
    expect(adopted.lineage!.kinParents).not.toContain('companion:200');
    expect(adopted.lineage!.birthPattern).toEqual(h1.lineage!.birthPattern);

    // Gen 3: Clover + unrelated partner carrying tucked 'stripes' -> 'stripes' resurfaces visibly!
    const partnerPattern: BirthPattern = {
      ears: { visible: 'round', tucked: 'round' },
      tail: { visible: 'feathered', tucked: 'feathered' },
      pattern: { visible: 'patches', tucked: 'stripes' },
      accent: { visible: '#d97b66', tucked: '#d97b66' },
      birthSeed: 303,
    };
    ensureLineage(db, { residentKey: 'companion:300', displayName: 'Lark', birthPattern: partnerPattern, generation: 2 });
    let gen3Seed = 1;
    for (let s = 1; s < 500; s += 1) {
      const p = inheritBirthPattern(h1.lineage!.birthPattern, partnerPattern, s);
      if (p.pattern.visible === 'stripes') {
        gen3Seed = s;
        break;
      }
    }
    const ws3 = createWishseed(db, {
      wishseedKey: 'ws:gen3',
      parentAKey: h1.residentKey!,
      parentBKey: 'companion:300',
      parentAConsent: true,
      parentBConsent: true,
      childName: 'Pipkin',
      birthSeed: gen3Seed,
      nowMs: t0 + 5000,
    });
    expect(ws3.ok).toBe(true);
    const h3 = hatchWishseed(db, 'ws:gen3', t0 + 6000);
    expect(h3.ok).toBe(true);
    expect(h3.lineage!.generation).toBe(3);
    expect(h3.lineage!.birthPattern.pattern.visible).toBe('stripes');
    db.close();
  });

  it('GATE: ageless worlds stay alive; finite farewell unwinds trades, transfers estate once, assigns guardianship, and leaves a read-only Echo', () => {
    const db = openMemoryDb();
    const t0 = Date.parse('2026-12-15T12:00:00Z');
    const elder = repo.createCompanion(db, {
      name: 'Alder',
      species: 'moss vole',
      role: 'potter',
      personality: 'gentle',
      body: BODY,
      palette: ['#c88d55'],
      homeX: 2,
      homeZ: 2,
    });
    const successor = repo.createCompanion(db, {
      name: 'Fern',
      species: 'berry finch',
      role: 'apprentice',
      personality: 'steady',
      body: BODY,
      palette: ['#6ca06e'],
      homeX: -2,
      homeZ: 1,
    });
    const elderKey = `companion:${elder.id}`;
    const successorKey = `companion:${successor.id}`;

    ensureLifecycle(db, elderKey, 'Alder', 4);
    ensureLifecycle(db, successorKey, 'Fern', 4);
    ensureLineage(db, {
      residentKey: elderKey,
      displayName: 'Alder',
      birthPattern: {
        ears: { visible: 'pointed', tucked: 'round' },
        tail: { visible: 'bushy', tucked: 'thin' },
        pattern: { visible: 'solid', tucked: 'spots' },
        accent: { visible: '#c88d55', tucked: '#6ca06e' },
        birthSeed: 10,
      },
    });
    ensureLineage(db, {
      residentKey: successorKey,
      displayName: 'Fern',
      birthPattern: {
        ears: { visible: 'round', tucked: 'round' },
        tail: { visible: 'thin', tucked: 'thin' },
        pattern: { visible: 'spots', tucked: 'spots' },
        accent: { visible: '#6ca06e', tucked: '#6ca06e' },
        birthSeed: 11,
      },
    });
    // Dependent young resident cared for by Alder
    ensureLineage(db, {
      residentKey: 'companion:99',
      displayName: 'Mossling',
      birthPattern: {
        ears: { visible: 'round', tucked: 'round' },
        tail: { visible: 'thin', tucked: 'thin' },
        pattern: { visible: 'solid', tucked: 'solid' },
        accent: { visible: '#8ab89c', tucked: '#8ab89c' },
        birthSeed: 12,
      },
      careParents: [elderKey],
      generation: 2,
    });

    // Ageless control (default finiteLives: false): even after 50 seasons, Alder stays alive!
    const ageless = advanceResidentSeasons(db, elderKey, 50, t0);
    expect(ageless!.passage).toBe('later_life');
    const refusedAgeless = resolveFarewellDeparture(db, {
      residentKey: elderKey,
      successorKey,
      successorName: 'Fern',
      place: 'workshop',
      gesture: 'turns the potter wheel at first frost',
      nowMs: t0,
    });
    expect(refusedAgeless.ok).toBe(false);

    // Opt into finite lives -> enters farewell season
    setMortalityPolicy(db, { finiteLives: true, farewellSeasons: 16, continuityRule: 'echoes' });
    const enteringFarewell = advanceResidentSeasons(db, elderKey, 1, t0 + 1000);
    expect(enteringFarewell!.passage).toBe('farewell');

    // Give Alder stock and an open market offer (with reserved stock!)
    addStock(db, elderKey, 'clay', 3);
    postMarketOfferTx(db, {
      offerKey: 'offer:alder:1',
      sellerKey: elderKey,
      sellerName: 'Alder',
      giveItem: 'clay',
      giveQty: 1,
      wantItem: 'berries',
      wantQty: 1,
      nowMs: t0 + 2000,
    });
    expect(listOpenOffers(db).length).toBe(1);

    // Resolve farewell ONCE
    const dep1 = resolveFarewellDeparture(db, {
      residentKey: elderKey,
      successorKey,
      successorName: 'Fern',
      place: 'workshop',
      gesture: 'turns the potter wheel at first frost',
      triggerSeason: 'autumn',
      nowMs: t0 + 3000,
    });
    expect(dep1.ok).toBe(true);
    expect(dep1.transferredItems).toBe(3);
    // Second call is idempotent/refused (no double transfer!)
    const dep2 = resolveFarewellDeparture(db, {
      residentKey: elderKey,
      successorKey,
      successorName: 'Fern',
      place: 'workshop',
      gesture: 'turns the potter wheel at first frost',
      triggerSeason: 'autumn',
      nowMs: t0 + 4000,
    });
    expect(dep2.ok).toBe(false);

    // Open offer unwound, all 3 clay transferred to Fern with zero duplication
    expect(listOpenOffers(db).length).toBe(0);
    expect(getTotalStock(db, elderKey).clay).toBe(0);
    expect(getTotalStock(db, successorKey).clay).toBe(3);
    // Dependent Mossling now has Fern as surviving guardian
    expect(getLineage(db, 'companion:99')!.careParents).toContain(successorKey);
    // Read-only Echo recorded
    const echoes = listEchoes(db);
    expect(echoes.length).toBe(1);
    expect(echoes[0].label).toBe('echo');
    expect(isEchoActiveInSeason(echoes[0], 'autumn')).toBe(true);
    expect(isEchoActiveInSeason(echoes[0], 'summer')).toBe(false);
    db.close();
  });

  it('GATE: earned physical law revision changes dependent physics and reversing it restores future conditions without corrupting history', () => {
    const db = openMemoryDb();
    const t0 = Date.parse('2026-12-15T12:00:00Z');

    // Discover a local mystery first
    const myst = discoverLocalMystery(db, { mysteryId: 'moon_bowl', discoverer: 'Mallow', nowMs: t0 });
    expect(myst.ok).toBe(true);

    // Write one COMPLETED historical Wonder Book page and one OPEN Wonder Book page
    addWonder(db, { question: 'Historical test', guess: 'Pond rises', watch: 'patch:pond', expect: 'rise', hours: 1 }, t0);
    const completedId = listWonderPages(db, 1)[0].id;
    db.prepare("UPDATE wonder_pages SET result = 250, outcome = 'expected', resolved_at = ? WHERE id = ?").run(
      new Date(t0 + 3600_000).toISOString(),
      completedId,
    );
    addWonder(db, { question: 'In-flight test', guess: 'Meadow rises', watch: 'patch:meadow', expect: 'rise', hours: 4 }, t0 + 3600_000);

    // Refused before Epoch 4 (not sovereign yet)
    const refused = applyLawRevision(db, {
      epoch: 2,
      req: { action: 'enact', law: 'endless_summer' },
      authorName: 'Mallow',
      nowMs: t0 + 7200_000,
    });
    expect(refused.ok).toBe(false);

    // Enact endless_summer at Epoch 4 -> Era 1
    const enacted = applyLawRevision(db, {
      epoch: 4,
      req: { action: 'enact', law: 'endless_summer', reason: 'Save the autumn berries from frost' },
      authorName: 'Mallow',
      nowMs: t0 + 7200_000,
    });
    expect(enacted.ok).toBe(true);
    expect(enacted.era!.eraNumber).toBe(1);

    const active1 = getActivePhysicalLaws(db);
    expect(active1).toContain('endless_summer');
    // Dependent physical processes genuinely change!
    expect(effectiveTemperature(-5, active1)).toBe(18);
    expect(effectivePondFrozen(true, active1)).toBe(false);

    // Historical Wonder Book page stays 'expected'; open page spanning law change is marked 'interrupted'
    const pagesAfterLaw = listWonderPages(db, 10);
    expect(pagesAfterLaw.find((p) => p.id === completedId)!.outcome).toBe('expected');
    expect(pagesAfterLaw.find((p) => p.id !== completedId)!.outcome).toBe('interrupted');

    // Reverse endless_summer -> Era 2; future winter returns WITHOUT erasing Era 1 or Chronicle history!
    const reversed = applyLawRevision(db, {
      epoch: 4,
      req: { action: 'reverse', law: 'endless_summer', reason: 'Let winter snow return' },
      authorName: 'Mallow',
      nowMs: t0 + 14400_000,
    });
    expect(reversed.ok).toBe(true);
    expect(reversed.era!.eraNumber).toBe(2);

    const active2 = getActivePhysicalLaws(db);
    expect(active2).not.toContain('endless_summer');
    expect(effectiveTemperature(-5, active2)).toBe(-5);
    expect(effectivePondFrozen(true, active2)).toBe(true);

    // Both eras & all historical Chronicle entries remain intact!
    expect(listLawEras(db, 10).length).toBe(2);
    expect(listChronicle(db, 20).filter((c) => c.entryKey.startsWith('law_era:')).length).toBe(2);
    expect(listWonderPages(db, 10).find((p) => p.id === completedId)!.outcome).toBe('expected');
    db.close();
  });
});
