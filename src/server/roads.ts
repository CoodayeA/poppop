import { MAX_ROAD_LENGTH, PLACE_IDS, PLACES, type PlaceId, type RoadStyle } from '../shared/catalog';
import type { WorldFeature, WorldFeatureSpec } from '../shared/types';

/** A road endpoint resolved to the ground: where it is and what to call it. */
export interface RoadEndpoint {
  ref: string;
  name: string;
  x: number;
  z: number;
}

/** Endpoints closer than this (both ends) count as the same road. */
export const ROAD_DUPLICATE_TOLERANCE = 2;
/** Ends closer than this are the same spot — nothing to connect. */
const MIN_ROAD_LENGTH = 1.5;

const ROAD_WIDTH: Record<RoadStyle, number> = {
  lantern_road: 2.2,
  stepping_stones: 1.4,
  gravel_path: 1.8,
};

const ROAD_STYLE_PHRASE: Record<RoadStyle, string> = {
  lantern_road: 'A lantern-lit road',
  stepping_stones: 'A stepping-stone path',
  gravel_path: 'A gravel path',
};

/**
 * Resolve "hollow" / "garden" / … to the spot in front of that landmark, or "feature:<id>" to an
 * existing ground-level world feature. Sky bodies can't be walked to, so cosmos features never resolve.
 */
export function resolveRoadEndpoint(ref: string, features: readonly WorldFeature[]): RoadEndpoint | null {
  const key = ref.trim().toLowerCase();
  if ((PLACE_IDS as readonly string[]).includes(key)) {
    const place = PLACES[key as PlaceId];
    return { ref: key, name: place.name, x: place.nav.x, z: place.nav.z };
  }
  const match = /^feature:\s*(\d+)$/.exec(key);
  if (!match) return null;
  const id = Number(match[1]);
  const feature = features.find((f) => f.id === id);
  if (!feature || feature.kind === 'cosmos') return null;
  return { ref: `feature:${id}`, name: feature.name, x: feature.x, z: feature.z };
}

function sameSpot(ax: number, az: number, bx: number, bz: number): boolean {
  return Math.hypot(ax - bx, az - bz) <= ROAD_DUPLICATE_TOLERANCE;
}

/** True when an existing road already joins these two spots (in either direction). */
export function isDuplicateRoad(from: RoadEndpoint, to: RoadEndpoint, features: readonly WorldFeature[]): boolean {
  return features.some((f) => {
    if (f.kind !== 'road') return false;
    const { fromX, fromZ, toX, toZ } = f.spec;
    if (fromX === undefined || fromZ === undefined || toX === undefined || toZ === undefined) return false;
    return (
      (sameSpot(fromX, fromZ, from.x, from.z) && sameSpot(toX, toZ, to.x, to.z)) ||
      (sameSpot(fromX, fromZ, to.x, to.z) && sameSpot(toX, toZ, from.x, from.z))
    );
  });
}

export interface RoadPlan {
  from: RoadEndpoint;
  to: RoadEndpoint;
  x: number;
  z: number;
  length: number;
  spec: WorldFeatureSpec;
  description: string;
}

/**
 * Work out a road between two endpoint refs, or null when it can't be laid: an unknown end,
 * both ends on the same spot, longer than MAX_ROAD_LENGTH, or a road that already exists.
 */
export function planRoad(
  edit: { from: string; to: string; style?: RoadStyle },
  features: readonly WorldFeature[],
): RoadPlan | null {
  const from = resolveRoadEndpoint(edit.from, features);
  const to = resolveRoadEndpoint(edit.to, features);
  if (!from || !to) return null;
  const length = Math.hypot(to.x - from.x, to.z - from.z);
  if (length < MIN_ROAD_LENGTH || length > MAX_ROAD_LENGTH) return null;
  if (isDuplicateRoad(from, to, features)) return null;
  const style = edit.style ?? 'lantern_road';
  const round = (v: number) => Math.round(v * 100) / 100;
  return {
    from,
    to,
    x: round((from.x + to.x) / 2),
    z: round((from.z + to.z) / 2),
    length,
    spec: {
      fromX: round(from.x),
      fromZ: round(from.z),
      toX: round(to.x),
      toZ: round(to.z),
      width: ROAD_WIDTH[style],
      roadStyle: style,
      fromName: from.name,
      toName: to.name,
    },
    description: `${ROAD_STYLE_PHRASE[style]} from ${from.name} to ${to.name}.`,
  };
}
