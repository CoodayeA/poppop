/**
 * Live 3D Multiplayer Visitor Lantern-Wisp Avatars.
 * Renders other visitors walking the clearing in real time as warm glowing
 * lantern-wisps with subtle floating nameplates and wave ripples.
 */
import * as THREE from 'three';
import type { VisitorWisp } from '../../shared/types';
import { canvasTexture, disposeObject3D } from './utils';

interface WispNode {
  group: THREE.Group;
  target: THREE.Vector3;
  phase: number;
}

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
        const light = new THREE.PointLight(w.color, 0.8, 4.5);
        const label = makeNameplateSprite(w.name);
        group.add(core, halo, light, label);
        group.position.set(w.x, 1.35, w.z);
        this.root.add(group);
        node = { group, target: new THREE.Vector3(w.x, 1.35, w.z), phase: Math.random() * Math.PI * 2 };
        this.nodes.set(w.id, node);
      } else {
        node.target.set(w.x, 1.35, w.z);
      }
    }
  }

  update(elapsed: number, dt: number): void {
    const lerp = Math.min(1, dt * 6);
    for (const node of this.nodes.values()) {
      node.group.position.x += (node.target.x - node.group.position.x) * lerp;
      node.group.position.z += (node.target.z - node.group.position.z) * lerp;
      node.group.position.y = 1.32 + Math.sin(elapsed * 2.4 + node.phase) * 0.12;
    }
  }
}
