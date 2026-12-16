import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { MIGRATIONS, openDb } from '../src/server/db';
import { FALLBACK_IDENTITY } from '../src/server/brain/fallback';
import * as repo from '../src/server/repo';

describe('database migration upgrade path', () => {
  it('upgrades an existing early-version database to the latest schema without losing the creature', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'poppop-migrate-'));
    try {
      // Build a version-1 database by hand: only the first migration applied.
      const early = new DatabaseSync(path.join(dir, 'poppop.db'));
      early.exec(MIGRATIONS[0]);
      early.exec('PRAGMA user_version = 1');
      const creatureId = repo.saveCreature(early, FALLBACK_IDENTITY);
      expect(creatureId).toBeTruthy();
      early.close();

      const upgraded = openDb(dir);
      try {
        const version = (upgraded.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
        expect(version).toBe(MIGRATIONS.length);
        const creature = repo.getCreature(upgraded);
        expect(creature?.name).toBe(FALLBACK_IDENTITY.name);
        // Tables added by later migrations exist and are writable.
        repo.addEvent(upgraded, { kind: 'wake', summary: 'post-upgrade event' });
        expect(repo.listRecentEvents(upgraded, 1)).toHaveLength(1);
      } finally {
        upgraded.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('behaviour backfill migration', () => {
  it('adds behavior_version as its own migration so existing databases upgrade', () => {
    const last = MIGRATIONS[MIGRATIONS.length - 1];
    expect(last).toContain('behavior_version');
    // The previous migration must not also add it, or fresh databases would double-apply it.
    expect(MIGRATIONS[MIGRATIONS.length - 2]).not.toContain('behavior_version');
  });
});
