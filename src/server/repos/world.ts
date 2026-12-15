import type { Db } from '../db';
import {
  MIN_LAND_RADIUS,
  MAX_LAND_RADIUS,
  type ExpeditionRealm,
  type WorldFeatureKind,
} from '../../shared/catalog';
import type { ExpeditionRecord, WorldFeature, WorldFeatureSpec, WorldState } from '../../shared/types';
import { idOf } from './utils';

type WorldStateDbRow = {
  id: number;
  land_radius: number;
  turf_color: string | null;
  earth_color: string | null;
  sky_tint: string | null;
  aurora_color: string | null;
  star_density: number;
  planetary_ring: number;
  updated_at: string;
};

function defaultWorldState(nowIso = new Date().toISOString()): WorldState {
  return {
    landRadius: MIN_LAND_RADIUS,
    turfColor: null,
    earthColor: null,
    skyTint: null,
    auroraColor: null,
    starDensity: 1,
    planetaryRing: false,
    updatedAt: nowIso,
  };
}

function mapWorldState(row: WorldStateDbRow): WorldState {
  return {
    landRadius: Math.max(MIN_LAND_RADIUS, Math.min(MAX_LAND_RADIUS, Number(row.land_radius) || MIN_LAND_RADIUS)),
    turfColor: row.turf_color,
    earthColor: row.earth_color,
    skyTint: row.sky_tint,
    auroraColor: row.aurora_color,
    starDensity: Math.max(0.2, Math.min(3, Number(row.star_density) || 1)),
    planetaryRing: row.planetary_ring === 1,
    updatedAt: row.updated_at,
  };
}

export function getWorldState(db: Db): WorldState {
  const row = db.prepare('SELECT * FROM world_state WHERE id = 1').get() as WorldStateDbRow | undefined;
  return row ? mapWorldState(row) : defaultWorldState();
}

export function updateWorldState(
  db: Db,
  patch: Partial<Omit<WorldState, 'updatedAt'>>,
  ts = new Date().toISOString(),
): WorldState {
  const cur = getWorldState(db);
  const next: WorldState = {
    landRadius:
      patch.landRadius !== undefined
        ? Math.max(MIN_LAND_RADIUS, Math.min(MAX_LAND_RADIUS, patch.landRadius))
        : cur.landRadius,
    turfColor: patch.turfColor !== undefined ? patch.turfColor : cur.turfColor,
    earthColor: patch.earthColor !== undefined ? patch.earthColor : cur.earthColor,
    skyTint: patch.skyTint !== undefined ? patch.skyTint : cur.skyTint,
    auroraColor: patch.auroraColor !== undefined ? patch.auroraColor : cur.auroraColor,
    starDensity:
      patch.starDensity !== undefined
        ? Math.max(0.2, Math.min(3, patch.starDensity))
        : cur.starDensity,
    planetaryRing: patch.planetaryRing !== undefined ? patch.planetaryRing : cur.planetaryRing,
    updatedAt: ts,
  };
  db.prepare(
    `INSERT INTO world_state (id, land_radius, turf_color, earth_color, sky_tint, aurora_color, star_density, planetary_ring, updated_at)
     VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       land_radius = excluded.land_radius,
       turf_color = excluded.turf_color,
       earth_color = excluded.earth_color,
       sky_tint = excluded.sky_tint,
       aurora_color = excluded.aurora_color,
       star_density = excluded.star_density,
       planetary_ring = excluded.planetary_ring,
       updated_at = excluded.updated_at`,
  ).run(
    next.landRadius,
    next.turfColor,
    next.earthColor,
    next.skyTint,
    next.auroraColor,
    next.starDensity,
    next.planetaryRing ? 1 : 0,
    next.updatedAt,
  );
  return getWorldState(db);
}

type WorldFeatureDbRow = {
  id: number;
  kind: string;
  name: string;
  description: string;
  x: number;
  y: number;
  z: number;
  spec_json: string;
  status: string;
  created_at: string;
  updated_at: string;
};

