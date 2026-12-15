import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import type { ClearingSummary, ClearingExportBundle } from '../shared/types';
import { BIOME_IDS, CLEARING_VISIBILITIES, type BiomeId, type ClearingVisibility } from '../shared/catalog';
import { signEd25519, verifyEd25519 } from './crypto';
import { openDb } from './db';
import { HttpError } from './errors';
import * as repo from './repo';

const SQLITE_MAGIC = Buffer.from('SQLite format 3\0', 'utf8');

export interface PortabilityHost {
  listClearingsCountForUser(userId: number): number;
  listAllClearingsCount(): number;
  maxClearingsPerUser(): number;
  maxHostedClearings(): number;
  isDeploymentMulti(): boolean;
  hasClearingSlug(slug: string): boolean;
  validateSlug(slug: string): string;
  validateTimezone(tz: string): void;
  exportClearingData(
    slug: string,
    user: import('./hub-db').UserRecord,
  ): {
    slug: string;
    worldTz: string;
    biome: BiomeId;
    visibility: ClearingVisibility;
    directoryListed: boolean;
    ed25519PublicKey: string;
    ed25519PrivateKeyPem: string;
    db: import('./db').Db;
  };
  createImportedClearingRecord(input: {
    slug: string;
    ownerUserId: number;
    dbPath: string;
    worldTz: string;
    biome: BiomeId;
    visibility: ClearingVisibility;
    directoryListed: boolean;
    ed25519PublicKey: string;
    ed25519PrivateKeyPem: string;
  }): ClearingSummary;
  dataDir(): string;
}

export function exportClearingBundle(
  host: PortabilityHost,
  slug: string,
  user: import('./hub-db').UserRecord,
): ClearingExportBundle {
  const src = host.exportClearingData(slug, user);
  const scratchDir = mkdtempSync(path.join(tmpdir(), 'poppop-export-'));
  const snapshotPath = path.join(scratchDir, `${src.slug}.sqlite`);
  try {
    const escapedPath = snapshotPath.replace(/'/g, "''");
    src.db.exec(`VACUUM INTO '${escapedPath}'`);
    const bytes = readFileSync(snapshotPath);
    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      slug: src.slug,
      worldTz: src.worldTz,
      biome: src.biome,
      visibility: src.visibility,
      directoryListed: src.directoryListed,
      ed25519PublicKey: src.ed25519PublicKey,
      ed25519PrivateKeyPem: src.ed25519PrivateKeyPem,
      sqliteBase64: bytes.toString('base64'),
    };
  } finally {
    rmSync(scratchDir, { recursive: true, force: true });
  }
}

export function importClearingBundle(
  host: PortabilityHost,
  user: import('./hub-db').UserRecord,
  bundle: ClearingExportBundle,
  overrides: { slug?: string } = {},
): ClearingSummary {
  if (!host.isDeploymentMulti()) {
    throw new HttpError(403, 'multi_disabled', 'Importing clearings requires DEPLOYMENT_MODE=multi.');
  }
  if (bundle.version !== 1) {
    throw new HttpError(400, 'invalid_bundle', 'Unsupported clearing bundle version.');
  }
  if (
    user.role !== 'admin' &&
    host.listClearingsCountForUser(user.id) >= host.maxClearingsPerUser()
  ) {
    throw new HttpError(
      403,
      'clearing_limit',
      `You can host up to ${host.maxClearingsPerUser()} clearings on this account.`,
    );
  }
  if (host.listAllClearingsCount() >= host.maxHostedClearings()) {
    throw new HttpError(503, 'server_full', 'This meadow is currently at capacity.');
  }

  const slug = host.validateSlug(overrides.slug ?? bundle.slug);
  if (host.hasClearingSlug(slug)) {
    throw new HttpError(409, 'slug_taken', 'A clearing with that name already exists.');
  }
  host.validateTimezone(bundle.worldTz);
  if (bundle.biome !== undefined && !BIOME_IDS.includes(bundle.biome)) {
    throw new HttpError(400, 'invalid_biome', 'Unknown clearing biome.');
  }

  const visibility: ClearingVisibility = CLEARING_VISIBILITIES.includes(bundle.visibility)
    ? bundle.visibility
    : 'public';

  // Verify Ed25519 public/private keys actually form a valid matching pair.
  const challenge = `poppop-import-check:${randomBytes(16).toString('hex')}`;
  let validPair = false;
  try {
    const sig = signEd25519(challenge, bundle.ed25519PrivateKeyPem);
    validPair = verifyEd25519(challenge, sig, bundle.ed25519PublicKey);
  } catch {
    validPair = false;
  }
  if (!validPair) {
    throw new HttpError(400, 'invalid_keypair', 'Export bundle Ed25519 keys do not match.');
  }

  const sqliteBytes = Buffer.from(bundle.sqliteBase64, 'base64');
  if (
    sqliteBytes.length < 100 ||
    !sqliteBytes.subarray(0, SQLITE_MAGIC.length).equals(SQLITE_MAGIC)
  ) {
    throw new HttpError(400, 'invalid_sqlite', 'Bundle does not contain a valid SQLite database.');
  }

  const scratchDir = mkdtempSync(path.join(tmpdir(), 'poppop-import-'));
  try {
    const verifyPath = path.join(scratchDir, 'check.db');
    writeFileSync(verifyPath, sqliteBytes);
    const checkDb = openDb(scratchDir, 'check.db');
    try {
      const checkRow = checkDb.prepare('PRAGMA quick_check').get() as { quick_check?: string } | undefined;
      if (checkRow?.quick_check !== 'ok') {
        throw new HttpError(400, 'corrupt_sqlite', 'Imported SQLite database failed integrity check.');
      }
      // Ensure creature table is readable.
      repo.getCreature(checkDb);
    } finally {
      checkDb.close();
    }
  } finally {
    rmSync(scratchDir, { recursive: true, force: true });
  }

  const clearingDir = path.join(host.dataDir(), 'clearings', slug);
  if (existsSync(path.join(clearingDir, 'poppop.db'))) {
    throw new HttpError(409, 'slug_taken', 'Target clearing directory already exists.');
  }
  mkdirSync(clearingDir, { recursive: true });
  const dbPath = path.join(clearingDir, 'poppop.db');
  writeFileSync(dbPath, sqliteBytes);

  return host.createImportedClearingRecord({
    slug,
    ownerUserId: user.id,
    dbPath,
    worldTz: bundle.worldTz,
    biome: bundle.biome ?? 'meadow',
    visibility,
    directoryListed: Boolean(bundle.directoryListed),
    ed25519PublicKey: bundle.ed25519PublicKey,
    ed25519PrivateKeyPem: bundle.ed25519PrivateKeyPem,
  });
}
