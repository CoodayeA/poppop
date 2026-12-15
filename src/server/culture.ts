/**
 * Server persistence and settlement for habits, customs, institutions,
 * apprenticeships, and voluntary households.
 * Runs with zero paid model calls and records major milestones in the Chronicle.
 */
import type { Db } from './db';
import { transactional } from './db';
import * as repo from './repo';
import type { PlaceId } from '../shared/catalog';
import {
  canPracticeWithoutFounder,
  deriveTraditionStage,
  type ApprenticeshipRecord,
  type CraftDomain,
  type HouseholdRecord,
  type TraditionRecord,
  type TraditionStage,
} from '../shared/culture';
import { recordChronicle } from './chronicle';
import { listCompanionStates } from './residents';

interface TraditionDbRow {
  id: number;
  tradition_key: string;
  label: string;
  action_kind: string;
  place: string;
  founder_key: string;
  founder_name: string;
  stage: string;
  practitioners_json: string;
  witnesses_json: string;
  repetitions: number;
  last_performed_at: string;
  created_at: string;
}

interface ApprenticeshipDbRow {
  id: number;
  mentor_key: string;
  mentor_name: string;
  apprentice_key: string;
  apprentice_name: string;
  craft: string;
  sessions: number;
  graduated: number;
  updated_at: string;
  created_at: string;
}

interface HouseholdDbRow {
  id: number;
  name: string;
  home_place: string;
  members_json: string;
  shared_pantry: number;
  created_at: string;
}

function mapTradition(r: TraditionDbRow): TraditionRecord {
  return {
    id: r.id,
    traditionKey: r.tradition_key,
    label: r.label,
    actionKind: r.action_kind,
    place: r.place as PlaceId,
    founderKey: r.founder_key,
    founderName: r.founder_name,
    stage: r.stage as TraditionStage,
    practitioners: JSON.parse(r.practitioners_json) as string[],
    witnesses: JSON.parse(r.witnesses_json) as string[],
    repetitions: r.repetitions,
    lastPerformedAt: r.last_performed_at,
    createdAt: r.created_at,
  };
}

function mapApprenticeship(r: ApprenticeshipDbRow): ApprenticeshipRecord {
  return {
    id: r.id,
    mentorKey: r.mentor_key,
    mentorName: r.mentor_name,
    apprenticeKey: r.apprentice_key,
    apprenticeName: r.apprentice_name,
    craft: r.craft as CraftDomain,
    sessions: r.sessions,
    graduated: r.graduated === 1,
    updatedAt: r.updated_at,
    createdAt: r.created_at,
  };
}

function mapHousehold(r: HouseholdDbRow): HouseholdRecord {
  return {
    id: r.id,
    name: r.name,
    homePlace: r.home_place as PlaceId,
    members: JSON.parse(r.members_json) as Array<{ key: string; name: string }>,
    sharedPantry: r.shared_pantry,
    createdAt: r.created_at,
  };
}

/**
 * Records a voluntary performance of a practice by `actorKey`.
 * Anyone present in `witnessKeys` learns of the practice through observation.
 * Automatically promotes habit -> custom -> institution purely from evidence.
 */
