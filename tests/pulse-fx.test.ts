import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createGlowSprite, createPulseFx, disposePulseFx, glowTexture, updatePulseFx } from '../src/client/scene/pulse-fx';
import { VisitorWispsMesh } from '../src/client/scene/visitors';

// Click-time effects must never change the scene's light count: every add/remove of a light
// recompiles every lit shader (a visible lag spike per Chime/nudge click).

const hadDocument = 'document' in globalThis;

beforeAll(() => {
  // Minimal canvas stub so the shared glow texture can be built under node.
  if (!hadDocument) {
    (globalThis as Record<string, unknown>).document = {
      createElement: () => ({ width: 0, height: 0, getContext: () => null }),
    };
  }
});

afterAll(() => {
  if (!hadDocument) delete (globalThis as Record<string, unknown>).document;
});

function countLights(...roots: (THREE.Object3D | null)[]): number {
  let count = 0;
  for (const root of roots) root?.traverse((obj) => {
    if ((obj as THREE.Light).isLight) count += 1;
  });
  return count;
}

describe('pulse fx', () => {
  it('builds a ring + halo with no lights', () => {
    const pulse = createPulseFx(1, 2, '#f5df9c');
    expect(pulse.halo).not.toBeNull();
    expect(countLights(pulse.ring, pulse.halo)).toBe(0);
    const scene = new THREE.Scene();
    scene.add(pulse.ring, pulse.halo!);
    expect(countLights(scene)).toBe(0);
  });

  it('skips the halo when asked (lowPower)', () => {
    const pulse = createPulseFx(0, 0, '#8ed0dc', { halo: false });
    expect(pulse.halo).toBeNull();
    expect(countLights(pulse.ring)).toBe(0);
  });

  it('shares one glow texture and leaves it alive when a pulse is disposed', () => {
    const a = createPulseFx(0, 0, '#ffb75e');
    const b = createPulseFx(0, 0, '#f4cf7a');
    const tex = a.halo!.material.map!;
    expect(b.halo!.material.map).toBe(tex);
    expect(createGlowSprite('#ffd584')!.material.map).toBe(tex);
    let textureDisposed = false;
    tex.addEventListener('dispose', () => {
      textureDisposed = true;
    });
    disposePulseFx(a);
    expect(textureDisposed).toBe(false);
  });

  it('expands and fades as life runs out', () => {
    const pulse = createPulseFx(0, 0, '#f5df9c');
    pulse.life = 0.5;
    updatePulseFx(pulse);
    expect(pulse.ring.scale.x).toBeGreaterThan(1);
    const ringOpacity = (pulse.ring.material as THREE.MeshBasicMaterial).opacity;
    const haloOpacity = pulse.halo!.material.opacity;
    pulse.life = 0.1;
    updatePulseFx(pulse);
    expect((pulse.ring.material as THREE.MeshBasicMaterial).opacity).toBeLessThan(ringOpacity);
    expect(pulse.halo!.material.opacity).toBeLessThan(haloOpacity);
  });
});

describe('visitor wisps', () => {
  const wisp = (id: string) => ({ id, name: `Wisp ${id}`, color: '#9ee6f5', x: 1, z: 2, yaw: 0 });

  it('glow without lights, and leaving never disposes the shared glow texture', () => {
    const mesh = new VisitorWispsMesh();
    mesh.sync([wisp('a'), wisp('b')]);
    expect(mesh.root.children).toHaveLength(2);
    expect(countLights(mesh.root)).toBe(0);
    let sprites = 0;
    mesh.root.traverse((obj) => {
      if ((obj as THREE.Sprite).isSprite && (obj as THREE.Sprite).material.map === glowTexture()) sprites += 1;
    });
    expect(sprites).toBe(2);

    let textureDisposed = false;
    glowTexture()!.addEventListener('dispose', () => {
      textureDisposed = true;
    });
    mesh.sync([wisp('b')]);
    expect(mesh.root.children).toHaveLength(1);
    expect(textureDisposed).toBe(false);
  });

  it('blooms in on arrival and hops when waving', () => {
    const mesh = new VisitorWispsMesh();
    mesh.sync([wisp('a')]);
    const group = mesh.root.children[0];
    expect(group.scale.x).toBeLessThan(0.1);
    mesh.update(1, 1);
    expect(group.scale.x).toBeCloseTo(1, 5);
    const restingY = group.position.y;
    expect(mesh.wave('a')).toBe(true);
    expect(mesh.wave('missing')).toBe(false);
    mesh.update(1, 0.6);
    expect(group.position.y).toBeGreaterThan(restingY + 0.3);
  });
});

describe('click-time effect paths create no lights (source guard)', () => {
  const methodBody = (file: string, signature: string): string => {
    const src = readFileSync(new URL(`../src/client/scene/${file}`, import.meta.url), 'utf8');
    const start = src.indexOf(signature);
    expect(start, `${signature} in ${file}`).toBeGreaterThan(-1);
    // Bodies are indented two spaces; the method ends at the first "\n  }\n".
    const end = src.indexOf('\n  }\n', start);
    return src.slice(start, end);
  };
  const lightCtor = /new THREE\.\w*Light\b/;

  it('Environment.triggerPulseAt', () => {
    expect(methodBody('environment.ts', '  triggerPulseAt(x: number')).not.toMatch(lightCtor);
  });

  it('WorldScene.spawnLiveLight', () => {
    expect(methodBody('WorldScene.ts', 'private spawnLiveLight(')).not.toMatch(lightCtor);
  });

  it('VisitorWispsMesh (wisps join/leave at any moment)', () => {
    const src = readFileSync(new URL('../src/client/scene/visitors.ts', import.meta.url), 'utf8');
    expect(src).not.toMatch(lightCtor);
    expect(methodBody('visitors.ts', '  sync(wisps: VisitorWisp[])')).toContain('createGlowSprite');
  });

  it('pulse-fx module', () => {
    const src = readFileSync(new URL('../src/client/scene/pulse-fx.ts', import.meta.url), 'utf8');
    expect(src).not.toMatch(lightCtor);
  });
});
