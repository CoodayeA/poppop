/**
 * Live 3D Multiplayer Visitor Lantern-Wisp Avatars.
 * Renders other visitors walking the clearing in real time as warm glowing
 * lantern-wisps with subtle floating nameplates and wave ripples.
 *
 * INVARIANT: wisps never carry a THREE.Light. Visitors join and leave at any moment, and every
 * change in the scene's light count recompiles every lit shader (a visible hitch). The warm glow
 * is an additive sprite sharing the pulse-fx glow texture instead. Guarded by tests/pulse-fx.test.ts.
 */
import * as THREE from 'three';
import type { VisitorWisp } from '../../shared/types';
import { createGlowSprite, disposeGlowSprite } from './pulse-fx';
import { canvasTexture, disposeObject3D } from './utils';

interface WispNode {
  group: THREE.Group;
  glow: THREE.Sprite | null;
  target: THREE.Vector3;
  phase: number;
  /** Seconds since the wisp appeared; drives the arrival bloom. */
  age: number;
  /** Remaining seconds of the hop + glow flare after this visitor waves. */
  wave: number;
}

const GLOW_SIZE = 1.5;
const GLOW_OPACITY = 0.55;
const ARRIVE_SECONDS = 0.7;
const WAVE_SECONDS = 1.2;

function makeNameplateSprite(name: string): THREE.Sprite {
  const tex = canvasTexture(256, 64, (ctx) => {
    ctx.clearRect(0, 0, 256, 64);
    ctx.fillStyle = 'rgba(251, 246, 234, 0.9)';
    ctx.beginPath();
    ctx.roundRect(16, 12, 224, 40, 20);
    ctx.fill();
    ctx.strokeStyle = 'rgba(56, 46, 34, 0.35)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#2d261c';
    ctx.font = '600 22px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(name.slice(0, 18), 128, 33);
  });
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.5, 0.38, 1);
  sprite.position.y = 0.85;
  return sprite;
}

export class VisitorWispsMesh {
  readonly root = new THREE.Group();
  private readonly nodes = new Map<string, WispNode>();

  constructor() {
    this.root.name = 'visitor_wisps';
  }

  sync(wisps: VisitorWisp[]): void {
    const keep = new Set(wisps.map((w) => w.id));
    for (const [id, node] of this.nodes) {
      if (!keep.has(id)) {
        this.root.remove(node.group);
        // Detach the glow first so disposeObject3D can't dispose the shared glow texture.
        if (node.glow) disposeGlowSprite(node.glow);
        disposeObject3D(node.group);
        this.nodes.delete(id);
      }
    }
    for (const w of wisps) {
      let node = this.nodes.get(w.id);
      if (!node) {
        const group = new THREE.Group();
        const core = new THREE.Mesh(
          new THREE.SphereGeometry(0.22, 14, 10),
          new THREE.MeshStandardMaterial({
            color: w.color,
            emissive: w.color,
            emissiveIntensity: 0.9,
            roughness: 0.25,
          }),
        );
        const halo = new THREE.Mesh(
          new THREE.SphereGeometry(0.34, 14, 10),
          new THREE.MeshBasicMaterial({
            color: w.color,
            transparent: true,
            opacity: 0.24,
            depthWrite: false,
          }),
        );
        const glow = createGlowSprite(w.color, GLOW_OPACITY);
        if (glow) glow.scale.setScalar(GLOW_SIZE);
        const label = makeNameplateSprite(w.name);
        group.add(core, halo, label);
        if (glow) group.add(glow);
        group.position.set(w.x, 1.35, w.z);
        group.scale.setScalar(0.01);
        this.root.add(group);
        node = {
          group,
          glow,
          target: new THREE.Vector3(w.x, 1.35, w.z),
          phase: Math.random() * Math.PI * 2,
          age: 0,
          wave: 0,
        };
        this.nodes.set(w.id, node);
      } else {
        node.target.set(w.x, 1.35, w.z);
      }
    }
  }

  /** Makes a visitor's wisp hop and flare when they wave. Returns false if the wisp isn't here. */
  wave(id: string): boolean {
    const node = this.nodes.get(id);
    if (!node) return false;
    node.wave = WAVE_SECONDS;
    return true;
  }

  update(elapsed: number, dt: number): void {
    const lerp = Math.min(1, dt * 6);
    for (const node of this.nodes.values()) {
      node.age += dt;
      node.wave = Math.max(0, node.wave - dt);
      // 0 → 1 over the wave, as a single smooth bump.
      const waveBump = node.wave > 0 ? Math.sin((1 - node.wave / WAVE_SECONDS) * Math.PI) : 0;
      const arrive = Math.min(1, node.age / ARRIVE_SECONDS);
      // Ease-out-back so the wisp blooms in with a tiny overshoot.
      const bloom = 1 + 2.2 * Math.pow(arrive - 1, 3) + 1.2 * Math.pow(arrive - 1, 2);
      node.group.scale.setScalar(Math.max(0.01, bloom));
      node.group.position.x += (node.target.x - node.group.position.x) * lerp;
      node.group.position.z += (node.target.z - node.group.position.z) * lerp;
      node.group.position.y = 1.32 + Math.sin(elapsed * 2.4 + node.phase) * 0.12 + waveBump * 0.45;
      if (node.glow) {
        const breathe = 1 + Math.sin(elapsed * 1.7 + node.phase) * 0.08;
        node.glow.scale.setScalar(GLOW_SIZE * (breathe + waveBump * 0.9));
        node.glow.material.opacity = GLOW_OPACITY * (1 + waveBump * 0.6);
      }
    }
  }
}