export function recordPractice(
  db: Db,
  input: {
    traditionKey: string;
    label: string;
    actionKind: string;
    place: PlaceId;
    actorKey: string;
    actorName: string;
    witnessKeys?: string[];
    nowMs: number;
  },
): TraditionRecord {
  const ts = new Date(input.nowMs).toISOString();
  const existing = db
    .prepare('SELECT * FROM traditions WHERE tradition_key = ?')
    .get(input.traditionKey) as unknown as TraditionDbRow | undefined;

  if (!existing) {
    const practitioners = [input.actorKey];
    const witnesses = [...new Set((input.witnessKeys ?? []).filter((w) => w !== input.actorKey))];
    const stage = deriveTraditionStage(practitioners, 1);
    db.prepare(
      `INSERT INTO traditions (
        tradition_key, label, action_kind, place, founder_key, founder_name,
        stage, practitioners_json, witnesses_json, repetitions, last_performed_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    ).run(
      input.traditionKey,
      input.label.slice(0, 80),
      input.actionKind,
      input.place,
      input.actorKey,
      input.actorName,
      stage,
      JSON.stringify(practitioners),
      JSON.stringify(witnesses),
      ts,
      ts,
    );
    const row = db
      .prepare('SELECT * FROM traditions WHERE tradition_key = ?')
      .get(input.traditionKey) as unknown as TraditionDbRow;
    return mapTradition(row);
  }

  const cur = mapTradition(existing);
  const practitioners = [...new Set([...cur.practitioners, input.actorKey])];
  const witnesses = [...new Set([...cur.witnesses, ...(input.witnessKeys ?? []).filter((w) => w !== input.actorKey)])];
  const repetitions = cur.repetitions + 1;
  const nextStage = deriveTraditionStage(practitioners, repetitions);

  db.prepare(
    `UPDATE traditions
     SET stage = ?, practitioners_json = ?, witnesses_json = ?, repetitions = ?, last_performed_at = ?
     WHERE id = ?`,
  ).run(nextStage, JSON.stringify(practitioners), JSON.stringify(witnesses), repetitions, ts, cur.id);

  if (nextStage !== cur.stage) {
    recordChronicle(db, {
      entryKey: `tradition:${cur.traditionKey}:${nextStage}`,
      ts,
      kind: nextStage === 'institution' ? 'institution' : 'custom',
      place: cur.place,
      participants: [input.actorName, cur.founderName].filter((v, i, a) => a.indexOf(v) === i),
      cause:
        nextStage === 'custom'
          ? `${input.actorName} witnessed and voluntarily took up "${cur.label}".`
          : `Neighbors repeatedly shared the duty of "${cur.label}" (${repetitions} times across ${practitioners.length} residents).`,
      outcome:
        nextStage === 'custom'
          ? `"${cur.label}" became a shared village custom.`
          : `"${cur.label}" grew into a village institution that can outlive its founder.`,
      witnessScope: 'public',
    });
  }

  const updated = db.prepare('SELECT * FROM traditions WHERE id = ?').get(cur.id) as unknown as TraditionDbRow;
  return mapTradition(updated);
}

/**
 * Records an apprenticeship observation/practice session.
 * After 2 sessions, the apprentice graduates and holds the skill independently of the mentor.
 */
export function recordApprenticeshipSession(
  db: Db,
  input: {
    mentorKey: string;
    mentorName: string;
    apprenticeKey: string;
    apprenticeName: string;
    craft: CraftDomain;
    nowMs: number;
  },
): ApprenticeshipRecord {
  const ts = new Date(input.nowMs).toISOString();
  const existing = db
    .prepare('SELECT * FROM apprenticeships WHERE apprentice_key = ? AND craft = ?')
    .get(input.apprenticeKey, input.craft) as unknown as ApprenticeshipDbRow | undefined;

  if (!existing) {
    db.prepare(
      `INSERT INTO apprenticeships (
        mentor_key, mentor_name, apprentice_key, apprentice_name, craft, sessions, graduated, updated_at, created_at
      ) VALUES (?, ?, ?, ?, ?, 1, 0, ?, ?)`,
    ).run(input.mentorKey, input.mentorName, input.apprenticeKey, input.apprenticeName, input.craft, ts, ts);
    const row = db
      .prepare('SELECT * FROM apprenticeships WHERE apprentice_key = ? AND craft = ?')
      .get(input.apprenticeKey, input.craft) as unknown as ApprenticeshipDbRow;
    return mapApprenticeship(row);
  }

  const nextSessions = existing.sessions + 1;
  const graduated = existing.graduated === 1 || nextSessions >= 2;
  db.prepare('UPDATE apprenticeships SET sessions = ?, graduated = ?, updated_at = ? WHERE id = ?').run(
    nextSessions,
    graduated ? 1 : 0,
    ts,
    existing.id,
  );

  if (graduated && existing.graduated === 0) {
    recordChronicle(db, {
      entryKey: `apprentice:${input.apprenticeKey}:${input.craft}`,
      ts,
      kind: 'apprenticeship',
      place: 'workshop',
      participants: [input.apprenticeName, input.mentorName],
      cause: `${input.apprenticeName} watched and practiced ${input.craft} alongside ${input.mentorName}.`,
      outcome: `${input.apprenticeName} learned ${input.craft} and can now practice and teach it independently.`,
      witnessScope: 'public',
    });
  }

  const updated = db.prepare('SELECT * FROM apprenticeships WHERE id = ?').get(existing.id) as unknown as ApprenticeshipDbRow;
  return mapApprenticeship(updated);
}

/** Forms a voluntary shared household between two or more residents. */
export function formHousehold(
  db: Db,
  input: {
    name: string;
    homePlace: PlaceId;
    members: Array<{ key: string; name: string }>;
    nowMs: number;
  },
): HouseholdRecord {
  const ts = new Date(input.nowMs).toISOString();
  const cleanName = input.name.trim().slice(0, 60) || 'Shared Hearth';
  const existing = db.prepare('SELECT * FROM households WHERE name = ?').get(cleanName) as unknown as HouseholdDbRow | undefined;
  if (existing) return mapHousehold(existing);

  const res = db
    .prepare('INSERT INTO households (name, home_place, members_json, shared_pantry, created_at) VALUES (?, ?, ?, 0, ?)')
    .run(cleanName, input.homePlace, JSON.stringify(input.members), ts);
  const id = Number(res.lastInsertRowid);
  recordChronicle(db, {
    entryKey: `household:${id}`,
    ts,
    kind: 'household',
    place: input.homePlace,
    participants: input.members.map((m) => m.name),
    cause: 'Repeated shared work and neighborly company.',
    outcome: `${input.members.map((m) => m.name).join(' and ')} formed the ${cleanName} household.`,
    witnessScope: 'public',
  });
  const row = db.prepare('SELECT * FROM households WHERE id = ?').get(id) as unknown as HouseholdDbRow;
  return mapHousehold(row);
}

export function listTraditions(db: Db): TraditionRecord[] {
  const rows = db.prepare('SELECT * FROM traditions ORDER BY repetitions DESC, id ASC').all() as unknown as TraditionDbRow[];
  return rows.map(mapTradition);
}

export function listApprenticeships(db: Db): ApprenticeshipRecord[] {
  const rows = db.prepare('SELECT * FROM apprenticeships ORDER BY id DESC').all() as unknown as ApprenticeshipDbRow[];
  return rows.map(mapApprenticeship);
}

export function listHouseholds(db: Db): HouseholdRecord[] {
  const rows = db.prepare('SELECT * FROM households ORDER BY id ASC').all() as unknown as HouseholdDbRow[];
  return rows.map(mapHousehold);
}

/**
 * Autonomous village culture step:
 * Any companion who witnessed a tradition (or graduated from an apprenticeship) can
 * voluntarily carry it on even when the founder is absent or asleep.
 * A companion who never witnessed it will NEVER spontaneously invent it!
 */
export function settleVillageCulture(db: Db, nowMs: number, founderPresent = true): boolean {
  return transactional(db, () => {
    const companions = repo.listCompanions(db, 16);
    if (companions.length === 0) return false;

    const traditions = listTraditions(db);
    const states = listCompanionStates(db);
    let changed = false;

    // 1. Witnessed traditions can be carried on by companions independently of the founder.
    for (const tr of traditions) {
      const lastMs = Date.parse(tr.lastPerformedAt);
      // At most once every 30 simulated minutes so repetitions stay meaningful and bounded
      if (Number.isFinite(lastMs) && nowMs - lastMs < 30 * 60_000) continue;

      for (const comp of companions) {
        const key = `companion:${comp.id}`;
        if (!canPracticeWithoutFounder(key, tr, false)) continue;
        // If founder is absent, only a non-founder learner can carry it on!
        if (!founderPresent && key === tr.founderKey) continue;
        if (key === tr.founderKey && tr.witnesses.length === 0) continue;

        const witnesses = companions
          .filter((other) => other.id !== comp.id && states.get(other.id)?.place === tr.place)
          .map((other) => `companion:${other.id}`);
        recordPractice(db, {
          traditionKey: tr.traditionKey,
          label: tr.label,
          actionKind: tr.actionKind,
          place: tr.place,
          actorKey: key,
          actorName: comp.name,
          witnessKeys: witnesses,
          nowMs,
        });
        changed = true;
        break;
      }
    }

    // 2. If two companions have completed >= 2 trades/gifts together and aren't in a household yet,
    // they may voluntarily form a shared household.
    const existingHouseholds = listHouseholds(db);
    const memberKeys = new Set(existingHouseholds.flatMap((h) => h.members.map((m) => m.key)));
    if (companions.length >= 2) {
      const pairCounts = db
        .prepare(
          `SELECT from_key, to_key, COUNT(*) AS n
           FROM market_transfers
           WHERE from_key LIKE 'companion:%' AND to_key LIKE 'companion:%'
           GROUP BY from_key, to_key`,
        )
        .all() as unknown as { from_key: string; to_key: string; n: number }[];
      for (const p of pairCounts) {
        if (p.n < 2) continue;
        if (memberKeys.has(p.from_key) || memberKeys.has(p.to_key)) continue;
        const a = companions.find((c) => `companion:${c.id}` === p.from_key);
        const b = companions.find((c) => `companion:${c.id}` === p.to_key);
        if (a && b) {
          formHousehold(db, {
            name: `${a.name} & ${b.name}'s Hearth`,
            homePlace: 'hollow',
            members: [
              { key: p.from_key, name: a.name },
              { key: p.to_key, name: b.name },
            ],
            nowMs,
          });
          memberKeys.add(p.from_key);
          memberKeys.add(p.to_key);
          changed = true;
        }
      }
    }

    return changed;
  });
}

export function describeVillageForWake(db: Db): string {
  const traditions = listTraditions(db).slice(0, 4);
  const households = listHouseholds(db).slice(0, 3);
  const lines: string[] = [];
  if (traditions.length) {
    lines.push(
      `Village habits & customs: ${traditions.map((t) => `"${t.label}" (${t.stage}, ${t.repetitions}×)`).join('; ')}.`,
    );
  }
  if (households.length) {
    lines.push(`Households: ${households.map((h) => h.name).join(', ')}.`);
  }
  return lines.join('\n');
}
