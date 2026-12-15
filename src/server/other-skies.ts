/**
 * Server persistence and same-host coordination for Milestone 5: Other skies.
 *
 * Enforces strict two-way opt-in privacy on every signal and reveal.
 * Isolated or non-opted-in clearings exchange nothing and receive no counterfeit replies.
 */
import type { Db } from './db';
import type { HubDb } from './hub-db';
import * as repo from './repo';
import {
  advanceStage,
  defaultLocalStarName,
  describeSkyStage,
  isEligibleForSkyPool,
  opaquePairRef,
  type SkyAtlasView,
  type SkyClue,
  type SkyContact,
  type SkyContactStage,
  type SkySignalRequest,
} from '../shared/other-skies';
import { addWonder, listWonderPages } from './watershed';
import { recordChronicle } from './chronicle';
import type { ClearingVisibility } from '../shared/catalog';
import type { PatchId } from '../shared/watershed';

interface SkyContactRow {
  id: number;
  pair_ref: string;
  local_star_name: string;
  motif: string;
  stage: string;
  signal_count: number;
  last_signal_at: string | null;
  peer_handle: string | null;
  peer_display_name: string | null;
  observations_json: string;
  received_clues_json: string;
  shared_clues_json: string;
  quiet: number;
  created_at: string;
  updated_at: string;
}

interface HubClearingPolicyRow {
  slug: string;
  visibility: string;
  ambient_discoverable: number;
  paused: number;
}

interface HubSignalRow {
  id: number;
  pair_ref: string;
  from_slug: string;
  to_slug: string;
  rhythm: string;
  clue_json: string | null;
  created_at: string;
}

