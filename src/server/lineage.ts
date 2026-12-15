/**
 * Server persistence for fictional inheritance, wishseeds, and adoption.
 * Preserves Kin, Care, and Influence separately; hatches each wishseed exactly once.
 */
import type { Db } from './db';
import { transactional } from './db';
import * as repo from './repo';
import { MAX_COMPANIONS } from '../shared/catalog';
import {
  areCloseKin,
  birthPatternFromBody,
  bodySpecFromBirthPattern,
  inheritBirthPattern,
  type BirthPattern,
  type ResidentLineage,
  type WishseedRecord,
} from '../shared/lineage';
import { recordChronicle } from './chronicle';

interface LineageRow {
  resident_key: string;
  display_name: string;
  birth_pattern_json: string;
  kin_parents_json: string;
  care_parents_json: string;
  influences_json: string;
  generation: number;
  created_at: string;
}

interface WishseedRow {
  id: number;
  wishseed_key: string;
  parent_a_key: string;
  parent_b_key: string | null;
  parent_a_consent: number;
  parent_b_consent: number;
  child_name: string;
  birth_seed: number;
  status: string;
  hatched_resident_key: string | null;
  created_at: string;
  hatched_at: string | null;
}

function mapLineage(r: LineageRow): ResidentLineage {
  return {
    residentKey: r.resident_key,
    displayName: r.display_name,
    birthPattern: JSON.parse(r.birth_pattern_json) as BirthPattern,
    kinParents: JSON.parse(r.kin_parents_json) as string[],
    careParents: JSON.parse(r.care_parents_json) as string[],
    influences: JSON.parse(r.influences_json) as string[],
    generation: r.generation,
    createdAt: r.created_at,
  };
}

function mapWishseed(r: WishseedRow): WishseedRecord {
  return {
    id: r.id,
    wishseedKey: r.wishseed_key,
    parentAKey: r.parent_a_key,
    parentBKey: r.parent_b_key,
    parentAConsent: r.parent_a_consent === 1,
    parentBConsent: r.parent_b_consent === 1,
    childName: r.child_name,
    birthSeed: r.birth_seed,
    status: r.status as WishseedRecord['status'],
    hatchedResidentKey: r.hatched_resident_key,
    createdAt: r.created_at,
    hatchedAt: r.hatched_at,
  };
}

export function getLineage(db: Db, residentKey: string): ResidentLineage | null {
  const row = db
    .prepare('SELECT * FROM resident_lineages WHERE resident_key = ?')
    .get(residentKey) as unknown as LineageRow | undefined;
  return row ? mapLineage(row) : null;
}

export function listLineages(db: Db): ResidentLineage[] {
  const rows = db
    .prepare('SELECT * FROM resident_lineages ORDER BY generation ASC, created_at ASC')
    .all() as unknown as LineageRow[];
  return rows.map(mapLineage);
}

export function listWishseeds(db: Db): WishseedRecord[] {
  const rows = db
    .prepare('SELECT * FROM wishseeds ORDER BY id DESC LIMIT 12')
    .all() as unknown as WishseedRow[];
  return rows.map(mapWishseed);
}

