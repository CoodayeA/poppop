import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { MIGRATIONS, openDb, openMemoryDb } from '../src/server/db';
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
    const index = MIGRATIONS.findIndex((m) => m.includes('behavior_version'));
    expect(index).toBeGreaterThan(0);
    expect(MIGRATIONS[index].trim()).toBe('ALTER TABLE creations ADD COLUMN behavior_version INTEGER NOT NULL DEFAULT 0;');
    // No other migration also adds it, or fresh databases would double-apply it.
    expect(MIGRATIONS.filter((m) => m.includes('behavior_version'))).toHaveLength(1);
  });
});

describe('creation yaw migration', () => {
  it('adds a nullable anchor_yaw column as its own migration', () => {
    expect(MIGRATIONS.some((m) => m.trim() === 'ALTER TABLE creations ADD COLUMN anchor_yaw REAL;')).toBe(true);
    const db = openMemoryDb();
    try {
      const columns = db.prepare('PRAGMA table_info(creations)').all() as { name: string; type: string; notnull: number }[];
      const yaw = columns.find((c) => c.name === 'anchor_yaw');
      expect(yaw).toMatchObject({ type: 'REAL', notnull: 0 });
    } finally {
      db.close();
    }
  });

  it('upgrades a database from before the yaw column and keeps its creations yaw-less', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'poppop-yaw-'));
    try {
      const early = new DatabaseSync(path.join(dir, 'poppop.db'));
      const yawIndex = MIGRATIONS.findIndex((m) => m.includes('anchor_yaw'));
      for (const migration of MIGRATIONS.slice(0, yawIndex)) early.exec(migration);
      early.exec(`PRAGMA user_version = ${yawIndex}`);
      early
        .prepare(
          `INSERT INTO creations (kind, title, description, accent, anchor_place, anchor_x, anchor_y, anchor_z, free_coords, data, version, status, created_at, updated_at)
           VALUES ('object', 'old bell', '', '#ffffff', 'garden', 1, 0, 2, 0, '{}', 1, 'active', '2026-12-01', '2026-12-01')`,
        )
        .run();
      early.close();

      const upgraded = openDb(dir);
      try {
        const [record] = repo.listCreationRecords(upgraded);
        expect(record.anchor).toEqual({ place: 'garden', offsetX: 1, offsetY: 0, offsetZ: 2, freeCoords: false });
      } finally {
        upgraded.close();
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('visitor wishes migration', () => {
  it('creates the visitor_requests table as the latest migration', () => {
    expect(MIGRATIONS[MIGRATIONS.length - 1]).toContain('CREATE TABLE visitor_requests');
    const db = openMemoryDb();
    try {
      const columns = (db.prepare('PRAGMA table_info(visitor_requests)').all() as { name: string }[]).map((c) => c.name);
      expect(columns).toEqual(['id', 'created_at', 'visitor_name', 'visitor_key', 'kind', 'message', 'status', 'reply', 'fulfilled_at']);
    } finally {
      db.close();
    }
  });
});
