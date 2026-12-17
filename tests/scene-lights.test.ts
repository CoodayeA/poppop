import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { selectVisibleLights } from '../src/client/scene/utils';

describe('selectVisibleLights', () => {
  it('keeps the strongest point lights visible and hides the rest', () => {
    const lights = [0.4, 3.2, 1.5, 9, 0.8].map((intensity) => new THREE.PointLight('#ffffff', intensity));
    const kept = selectVisibleLights(lights, 3);
    expect(kept.map((light) => light.intensity)).toEqual([9, 3.2, 1.5]);
    expect(lights.map((light) => light.visible)).toEqual([false, true, true, true, false]);
  });

  it('ranks by base intensity so dimmed toggles keep their slot', () => {
    const dimmed = new THREE.PointLight('#ffffff', 0.1);
    dimmed.userData.baseIntensity = 5;
    const steady = new THREE.PointLight('#ffffff', 2);
    selectVisibleLights([steady, dimmed], 1);
    expect(dimmed.visible).toBe(true);
    expect(steady.visible).toBe(false);
  });

  it('re-shows previously hidden lights when there is room again', () => {
    const lights = [1, 2].map((intensity) => new THREE.PointLight('#ffffff', intensity));
    selectVisibleLights(lights, 1);
    expect(lights[0].visible).toBe(false);
    selectVisibleLights(lights, 8);
    expect(lights.every((light) => light.visible)).toBe(true);
  });
});
