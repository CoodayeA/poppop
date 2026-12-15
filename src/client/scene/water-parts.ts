import * as THREE from 'three';
import { PLACES } from '../../shared/catalog';
import { PART_META, PATCH_ANCHOR, type WaterPart } from '../../shared/watershed';
import { disposeObject3D } from './utils';

const WOOD = '#8a6a48';
const TIN = '#b9b4a6';
const WATER = '#7fb7c4';

const ROWS: Record<WaterPart['patch'], { x: number; z: number; stepX: number; stepZ: number }> = {
  ridge: { x: 1.6, z: -0.8, stepX: 0.8, stepZ: 0 },
  meadow: { x: -1.9, z: -0.7, stepX: -0.7, stepZ: 0 },
  reed_bank: { x: -1.8, z: -0.4, stepX: 0, stepZ: -0.85 },
  pond: { x: -1.4, z: 1.2, stepX: -0.85, stepZ: 0 },
};

function mat(color: string) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.75 });
}

/** Renders the server's working parts beside their patch. State comes from the snapshot; motion is local. */
export class WaterParts {
  readonly root = new THREE.Group();
  private sig = '';
  private animated: { part: WaterPart; mover: THREE.Object3D }[] = [];

  set(parts: WaterPart[]): void {
    const sig = JSON.stringify(parts.map(p => [p.id, p.kind, p.patch, p.linkId, p.contents, p.active]));
    if (sig === this.sig) return;
    this.sig = sig;
    for (const child of [...this.root.children]) {
      this.root.remove(child);
      disposeObject3D(child);
    }
    this.animated = [];
    const perPatch = new Map<string, number>();
    const byId = new Map(parts.map(p => [p.id, p]));
    for (const raw of parts) {
      // A bell has no state of its own; it sways while whatever it watches is raised.
      const part = raw.kind === 'bell' ? { ...raw, active: Boolean(raw.linkId && byId.get(raw.linkId)?.active) } : raw;
      const slot = perPatch.get(part.patch) ?? 0;
      perPatch.set(part.patch, slot + 1);
      const anchor = PLACES[PATCH_ANCHOR[part.patch]].nav;
      // Parts line up in install order along open ground beside the patch's landmark.
      const row = ROWS[part.patch];
      const group = this.build(part);
      group.scale.setScalar(1.35);
      group.position.set(anchor.x + row.x + row.stepX * slot, 0, anchor.z + row.z + row.stepZ * slot);
      group.name = `part-${part.id}`;
      group.userData = { kind: 'part', id: part.id };
      this.root.add(group);
    }
  }

  private build(part: WaterPart): THREE.Group {
    const g = new THREE.Group();
    switch (part.kind) {
      case 'vessel': {
        const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.24, 0.5, 14, 1, true), mat(TIN));
        (cup.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
        cup.position.y = 0.25;
        const fill = part.contents / PART_META.vessel.capacity;
        const water = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.24, Math.max(0.01, fill * 0.46), 14), mat(WATER));
        water.position.y = 0.02 + (fill * 0.46) / 2;
        water.visible = fill > 0;
        g.add(cup, water);
        break;
      }
      case 'collector': {
        const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.3, 5, 1, true), mat('#6f9a55'));
        (leaf.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
        leaf.rotation.x = Math.PI;
        leaf.position.y = 0.95;
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.85, 6), mat(WOOD));
        post.position.y = 0.42;
        g.add(leaf, post);
        break;
      }
      case 'channel': {
        const trough = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.08, 1.1), mat(WOOD));
        trough.position.y = 0.3;
        trough.rotation.x = 0.15;
        g.add(trough);
        break;
      }
      case 'float': {
        const cork = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), mat('#d9b06a'));
        cork.position.y = part.active ? 0.62 : 0.2;
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.8, 5), mat(WOOD));
        pole.position.y = 0.4;
        g.add(pole, cork);
        this.animated.push({ part, mover: cork });
        break;
      }
      case 'hinge': {
        const gate = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.4, 0.04), mat(WOOD));
        gate.position.set(0.25, 0.25, 0);
        const pivot = new THREE.Group();
        pivot.add(gate);
        pivot.rotation.y = part.active ? -1.2 : 0;
        g.add(pivot);
        break;
      }
      case 'bell': {
        const frame = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.025, 6, 12, Math.PI), mat(WOOD));
        frame.position.y = 0.7;
        const swing = new THREE.Group();
        swing.position.y = 0.95;
        const bell = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.2, 10, 1, true), mat('#c99a45'));
        (bell.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
        bell.position.y = -0.22;
        swing.add(bell);
        g.add(frame, swing);
        this.animated.push({ part, mover: swing });
        break;
      }
    }
    g.traverse(o => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
    return g;
  }

  update(nowMs: number, gentle: boolean): void {
    const t = nowMs / 1000;
    for (const { part, mover } of this.animated) {
      if (part.kind === 'float') mover.position.y = (part.active ? 0.62 : 0.2) + (gentle ? 0 : Math.sin(t * 2.1 + part.id) * 0.02);
      // A raised bell keeps a slow sway so a visitor can tell it has been ringing.
      if (part.kind === 'bell') mover.rotation.z = part.active && !gentle ? Math.sin(t * 5) * 0.35 : 0;
    }
  }

  dispose(): void {
    disposeObject3D(this.root);
  }
}
