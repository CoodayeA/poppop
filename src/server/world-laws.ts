/**
 * Server persistence for discoverable local mysteries and earned physical-law eras.
 * Requires Epoch 4 (Cosmic Sovereign) for law revisions; preserves dated Era history
 * and caretaker recovery snapshots; invalidates only open Wonder Book trials spanning
 * a law change without ever erasing completed historical records.
 */
import type { Db } from './db';
import { transactional } from './db';
import * as repo from './repo';
import type { EvolutionEpoch } from '../shared/catalog';
import {
  LAW_META,
  MYSTERY_META,
  PHYSICAL_LAWS,
  type LawEraRecord,
  type LawRevisionRequest,
  type LocalMysteryId,
  type PhysicalLawKey,
  type WorldLawsView,
} from '../shared/world-laws';
import { recordChronicle } from './chronicle';

interface EraDbRow {
  id: number;
  era_number: number;
  law_key: string;
  active: number;
  author_name: string;
  previous_rule: string;
  new_rule: string;
  started_at: string;
  ended_at: string | null;
}

interface MysteryDbRow {
  mystery_id: string;
  discoverer: string;
  discovered_at: string;
}

function mapEra(r: EraDbRow): LawEraRecord {
  return {
    id: r.id,
    eraNumber: r.era_number,
    lawKey: r.law_key as PhysicalLawKey,
    active: r.active === 1,
    authorName: r.author_name,
    previousRule: r.previous_rule,
    newRule: r.new_rule,
    startedAt: r.started_at,
    endedAt: r.ended_at,
  };
}

export function getActivePhysicalLaws(db: Db): PhysicalLawKey[] {
  const raw = repo.getMeta(db, 'active_physical_laws');
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as string[];
    return parsed.filter((k): k is PhysicalLawKey => (PHYSICAL_LAWS as readonly string[]).includes(k));
  } catch {
    return [];
  }
}

export function listLawEras(db: Db, limit = 16): LawEraRecord[] {
  const rows = db
    .prepare('SELECT * FROM law_eras ORDER BY era_number DESC LIMIT ?')
    .all(Math.max(1, Math.min(50, limit))) as unknown as EraDbRow[];
  return rows.map(mapEra);
}

export function discoverLocalMystery(
  db: Db,
  input: { mysteryId: LocalMysteryId; discoverer: string; nowMs: number },
): { ok: boolean; summary: string } {
  const ts = new Date(input.nowMs).toISOString();
  const res = db
    .prepare('INSERT OR IGNORE INTO discovered_mysteries (mystery_id, discoverer, discovered_at) VALUES (?, ?, ?)')
    .run(input.mysteryId, input.discoverer.slice(0, 40), ts);
  const meta = MYSTERY_META[input.mysteryId];
  if (Number(res.changes) === 0) {
    return { ok: true, summary: `${meta.title} was already known here.` };
  }
  recordChronicle(db, {
    entryKey: `mystery:${input.mysteryId}`,
    ts,
    kind: 'invention',
    place: 'pond',
    participants: [input.discoverer],
    cause: `${input.discoverer} tested a quiet anomaly in the clearing.`,
    outcome: `Discovered "${meta.title}": ${meta.effect}`,
    witnessScope: 'public',
  });
  return { ok: true, summary: `${input.discoverer} discovered "${meta.title}".` };
}

/**
 * Enacts or reverses a bounded physical law at Sovereignty (Epoch 4).
 * Creates a new dated Era, saves a recovery snapshot of the previous active laws,
 * flags any open Wonder Book trials that spanned the law change as interrupted,
 * and leaves all completed historical Wonder Book pages & Chronicle entries intact.
 */
