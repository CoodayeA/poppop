import { PLACE_IDS, PLACES, type PlaceId } from './catalog';
import type { Vec2 } from './types';

export type NavNodeId = PlaceId | 'center';

export const CENTER: Vec2 = { x: 0, z: 0 };

export const NAV_NODES: Record<NavNodeId, Vec2> = {
  center: CENTER,
  ...Object.fromEntries(PLACE_IDS.map((id) => [id, PLACES[id].nav])) as Record<
    PlaceId,
    Vec2
  >,
};

const EDGE_LIST: [NavNodeId, NavNodeId][] = [
  ...PLACE_IDS.map((id) => ['center', id] as [NavNodeId, NavNodeId]),
  ['hollow', 'old_tree'],
  ['old_tree', 'garden'],
  ['garden', 'workshop'],
  ['workshop', 'pond'],
  ['hollow', 'notice_post'],
  ['bench', 'hollow'],
  ['bench', 'notice_post'],
  ['pond', 'waystone'],
  ['workshop', 'waystone'],
];

export const NAV_EDGES: [NavNodeId, NavNodeId][] = EDGE_LIST;

const ADJACENCY: Record<NavNodeId, NavNodeId[]> = {
  center: [],
  hollow: [],
  pond: [],
  old_tree: [],
  workshop: [],
  garden: [],
  notice_post: [],
  offering_stone: [],
  bench: [],
  waystone: [],
};

for (const [a, b] of EDGE_LIST) {
  if (!ADJACENCY[a].includes(b)) ADJACENCY[a].push(b);
  if (!ADJACENCY[b].includes(a)) ADJACENCY[b].push(a);
}

export function distance(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/** Dijkstra on the tiny navigation graph. Returns points from `from` to `to` inclusive. */
export function findPath(from: NavNodeId, to: PlaceId): Vec2[] {
  if (from === to) return [{ ...NAV_NODES[to] }];
  const dist = new Map<NavNodeId, number>();
  const prev = new Map<NavNodeId, NavNodeId | null>();
  const unvisited = new Set<NavNodeId>(Object.keys(NAV_NODES) as NavNodeId[]);
  for (const id of unvisited) dist.set(id, Infinity);
  dist.set(from, 0);
  prev.set(from, null);

  while (unvisited.size > 0) {
    let current: NavNodeId | null = null;
    let best = Infinity;
    for (const id of unvisited) {
      const d = dist.get(id) ?? Infinity;
      if (d < best) {
        best = d;
        current = id;
      }
    }
    if (current === null || best === Infinity) break;
    unvisited.delete(current);
    if (current === to) break;
    for (const neighbor of ADJACENCY[current]) {
      if (!unvisited.has(neighbor)) continue;
      const alt = best + distance(NAV_NODES[current], NAV_NODES[neighbor]);
      if (alt < (dist.get(neighbor) ?? Infinity)) {
        dist.set(neighbor, alt);
        prev.set(neighbor, current);
      }
    }
  }

  const points: Vec2[] = [];
  let cursor: NavNodeId | null = to;
  while (cursor) {
    points.push({ ...NAV_NODES[cursor] });
    cursor = prev.get(cursor) ?? null;
  }
  points.reverse();
  if (points.length === 0 || distance(points[0], NAV_NODES[from]) > 0.001) {
    points.unshift({ ...NAV_NODES[from] });
  }
  return points;
}

export function pathLength(path: Vec2[]): number {
  let total = 0;
  for (let i = 1; i < path.length; i += 1) total += distance(path[i - 1], path[i]);
  return total;
}

/** Interpolate a point along a polyline at fraction t (0..1) of total length. */
export function pointAlongPath(path: Vec2[], t: number): Vec2 {
  if (path.length === 0) return { ...CENTER };
  if (path.length === 1) return { ...path[0] };
  const total = pathLength(path);
  if (total <= 0) return { ...path[path.length - 1] };
  let remaining = Math.min(1, Math.max(0, t)) * total;
  for (let i = 1; i < path.length; i += 1) {
    const seg = distance(path[i - 1], path[i]);
    if (remaining <= seg || i === path.length - 1) {
      const local = seg <= 0 ? 0 : Math.min(1, remaining / seg);
      return {
        x: path[i - 1].x + (path[i].x - path[i - 1].x) * local,
        z: path[i - 1].z + (path[i].z - path[i - 1].z) * local,
      };
    }
    remaining -= seg;
  }
  return { ...path[path.length - 1] };
}

export function isNavNodeId(value: string): value is NavNodeId {
  return value === 'center' || (PLACE_IDS as readonly string[]).includes(value);
}
