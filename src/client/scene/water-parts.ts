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
        if (part.shape === 'grooved') {
          // Raised ribs run down a grooved leaf, so the two shapes read differently up close.
          for (let i = 0; i < 5; i++) {
            // Each rib runs from the rim (y 1.1) down the inside of the cone toward its tip (y 0.8).
            const rib = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.5), mat('#e3eba8'));
            const a = (i / 5) * Math.PI * 2 + Math.PI / 5;
            rib.position.set(Math.cos(a) * 0.2, 0.97, Math.sin(a) * 0.2);
            rib.lookAt(0, 0.82, 0);
            g.add(rib);
          }
        }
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
        // Water runs out through the open sluice; nothing shows while the gate is shut.
        const run = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.02, 0.7), new THREE.MeshStandardMaterial({
          color: WATER, roughness: 0.3, transparent: true, opacity: 0.6, depthWrite: false,
        }));
        run.position.set(0.25, 0.02, 0.3);
        run.visible = part.active;
        g.add(pivot, run);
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

/**
 * Plant cover drawn from the server's patch cover: meadow blossoms by the garden and reeds on the
 * bank between the pond and the Waystone. Fewer, browner and shorter as a patch dries out.
 */
export class PatchGrowth {
  readonly root = new THREE.Group();
  private readonly blossoms: THREE.Group[] = [];
  private readonly reeds: THREE.Mesh[] = [];
  private readonly stemMat = mat('#5f8a48');
  private readonly headMat = mat('#f0c95a');
  private readonly reedMat = mat('#6c8f4c');
  private sig = '';
  private readonly meadowTint = PatchGrowth.tint();
  private readonly bankTint = PatchGrowth.tint();

  /** A soft straw-colored wash over a patch's ground, fading in as it dries, so drought reads from the wide view. */
  private static tint(): THREE.Mesh {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const g = canvas.getContext('2d')!;
    const grad = g.createRadialGradient(32, 32, 4, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.6, 'rgba(255,255,255,0.8)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    const mesh = new THREE.Mesh(new THREE.CircleGeometry(1, 32), new THREE.MeshStandardMaterial({
      color: '#cdb36f', roughness: 1, transparent: true, opacity: 0, depthWrite: false,
      alphaMap: new THREE.CanvasTexture(canvas), polygonOffset: true, polygonOffsetFactor: -2,
    }));
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.025;
    mesh.receiveShadow = true;
    return mesh;
  }

  constructor() {
    const garden = PLACES.garden.nav;
    this.meadowTint.scale.setScalar(5.2);
    this.meadowTint.position.set(garden.x, 0.025, garden.z - 0.6);
    this.bankTint.scale.setScalar(2.4);
    this.bankTint.position.set(PLACES.pond.feature.x + 2.2, 0.025, PLACES.pond.feature.z + 2.6);
    this.root.add(this.meadowTint, this.bankTint);
    for (let i = 0; i < 18; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const g = new THREE.Group();
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.42, 4), this.stemMat);
      stem.position.y = 0.21;
      const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.11, 0), this.headMat);
      head.position.y = 0.45;
      g.add(stem, head);
      g.position.set(garden.x + side * (2.6 + (i % 5) * 0.35), 0, garden.z + 0.6 + Math.floor(i / 2) * 0.32 - 1.4);
      this.blossoms.push(g);
      this.root.add(g);
    }
    const bank = { x: PLACES.pond.feature.x + 2.2, z: PLACES.pond.feature.z + 2.6 };
    for (let i = 0; i < 16; i++) {
      const reed = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.035, 1, 4), this.reedMat);
      reed.position.set(bank.x + Math.cos(i * 2.4) * (0.4 + (i % 4) * 0.3), 0, bank.z + Math.sin(i * 2.4) * (0.4 + (i % 4) * 0.3));
      reed.rotation.z = Math.sin(i * 1.7) * 0.12;
      this.reeds.push(reed);
      this.root.add(reed);
    }
  }

  set(cover: { meadow: number; reed_bank: number } | null): void {
    const meadow = cover?.meadow ?? 60;
    const reeds = cover?.reed_bank ?? 55;
    const sig = `${Math.round(meadow / 5)}:${Math.round(reeds / 5)}`;
    if (sig === this.sig) return;
    this.sig = sig;
    const shown = Math.round((meadow / 100) * this.blossoms.length);
    this.blossoms.forEach((b, i) => { b.visible = i < shown; });
    const dry = (c: number) => Math.max(0, Math.min(1, (45 - c) / 35));
    this.stemMat.color.set('#5f8a48').lerp(new THREE.Color('#a08a55'), dry(meadow));
    this.headMat.color.set('#f0c95a').lerp(new THREE.Color('#8f7a52'), dry(meadow));
    this.reedMat.color.set('#6c8f4c').lerp(new THREE.Color('#a59060'), dry(reeds));
    (this.meadowTint.material as THREE.MeshStandardMaterial).opacity = dry(meadow) * 0.75;
    (this.bankTint.material as THREE.MeshStandardMaterial).opacity = dry(reeds) * 0.75;
    const height = 0.35 + (reeds / 100) * 1.25;
    this.reeds.forEach((r, i) => {
      const h = height * (0.75 + (i % 3) * 0.15);
      r.scale.y = h;
      r.position.y = h / 2;
      r.visible = i < Math.max(3, Math.round((reeds / 100) * this.reeds.length));
    });
  }

  dispose(): void {
    disposeObject3D(this.root);
  }
}