/** Seeds a resident's permanent birth pattern once; never overwritten by later outfits or powers. */
export function ensureLineage(
  db: Db,
  input: {
    residentKey: string;
    displayName: string;
    birthPattern: BirthPattern;
    kinParents?: string[];
    careParents?: string[];
    influences?: string[];
    generation?: number;
    ts?: string;
  },
): ResidentLineage {
  const existing = getLineage(db, input.residentKey);
  if (existing) return existing;
  const ts = input.ts ?? new Date().toISOString();
  db.prepare(
    `INSERT OR IGNORE INTO resident_lineages (
      resident_key, display_name, birth_pattern_json, kin_parents_json,
      care_parents_json, influences_json, generation, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    input.residentKey,
    input.displayName.slice(0, 40),
    JSON.stringify(input.birthPattern),
    JSON.stringify(input.kinParents ?? []),
    JSON.stringify(input.careParents ?? []),
    JSON.stringify(input.influences ?? []),
    input.generation ?? 1,
    ts,
  );
  return getLineage(db, input.residentKey)!;
}

/** Lazily ensures the founder and all active companions have saved permanent birth patterns. */
export function ensureAllResidentLineages(db: Db, seed: number): void {
  const founder = repo.getCreature(db);
  if (founder && !getLineage(db, 'founder')) {
    ensureLineage(db, {
      residentKey: 'founder',
      displayName: founder.name,
      birthPattern: birthPatternFromBody(founder.body, founder.palette[0] ?? '#e2b56e', seed ^ 1),
      generation: 1,
      ts: founder.createdAt,
    });
  }
  for (const c of repo.listCompanions(db, 32)) {
    const key = `companion:${c.id}`;
    if (!getLineage(db, key)) {
      ensureLineage(db, {
        residentKey: key,
        displayName: c.name,
        birthPattern: birthPatternFromBody(c.body, c.palette[0] ?? '#8ab89c', seed ^ (c.id * 97)),
        generation: 1,
        ts: c.createdAt,
      });
    }
  }
}

/**
 * Creates a wishseed (either mutual agreement of two non-close-kin adults, or a solo bud).
 * Checks community capacity and excludes close kin. Idempotent on `wishseedKey`.
 */
export function createWishseed(
  db: Db,
  input: {
    wishseedKey: string;
    parentAKey: string;
    parentBKey?: string | null;
    parentAConsent: boolean;
    parentBConsent?: boolean;
    childName: string;
    birthSeed: number;
    nowMs: number;
  },
): { ok: boolean; wishseed?: WishseedRecord; reason?: string } {
  const existing = db
    .prepare('SELECT * FROM wishseeds WHERE wishseed_key = ?')
    .get(input.wishseedKey) as unknown as WishseedRow | undefined;
  if (existing) return { ok: true, wishseed: mapWishseed(existing) };

  if (!input.parentAConsent) return { ok: false, reason: 'Requires adult consent.' };
  if (input.parentBKey && !input.parentBConsent) {
    return { ok: false, reason: 'Both adults must independently agree before planting a wishseed.' };
  }

  const activeCompanions = repo.listCompanions(db, 32).length;
  if (activeCompanions >= MAX_COMPANIONS) {
    return { ok: false, reason: 'The clearing is at capacity for new residents right now.' };
  }

  const linA = getLineage(db, input.parentAKey);
  if (!linA) return { ok: false, reason: 'Parent lineage not found.' };
  if (input.parentBKey) {
    const linB = getLineage(db, input.parentBKey);
    if (!linB) return { ok: false, reason: 'Second parent lineage not found.' };
    if (areCloseKin(linA, linB)) {
      return { ok: false, reason: 'Close kin cannot form a shared wishseed.' };
    }
  }

  const ts = new Date(input.nowMs).toISOString();
  db.prepare(
    `INSERT INTO wishseeds (
      wishseed_key, parent_a_key, parent_b_key, parent_a_consent, parent_b_consent,
      child_name, birth_seed, status, created_at
    ) VALUES (?, ?, ?, 1, ?, ?, ?, 'growing', ?)`,
  ).run(
    input.wishseedKey,
    input.parentAKey,
    input.parentBKey ?? null,
    input.parentBKey ? 1 : 0,
    input.childName.trim().slice(0, 32) || 'Sprout',
    input.birthSeed,
    ts,
  );
  const row = db
    .prepare('SELECT * FROM wishseeds WHERE wishseed_key = ?')
    .get(input.wishseedKey) as unknown as WishseedRow;
  return { ok: true, wishseed: mapWishseed(row) };
}

/**
 * Resolves a wishseed hatch EXACTLY ONCE inside a transaction.
 * Reloading or calling twice returns the same single child without duplicating it.
 */
export function hatchWishseed(
  db: Db,
  wishseedKey: string,
  nowMs: number,
): { ok: boolean; residentKey?: string; lineage?: ResidentLineage; reason?: string } {
  return transactional(db, () => {
    const row = db
      .prepare('SELECT * FROM wishseeds WHERE wishseed_key = ?')
      .get(wishseedKey) as unknown as WishseedRow | undefined;
    if (!row) return { ok: false, reason: 'Wishseed not found.' };
    if (row.status === 'hatched' && row.hatched_resident_key) {
      return {
        ok: true,
        residentKey: row.hatched_resident_key,
        lineage: getLineage(db, row.hatched_resident_key) ?? undefined,
      };
    }
    if (row.status !== 'growing') return { ok: false, reason: `Wishseed is ${row.status}.` };

    const linA = getLineage(db, row.parent_a_key);
    const linB = row.parent_b_key ? getLineage(db, row.parent_b_key) : null;
    if (!linA) return { ok: false, reason: 'Parent lineage missing.' };

    const birthPattern = inheritBirthPattern(linA.birthPattern, linB?.birthPattern ?? null, row.birth_seed);
    const body = bodySpecFromBirthPattern(birthPattern);
    const palette = [birthPattern.accent.visible, birthPattern.accent.tucked];
    const ts = new Date(nowMs).toISOString();

    const child = repo.createCompanion(db, {
      name: row.child_name,
      species: 'clearing young',
      role: 'young explorer',
      personality: 'curious and still discovering its own tastes',
      body,
      palette,
      homeX: Number((((row.birth_seed % 5) - 2) * 1.2).toFixed(2)),
      homeZ: Number(((((row.birth_seed >>> 4) % 5) - 2) * 1.2).toFixed(2)),
      ts,
    });
    const residentKey = `companion:${child.id}`;
    const kinParents = linB ? [linA.residentKey, linB.residentKey] : [linA.residentKey];
    const generation = Math.max(linA.generation, linB?.generation ?? 0) + 1;

    const lineage = ensureLineage(db, {
      residentKey,
      displayName: child.name,
      birthPattern,
      kinParents,
      careParents: kinParents,
      influences: [],
      generation,
      ts,
    });

    db.prepare("UPDATE wishseeds SET status = 'hatched', hatched_resident_key = ?, hatched_at = ? WHERE id = ?").run(
      residentKey,
      ts,
      row.id,
    );

    recordChronicle(db, {
      entryKey: `hatch:${row.wishseed_key}`,
      ts,
      kind: 'household',
      place: 'hollow',
      participants: [child.name, linA.displayName, ...(linB ? [linB.displayName] : [])],
      cause: 'A tended wishseed opened in the clearing.',
      outcome: `${child.name} hatched (generation ${generation}).`,
      witnessScope: 'public',
    });

    return { ok: true, residentKey, lineage };
  });
}

/** Adds an adoptive caregiver to a resident's Care tree without altering their biological Kin or birth pattern. */
export function adoptResident(
  db: Db,
  input: { childKey: string; guardianKey: string; nowMs: number },
): { ok: boolean; lineage?: ResidentLineage; reason?: string } {
  const child = getLineage(db, input.childKey);
  const guardian = getLineage(db, input.guardianKey);
  if (!child || !guardian) return { ok: false, reason: 'Resident lineage not found.' };
  const careParents = [...new Set([...child.careParents, guardian.residentKey])];
  db.prepare('UPDATE resident_lineages SET care_parents_json = ? WHERE resident_key = ?').run(
    JSON.stringify(careParents),
    child.residentKey,
  );
  recordChronicle(db, {
    entryKey: `adopt:${child.residentKey}:${guardian.residentKey}`,
    ts: new Date(input.nowMs).toISOString(),
    kind: 'household',
    place: 'hollow',
    participants: [child.displayName, guardian.displayName],
    cause: `${guardian.displayName} offered a home and care.`,
    outcome: `${guardian.displayName} became an adoptive guardian of ${child.displayName}.`,
    witnessScope: 'public',
  });
  return { ok: true, lineage: getLineage(db, child.residentKey)! };
}

/** Records a teacher/mentor influence on a resident's Influence tree. */
export function addLineageInfluence(db: Db, residentKey: string, mentorKey: string): void {
  const lin = getLineage(db, residentKey);
  if (!lin || residentKey === mentorKey) return;
  const influences = [...new Set([...lin.influences, mentorKey])].slice(-8);
  db.prepare('UPDATE resident_lineages SET influences_json = ? WHERE resident_key = ?').run(
    JSON.stringify(influences),
    residentKey,
  );
}
