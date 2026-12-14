import { describe, expect, it } from 'vitest';
import { PLACES } from '../src/shared/catalog';
import { findPath, NAV_NODES, pathLength, pointAlongPath } from '../src/shared/nav';

describe('navigation', () => {
  it('finds a path that starts and ends at the requested places', () => {
    const path = findPath('hollow', 'workshop');
    expect(path[0]).toEqual(PLACES.hollow.nav);
    expect(path[path.length - 1]).toEqual(PLACES.workshop.nav);
    expect(path.length).toBeGreaterThanOrEqual(2);
    expect(pathLength(path)).toBeGreaterThan(0);
  });

  it('walks straight home when already there', () => {
    const path = findPath('pond', 'pond');
    expect(path).toEqual([NAV_NODES.pond]);
  });

  it('interpolates along a polyline', () => {
    const path = [
      { x: 0, z: 0 },
      { x: 10, z: 0 },
    ];
    expect(pointAlongPath(path, 0.5)).toEqual({ x: 5, z: 0 });
    expect(pointAlongPath(path, 1)).toEqual({ x: 10, z: 0 });
    expect(pointAlongPath(path, 0)).toEqual({ x: 0, z: 0 });
  });
});
