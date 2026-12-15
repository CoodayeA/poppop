import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { mergeLiveSnapshot } from '../src/client/lib/world-snapshot';
import { noteSnapshotReceived, skyAfterSnapshot } from '../src/client/lib/world-sky';
import { lineOfSightClear, objectInView } from '../src/client/scene/visibility';
import { computeSky, FRONT_MS, weatherForSlot } from '../src/shared/world-clock';
import { makeRuntime } from './helpers';

describe('live landscape views', () => {
  it('keeps authenticated owner controls through shared storm snapshots', () => {
    const { db, runtime } = makeRuntime();
    try {
      const owner = runtime.getSnapshot({ isOwner: true });
      const shared = runtime.getSnapshot();
      expect(shared.isOwner).toBe(false);
      expect(mergeLiveSnapshot(owner, shared).isOwner).toBe(true);
      expect(mergeLiveSnapshot(shared, owner).isOwner).toBe(true);
      expect(mergeLiveSnapshot(null, owner).isOwner).toBe(true);
      expect(mergeLiveSnapshot(null, shared).isOwner).toBe(false);
    } finally { db.close(); }
  });

  it('retains the snapshot receipt when Field Notes remounts', () => {
    const time = '2026-01-01T00:00:00.123Z';
    expect(noteSnapshotReceived(time, 1000)).toBe(1000);
    expect(noteSnapshotReceived(time, 12000)).toBe(1000);
  });

  it('does not count fish hidden by scenery but ignores transparent mist', () => {
    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
    camera.position.set(0, 1, 5);
    camera.lookAt(0, 1, 0);
    camera.updateMatrixWorld();
    const fish = new THREE.Object3D();
    fish.position.set(0, 1, 0);
    const wall = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 0.2), new THREE.MeshBasicMaterial());
    wall.position.set(0, 1, 2);
    wall.updateMatrixWorld();
    const raycaster = new THREE.Raycaster();
    expect(lineOfSightClear(fish, camera, [wall], raycaster)).toBe(false);
    wall.material.transparent = true;
    wall.material.opacity = 0.2;
    expect(lineOfSightClear(fish, camera, [wall], raycaster)).toBe(true);
    wall.material.opacity = 1;
    wall.visible = false;
    expect(lineOfSightClear(fish, camera, [wall], raycaster)).toBe(true);
  });

  it('advances clear-to-cloudy Field Notes without a new snapshot', () => {
    const { db, runtime } = makeRuntime();
    try {
      const context = { seed: 12345, biome: 'meadow' as const, timezone: 'UTC' };
      let slot = 248000;
      while (slot < 249000 && (weatherForSlot(context, slot).condition !== 'clear' || weatherForSlot(context, slot + 1).condition !== 'cloudy')) slot++;
      expect(slot).toBeLessThan(249000);
      const now = slot * FRONT_MS + 1000;
      const snapshot = { ...runtime.getSnapshot(), worldTime: new Date(now).toISOString(), landscape: { context, sky: computeSky(context, now) } };
      expect(skyAfterSnapshot(snapshot, 0)?.weather.condition).toBe('clear');
      expect(skyAfterSnapshot(snapshot, FRONT_MS)?.weather.condition).toBe('cloudy');
      expect(snapshot.landscape.sky.weather.condition).toBe('clear');
    } finally { db.close(); }
  });

  it('does not count an offscreen fish just because its pond is in view', () => {
    const camera = new THREE.PerspectiveCamera(45, 320 / 800, 0.1, 100);
    camera.position.set(0, 1, 5);
    camera.lookAt(0, 1, 0);
    camera.updateMatrixWorld();
    const pond = new THREE.Object3D();
    pond.position.set(0, 1, 0);
    const fish = new THREE.Object3D();
    fish.position.set(3, 1, 0);
    expect(objectInView(pond, camera)).not.toBeNull();
    expect(objectInView(fish, camera)).toBeNull();
    fish.position.set(0, 1, 6);
    expect(objectInView(fish, camera)).toBeNull();
    fish.position.set(0, 1, 0);
    expect(objectInView(fish, camera)).not.toBeNull();
  });
});