function mapWorldFeature(row: WorldFeatureDbRow): WorldFeature {
  let spec: WorldFeatureSpec = {};
  try {
    spec = JSON.parse(row.spec_json) as WorldFeatureSpec;
  } catch {
    spec = {};
  }
  return {
    id: row.id,
    kind: row.kind as WorldFeatureKind,
    name: row.name,
    description: row.description,
    x: row.x,
    y: row.y,
    z: row.z,
    spec,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function createWorldFeature(
  db: Db,
  input: {
    kind: WorldFeatureKind;
    name: string;
    description: string;
    x: number;
    y: number;
    z: number;
    spec: WorldFeatureSpec;
    ts?: string;
  },
): WorldFeature {
  const ts = input.ts ?? new Date().toISOString();
  const result = db
    .prepare(
      `INSERT INTO world_features (kind, name, description, x, y, z, spec_json, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
    )
    .run(
      input.kind,
      input.name.slice(0, 80),
      input.description.slice(0, 400),
      input.x,
      input.y,
      input.z,
      JSON.stringify(input.spec),
      ts,
      ts,
    );
  return getWorldFeature(db, idOf(result))!;
}

export function getWorldFeature(db: Db, id: number): WorldFeature | null {
  const row = db
    .prepare("SELECT * FROM world_features WHERE id = ? AND status = 'active'")
    .get(id) as WorldFeatureDbRow | undefined;
  return row ? mapWorldFeature(row) : null;
}

export function listWorldFeatures(db: Db, limit = 64): WorldFeature[] {
  const rows = db
    .prepare("SELECT * FROM world_features WHERE status = 'active' ORDER BY id ASC LIMIT ?")
    .all(Math.max(1, Math.min(200, limit))) as unknown as WorldFeatureDbRow[];
  return rows.map(mapWorldFeature);
}

export function removeWorldFeature(db: Db, id: number, ts = new Date().toISOString()): boolean {
  const result = db
    .prepare("UPDATE world_features SET status = 'removed', updated_at = ? WHERE id = ? AND status = 'active'")
    .run(ts, id);
  return Number(result.changes) > 0;
}

type ExpeditionDbRow = {
  id: number;
  ts: string;
  realm: string;
  destination: string;
  vessel: string;
  discovery: string;
  relic_title: string | null;
};

export function createExpedition(
  db: Db,
  input: {
    realm: ExpeditionRealm;
    destination: string;
    vessel: string;
    discovery: string;
    relicTitle?: string | null;
    ts?: string;
  },
): ExpeditionRecord {
  const ts = input.ts ?? new Date().toISOString();
  const result = db
    .prepare(
      `INSERT INTO expeditions (ts, realm, destination, vessel, discovery, relic_title)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(
      ts,
      input.realm,
      input.destination.slice(0, 120),
      input.vessel.slice(0, 80),
      input.discovery.slice(0, 500),
      input.relicTitle ? input.relicTitle.slice(0, 80) : null,
    );
  const row = db.prepare('SELECT * FROM expeditions WHERE id = ?').get(idOf(result)) as ExpeditionDbRow;
  return {
    id: row.id,
    ts: row.ts,
    realm: row.realm as ExpeditionRealm,
    destination: row.destination,
    vessel: row.vessel,
    discovery: row.discovery,
    relicTitle: row.relic_title,
  };
}

export function listExpeditions(db: Db, limit = 30): ExpeditionRecord[] {
  const rows = db
    .prepare('SELECT * FROM expeditions ORDER BY id DESC LIMIT ?')
    .all(Math.max(1, Math.min(100, limit))) as unknown as ExpeditionDbRow[];
  return rows.map((row) => ({
    id: row.id,
    ts: row.ts,
    realm: row.realm as ExpeditionRealm,
    destination: row.destination,
    vessel: row.vessel,
    discovery: row.discovery,
    relicTitle: row.relic_title,
  }));
}
