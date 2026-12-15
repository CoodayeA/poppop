/**
 * 3D floating paper lanterns drifting slowly across the pond with warm glowing halos.
 */
import * as THREE from 'three';
import type { PondLantern } from '../../server/pond-lanterns';
import { createGlowHalo } from './utils';

interface LanternNode {
  id: number;
  group: THREE.Group;
  baseX: number;
  baseZ: number;
  phase: number;
}

export class PondLanternsMesh {
  readonly root = new THREE.Group();
  private nodes: LanternNode[] = [];
  private sig = '';

  constructor() {
    this.root.name = 'pond_lanterns';
  }

  set(lanterns: PondLantern[]): void {
    const nextSig = lanterns.map((l) => `${l.id}:${l.color}`).join('|');
    if (nextSig === this.sig) return;
    this.sig = nextSig;

    for (const n of this.nodes) {
      this.root.remove(n.group);
    }
    this.nodes = [];

    for (const l of lanterns) {
      const group = new THREE.Group();
      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(0.16, 0.14, 0.04, 10),
        new THREE.MeshStandardMaterial({ color: '#7d5a3c', roughness: 0.85 }),
      );
      base.position.y = 0.03;

      const paper = new THREE.Mesh(
        new THREE.CylinderGeometry(0.12, 0.14, 0.24, 6),
        new THREE.MeshStandardMaterial({
          color: l.color,
          emissive: l.color,
          emissiveIntensity: 0.9,
          roughness: 0.45,
          transparent: true,
          opacity: 0.92,
        }),
      );
      paper.position.y = 0.16;

      const halo = new THREE.Mesh(
        new THREE.CircleGeometry(0.28, 16),
        new THREE.MeshBasicMaterial({
          color: l.color,
          transparent: true,
          opacity: 0.28,
          depthWrite: false,
        }),
      );
      halo.rotation.x = -Math.PI / 2;
      halo.position.y = 0.02;

      const glow = createGlowHalo(l.color, 1.15, 0.58);
      glow.position.y = 0.2;

      group.add(base, paper, halo, glow);
      group.position.set(l.x, 0.02, l.z);
      this.root.add(group);
      this.nodes.push({ id: l.id, group, baseX: l.x, baseZ: l.z, phase: l.id * 1.25 });
    }
  }

  update(elapsed: number): void {
    for (const n of this.nodes) {
      n.group.position.x = n.baseX + Math.sin(elapsed * 0.28 + n.phase) * 0.28;
      n.group.position.z = n.baseZ + Math.cos(elapsed * 0.22 + n.phase) * 0.22;
      n.group.position.y = 0.02 + Math.sin(elapsed * 1.9 + n.phase) * 0.015;
      n.group.rotation.y = elapsed * 0.18 + n.phase;
    }
  }
}