export function applyLawRevision(
  db: Db,
  input: {
    epoch: EvolutionEpoch;
    req: LawRevisionRequest;
    authorName: string;
    nowMs: number;
  },
): { ok: boolean; era?: LawEraRecord; summary: string } {
  if (input.epoch < 4) {
    return {
      ok: false,
      summary: `${input.authorName} imagined changing ${LAW_META[input.req.law].label}, but has not yet earned sovereignty over local laws.`,
    };
  }

  return transactional(db, () => {
    const active = getActivePhysicalLaws(db);
    const isCurrentlyActive = active.includes(input.req.law);
    const wantActive = input.req.action === 'enact';
    if (wantActive === isCurrentlyActive) {
      return {
        ok: false,
        summary: `${LAW_META[input.req.law].label} is already ${wantActive ? 'in effect' : 'resting in its natural state'}.`,
      };
    }

    const ts = new Date(input.nowMs).toISOString();
    const prevEraRow = db
      .prepare('SELECT MAX(era_number) AS n FROM law_eras')
      .get() as { n: number | null };
    const nextEraNumber = Number(prevEraRow?.n ?? 0) + 1;

    // Close the previous open era record if any
    db.prepare('UPDATE law_eras SET ended_at = ? WHERE ended_at IS NULL').run(ts);

    const nextActive = wantActive
      ? [...active, input.req.law]
      : active.filter((l) => l !== input.req.law);

    // Save caretaker recovery snapshot of prior active laws
    repo.setMeta(
      db,
      `law_recovery_era_${nextEraNumber}`,
      JSON.stringify({ previousActive: active, changedAt: ts, author: input.authorName }),
    );
    repo.setMeta(db, 'active_physical_laws', JSON.stringify(nextActive));

    const meta = LAW_META[input.req.law];
    const previousRule = wantActive ? 'natural local cycle' : meta.label;
    const newRule = wantActive ? meta.label : 'natural local cycle restored';

    db.prepare(
      `INSERT INTO law_eras (
        era_number, law_key, active, author_name, previous_rule, new_rule, started_at, ended_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`,
    ).run(nextEraNumber, input.req.law, wantActive ? 1 : 0, input.authorName, previousRule, newRule, ts);

    // Qualify only OPEN Wonder Book pages that span this law change; completed history stays intact!
    db.prepare(
      `UPDATE wonder_pages
       SET outcome = 'interrupted', resolved_at = ?
       WHERE outcome IS NULL`,
    ).run(ts);

    const summary = wantActive
      ? `Era ${nextEraNumber}: ${input.authorName} enacted ${meta.label} (${meta.description})`
      : `Era ${nextEraNumber}: ${input.authorName} reversed ${meta.label}, restoring the natural cycle going forward.`;

    recordChronicle(db, {
      entryKey: `law_era:${nextEraNumber}`,
      ts,
      kind: 'invention',
      place: 'hollow',
      participants: [input.authorName],
      cause: input.req.reason?.slice(0, 180) ?? `Earned sovereign law revision by ${input.authorName}.`,
      outcome: summary,
      witnessScope: 'public',
    });

    const row = db
      .prepare('SELECT * FROM law_eras WHERE era_number = ?')
      .get(nextEraNumber) as unknown as EraDbRow;
    return { ok: true, era: mapEra(row), summary };
  });
}

export function worldLawsView(db: Db): WorldLawsView {
  const activeLaws = getActivePhysicalLaws(db);
  const eras = listLawEras(db, 12);
  const mysteries = (
    db.prepare('SELECT mystery_id, discoverer, discovered_at FROM discovered_mysteries ORDER BY discovered_at ASC').all() as unknown as MysteryDbRow[]
  ).map((r) => ({
    id: r.mystery_id as LocalMysteryId,
    title: MYSTERY_META[r.mystery_id as LocalMysteryId]?.title ?? r.mystery_id,
    discoverer: r.discoverer,
    discoveredAt: r.discovered_at,
  }));
  return {
    currentEra: eras[0]?.eraNumber ?? 0,
    activeLaws,
    eras,
    discoveredMysteries: mysteries,
  };
}