function mapContact(r: SkyContactRow): SkyContact {
  const parse = <T>(raw: string, fallback: T): T => {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  };
  return {
    id: r.id,
    pairRef: r.pair_ref,
    localStarName: r.local_star_name,
    motif: r.motif,
    stage: r.stage as SkyContactStage,
    signalCount: r.signal_count,
    lastSignalAt: r.last_signal_at,
    peerHandle: r.peer_handle,
    peerDisplayName: r.peer_display_name,
    observations: parse<string[]>(r.observations_json, []),
    receivedClues: parse<SkyClue[]>(r.received_clues_json, []),
    sharedClues: parse<SkyClue[]>(r.shared_clues_json, []),
    quiet: r.quiet === 1,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function listSkyContacts(db: Db): SkyContact[] {
  const rows = db
    .prepare('SELECT * FROM sky_contacts ORDER BY updated_at DESC, id DESC LIMIT 16')
    .all() as unknown as SkyContactRow[];
  return rows.map(mapContact);
}

export function getSkyContact(db: Db, pairRef: string): SkyContact | null {
  const row = db
    .prepare('SELECT * FROM sky_contacts WHERE pair_ref = ?')
    .get(pairRef) as unknown as SkyContactRow | undefined;
  return row ? mapContact(row) : null;
}

export function skyAtlasView(db: Db, discoverable: boolean): SkyAtlasView {
  return {
    discoverable,
    contacts: listSkyContacts(db),
  };
}

/**
 * Records an ambient observation of a distant opted-in sky without exposing
 * any slug, server address, or identity.
 */
export function noticeAmbientLight(
  db: Db,
  input: { seed: number; pairRef: string; motif: string; observation: string; nowMs: number },
): SkyContact {
  const ts = new Date(input.nowMs).toISOString();
  const existing = getSkyContact(db, input.pairRef);
  if (!existing) {
    const starName = defaultLocalStarName(input.seed, input.pairRef);
    db.prepare(
      `INSERT INTO sky_contacts (
        pair_ref, local_star_name, motif, stage, signal_count, observations_json,
        received_clues_json, shared_clues_json, quiet, created_at, updated_at
      ) VALUES (?, ?, ?, 'odd', 0, ?, '[]', '[]', 0, ?, ?)`,
    ).run(input.pairRef, starName, input.motif.slice(0, 80), JSON.stringify([input.observation.slice(0, 180)]), ts, ts);
    return getSkyContact(db, input.pairRef)!;
  }

  const obs = [...existing.observations, input.observation.slice(0, 180)].slice(-8);
  const nextStage = obs.length >= 2 ? advanceStage(existing.stage, 'pattern') : existing.stage;
  db.prepare('UPDATE sky_contacts SET stage = ?, observations_json = ?, updated_at = ? WHERE id = ?').run(
    nextStage,
    JSON.stringify(obs),
    ts,
    existing.id,
  );
  return getSkyContact(db, input.pairRef)!;
}

function getClearingPolicy(hubDb: HubDb, slug: string): HubClearingPolicyRow | null {
  const row = hubDb
    .prepare('SELECT slug, visibility, ambient_discoverable, paused FROM clearings WHERE slug = ?')
    .get(slug) as unknown as HubClearingPolicyRow | undefined;
  return row ?? null;
}

function areMutuallyEligible(hubDb: HubDb, slugA: string, slugB: string): boolean {
  if (slugA === slugB) return false;
  const a = getClearingPolicy(hubDb, slugA);
  const b = getClearingPolicy(hubDb, slugB);
  if (!a || !b) return false;
  return (
    isEligibleForSkyPool({
      visibility: a.visibility as ClearingVisibility,
      ambientDiscoverable: a.ambient_discoverable === 1,
      paused: a.paused === 1,
    }) &&
    isEligibleForSkyPool({
      visibility: b.visibility as ClearingVisibility,
      ambientDiscoverable: b.ambient_discoverable === 1,
      paused: b.paused === 1,
    })
  );
}

/** Purges pending hub signals for a clearing that opted out, went private, or blocked. */
export function purgeSkySignalsForClearing(hubDb: HubDb, slug: string): void {
  hubDb.prepare('DELETE FROM sky_signals WHERE from_slug = ? OR to_slug = ?').run(slug, slug);
}

/**
 * Queues a real ambient signal (optionally carrying one Wonder Book clue) from `fromSlug` to `toSlug`.
 * Rechecks two-way opt-in eligibility; returns ok: false silently if either side is not eligible.
 */
export function sendSkySignal(
  hubDb: HubDb,
  fromDb: Db,
  input: {
    fromSlug: string;
    toSlug: string;
    seed: number;
    rhythm: string;
    clue?: SkyClue | null;
    nowMs: number;
  },
): { ok: boolean; pairRef?: string; reason?: string } {
  if (!areMutuallyEligible(hubDb, input.fromSlug, input.toSlug)) {
    return { ok: false, reason: 'No open sky route.' };
  }
  const pairRef = opaquePairRef(input.fromSlug, input.toSlug);
  const ts = new Date(input.nowMs).toISOString();
  const contact = noticeAmbientLight(fromDb, {
    seed: input.seed,
    pairRef,
    motif: 'three-beat lantern glint',
    observation: `Sent signal (${input.rhythm.slice(0, 60)}) toward the distant light.`,
    nowMs: input.nowMs,
  });
  if (contact.quiet) return { ok: false, reason: 'This star was set to quiet.' };

  const sharedClues = input.clue
    ? [...contact.sharedClues.filter((c) => c.clueKey !== input.clue!.clueKey), input.clue].slice(-6)
    : contact.sharedClues;

  fromDb
    .prepare(
      `UPDATE sky_contacts
       SET signal_count = signal_count + 1, last_signal_at = ?, shared_clues_json = ?, updated_at = ?
       WHERE id = ?`,
    )
    .run(ts, JSON.stringify(sharedClues), ts, contact.id);

  hubDb
    .prepare(
      `INSERT INTO sky_signals (pair_ref, from_slug, to_slug, rhythm, clue_json, delivered, created_at)
       VALUES (?, ?, ?, ?, ?, 0, ?)`,
    )
    .run(pairRef, input.fromSlug, input.toSlug, input.rhythm.slice(0, 80), input.clue ? JSON.stringify(input.clue) : null, ts);

  return { ok: true, pairRef };
}

/**
 * Delivers pending real peer signals to `toSlug`.
 * Rechecks two-way opt-in policy & Waystone blocks before delivering each signal.
 * Upgrades to `introduced` once both sides have signaled, linking Waystone neighbors
 * automatically without any caretaker prompt.
 */
export function deliverIncomingSkySignals(
  hubDb: HubDb,
  toDb: Db,
  input: {
    toSlug: string;
    seed: number;
    nowMs: number;
    resolvePeerIdentity: (peerSlug: string) => { handle: string; displayName: string } | null;
    onMutualIntroduction?: (fromSlug: string, toSlug: string, pairRef: string) => void;
  },
): number {
  const pending = hubDb
    .prepare('SELECT * FROM sky_signals WHERE to_slug = ? AND delivered = 0 ORDER BY id ASC LIMIT 12')
    .all(input.toSlug) as unknown as HubSignalRow[];
  if (pending.length === 0) return 0;

  const ts = new Date(input.nowMs).toISOString();
  let deliveredCount = 0;

  for (const sig of pending) {
    hubDb.prepare('UPDATE sky_signals SET delivered = 1 WHERE id = ?').run(sig.id);

    // Recheck two-way opt-in eligibility on delivery!
    if (!areMutuallyEligible(hubDb, sig.from_slug, sig.to_slug)) continue;

    // Respect Waystone blocks without exposing why
    const peerIdent = input.resolvePeerIdentity(sig.from_slug);
    if (peerIdent) {
      const blocked = repo
        .listNeighbors(toDb, { includeBlocked: true })
        .some((n) => n.handle === peerIdent.handle && n.blocked);
      if (blocked) continue;
    }

    const existing = getSkyContact(toDb, sig.pair_ref);
    if (existing?.quiet) continue;

    const contact = noticeAmbientLight(toDb, {
      seed: input.seed,
      pairRef: sig.pair_ref,
      motif: 'answering starlight',
      observation: `An answering pulse arrived (${sig.rhythm}).`,
      nowMs: input.nowMs,
    });

    let receivedClues = [...contact.receivedClues];
    let parsedClue: SkyClue | null = null;
    if (sig.clue_json) {
      try {
        parsedClue = JSON.parse(sig.clue_json) as SkyClue;
        if (!receivedClues.some((c) => c.clueKey === parsedClue!.clueKey)) {
          receivedClues = [...receivedClues, parsedClue].slice(-8);
        }
      } catch {
        parsedClue = null;
      }
    }

    // If this clearing had already signaled back (or both sides signaled), mutual contact is established!
    const hadSentBack = contact.signalCount > 0;
    const nextStage = advanceStage(contact.stage, hadSentBack ? 'introduced' : 'answered');
    const peerHandle = nextStage === 'introduced' || contact.peerHandle ? (peerIdent?.handle ?? contact.peerHandle) : null;
    const peerDisplayName =
      nextStage === 'introduced' || contact.peerDisplayName ? (peerIdent?.displayName ?? contact.peerDisplayName) : null;

    toDb
      .prepare(
        `UPDATE sky_contacts
         SET stage = ?, last_signal_at = ?, peer_handle = ?, peer_display_name = ?,
             received_clues_json = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(nextStage, ts, peerHandle, peerDisplayName, JSON.stringify(receivedClues), ts, contact.id);

    if (nextStage === 'answered' && contact.stage !== 'answered') {
      repo.addEvent(toDb, {
        ts,
        kind: 'sky_answered',
        summary: `${contact.localStarName} answered with a pulse (${sig.rhythm}).`,
        data: { pairRef: sig.pair_ref },
        source: 'world',
      });
    }

    if (nextStage === 'introduced' && contact.stage !== 'introduced' && peerIdent) {
      recordChronicle(toDb, {
        entryKey: `sky_intro:${sig.pair_ref}`,
        ts,
        kind: 'custom',
        place: 'waystone',
        participants: [peerIdent.displayName],
        cause: `Mutual sky signals exchanged with ${contact.localStarName}.`,
        outcome: `First contact established with ${peerIdent.displayName} (${contact.localStarName}) across the Waystone.`,
        witnessScope: 'public',
      });
      input.onMutualIntroduction?.(sig.from_slug, sig.to_slug, sig.pair_ref);
    }

    if (parsedClue) {
      repo.addEvent(toDb, {
        ts,
        kind: 'sky_clue',
        summary: `A clue drifted in from ${contact.localStarName}: "${parsedClue.question}"`,
        data: { pairRef: sig.pair_ref, clueKey: parsedClue.clueKey },
        source: 'world',
      });
    }

    deliveredCount += 1;
  }

  return deliveredCount;
}

/**
 * Tests a clue received from another sky inside THIS clearing's own Wonder Book,
 * under THIS clearing's actual weather and watershed conditions.
 */
export function testForeignClue(
  db: Db,
  input: { pairRef: string; clueKey: string; nowMs: number },
): { ok: boolean; summary: string } {
  const contact = getSkyContact(db, input.pairRef);
  if (!contact) return { ok: false, summary: 'That star is not in the sky atlas.' };
  const clue = contact.receivedClues.find((c) => c.clueKey === input.clueKey);
  if (!clue) return { ok: false, summary: 'That clue was not found in the sky atlas.' };
  if (clue.testedWonderId) return { ok: false, summary: 'That clue is already being tested in the Wonder Book.' };

  const added = addWonder(
    db,
    {
      question: `[From ${contact.localStarName}] ${clue.question}`.slice(0, 200),
      guess: clue.guess.slice(0, 200),
      watch: `patch:${clue.watchPatch}`,
      expect: clue.expect,
      hours: 2,
    },
    input.nowMs,
  );
  if (!added.ok) return added;

  const latestPage = listWonderPages(db, 1)[0];
  const updatedClues = contact.receivedClues.map((c) =>
    c.clueKey === clue.clueKey ? { ...c, testedWonderId: latestPage?.id ?? 1 } : c,
  );
  const nextStage = advanceStage(contact.stage, 'shared_history');
  const ts = new Date(input.nowMs).toISOString();

  db.prepare('UPDATE sky_contacts SET stage = ?, received_clues_json = ?, updated_at = ? WHERE id = ?').run(
    nextStage,
    JSON.stringify(updatedClues),
    ts,
    contact.id,
  );

  recordChronicle(db, {
    entryKey: `sky_clue_test:${contact.pairRef}:${clue.clueKey}`,
    ts,
    kind: 'invention',
    place: 'waystone',
    participants: [contact.peerDisplayName ?? contact.localStarName],
    cause: `Received a discovery clue from ${contact.localStarName}: "${clue.question}"`,
    outcome: `Began testing the clue locally in the Wonder Book under this clearing's own weather.`,
    witnessScope: 'public',
  });

  return { ok: true, summary: `Started testing ${contact.localStarName}'s clue in this clearing's Wonder Book.` };
}

/** Builds a shareable SkyClue from a local Wonder Book page (only patch-based hypotheses, never private memories). */
export function clueFromWonderPage(db: Db, wonderId: number, fromStarName: string): SkyClue | null {
  const page = listWonderPages(db, 24).find((p) => p.id === wonderId);
  if (!page) return null;
  const match = /^patch:(ridge|meadow|reed_bank|pond)$/.exec(page.subject);
  const watchPatch: PatchId = match ? (match[1] as PatchId) : 'meadow';
  return {
    clueKey: `clue:${page.id}:${watchPatch}`,
    question: page.question,
    guess: page.guess,
    watchPatch,
    expect: page.expect,
    fromStarName,
  };
}

/** Applies a resident's optional local sky-atlas action (`name_star`, `test_clue`, `go_quiet`). */
export function applyLocalSkyAction(
  db: Db,
  req: SkySignalRequest,
  nowMs: number,
): { ok: boolean; summary: string } {
  const ts = new Date(nowMs).toISOString();
  const contact = getSkyContact(db, req.pair_ref);
  if (!contact) return { ok: false, summary: 'That star is not in the sky atlas.' };

  if (req.action === 'name_star') {
    const clean = req.name.trim().slice(0, 40);
    if (!clean) return { ok: false, summary: 'Star name was empty.' };
    db.prepare('UPDATE sky_contacts SET local_star_name = ?, updated_at = ? WHERE id = ?').run(clean, ts, contact.id);
    return { ok: true, summary: `Named the distant star "${clean}" in the sky atlas.` };
  }
  if (req.action === 'go_quiet') {
    db.prepare('UPDATE sky_contacts SET quiet = 1, updated_at = ? WHERE id = ?').run(ts, contact.id);
    return { ok: true, summary: `Left ${contact.localStarName} quiet for now.` };
  }
  if (req.action === 'test_clue') {
    return testForeignClue(db, { pairRef: req.pair_ref, clueKey: req.clue_key, nowMs });
  }
  return { ok: false, summary: 'Ambient signals are sent through the hub sky pool.' };
}

export function describeSkyAtlasForWake(db: Db, discoverable: boolean): string {
  const contacts = listSkyContacts(db).filter((c) => !c.quiet);
  if (!discoverable && contacts.length === 0) return '';
  if (contacts.length === 0) return 'The night sky is quiet; no answering lights have been charted yet.';
  return contacts
    .slice(0, 4)
    .map(
      (c) =>
        `- ${c.localStarName} [${c.pairRef}] (${describeSkyStage(c.stage)}${c.peerDisplayName ? `, ${c.peerDisplayName}` : ''})${
          c.receivedClues.length ? ` · ${c.receivedClues.length} clue(s) received` : ''
        }`,
    )
    .join('\n');
}
