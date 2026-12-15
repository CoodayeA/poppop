import * as THREE from 'three';
import { OFFERINGS, PLACES, type OfferingId } from '../../shared/catalog';
import type { HomeItem, HomeSpot } from '../../shared/home';
import type { Offering } from '../../shared/types';
import { disposeObject3D, flatStandard } from './utils';

/** Slots for each outdoor spot, in the Hollow's local frame (the door faces +z at z = 2.08). */
const SLOTS: Record<Exclude<HomeSpot, 'shelf'>, THREE.Vector3[]> = {
  doorstep: [new THREE.Vector3(-0.95, 0, 2.6), new THREE.Vector3(0.95, 0, 2.7)],
  windowsill: [new THREE.Vector3(0.78, 0.8, 2.02), new THREE.Vector3(0.95, 0.8, 1.97), new THREE.Vector3(1.11, 0.8, 1.9)],
  garden_edge: [new THREE.Vector3(-1.75, 0, 2.35), new THREE.Vector3(-2.2, 0, 1.95), new THREE.Vector3(-2.55, 0, 1.45)],
};

/** Colour for a keepsake: the gift's own accent, or storm glass blue. */
export function keepsakeColor(item: HomeItem, offerings: Offering[]): string {
  if (item.source?.startsWith('find:')) return '#7fd3f0';
  const id = Number(item.source?.split(':')[1]);
  const offering = offerings.find(o => o.id === id);
  return offering ? OFFERINGS[offering.item as OfferingId]?.accent ?? '#c98a3c' : '#c98a3c';
}

/** Draws what the resident has set around the Hollow. Placement comes from the server; motion is local. */
export class HomeDecor {
  readonly root = new THREE.Group();
  private readonly light = new THREE.PointLight('#ffc879', 0, 4.5, 2);
  private readonly bulbs: THREE.MeshStandardMaterial[] = [];
  private readonly chimes: THREE.Group[] = [];
  private sig = '';

  constructor() {
    const { x, z } = PLACES.hollow.feature;
    this.root.position.set(x, 0, z);
    this.root.rotation.y = Math.atan2(-x, -z);
    this.root.add(this.light);
  }

  set(items: HomeItem[], offerings: Offering[]): void {
    const outdoor = items.filter(i => i.spot && i.spot !== 'shelf');
    const sig = JSON.stringify(outdoor.map(i => [i.id, i.kind, i.spot, keepsakeColor(i, offerings)]));
    if (sig === this.sig) return;
    this.sig = sig;
    for (const child of [...this.root.children]) {
      if (child === this.light) continue;
      this.root.remove(child);
      disposeObject3D(child);
    }
    this.bulbs.length = 0;
    this.chimes.length = 0;
    this.light.intensity = 0;
    const used: Record<string, number> = {};
    let firstLamp: THREE.Vector3 | null = null;
    if (outdoor.some(i => i.spot === 'windowsill')) {
      const sill = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.05, 0.16), flatStandard('#7e5a3c'));
      sill.position.set(0.95, 0.77, 1.97);
      sill.rotation.y = -0.35;
      this.root.add(sill);
    }
    for (const item of outdoor) {
      const spot = item.spot as keyof typeof SLOTS;
      const slot = SLOTS[spot][used[spot] = (used[spot] ?? -1) + 1];
      if (!slot) continue;
      const small = spot === 'windowsill';
      const obj = this.build(item, offerings, small);
      obj.position.copy(slot);
      obj.name = `home-${item.id}`;
      this.root.add(obj);
      if (item.kind === 'lamp' && !firstLamp) firstLamp = slot.clone().add(new THREE.Vector3(0, small ? 0.3 : 0.75, 0.15));
    }
    if (firstLamp) this.light.position.copy(firstLamp);
  }

  private build(item: HomeItem, offerings: Offering[], small: boolean): THREE.Group {
    const g = new THREE.Group();
    const wood = flatStandard('#7e5a3c');
    if (item.kind === 'keepsake') {
      const color = keepsakeColor(item, offerings);
      const glass = item.source?.startsWith('find:');
      const gem = new THREE.Mesh(glass ? new THREE.OctahedronGeometry(0.12, 0) : new THREE.IcosahedronGeometry(0.1, 0),
        flatStandard(color, { emissive: color, emissiveIntensity: glass ? 0.45 : 0.12 }));
      gem.position.y = 0.1;
      if (glass) gem.scale.set(0.7, 1.8, 0.7);
      g.add(gem);
      if (!small) {
        const stone = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.08, 7), flatStandard('#9b9384'));
        stone.position.y = 0.04;
        gem.position.y = 0.22;
        g.add(stone);
      }
    } else if (item.kind === 'lamp') {
      const height = small ? 0.12 : 0.6;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, height, 6), wood);
      post.position.y = height / 2;
      const bulbMat = new THREE.MeshStandardMaterial({ color: '#ffe2a6', emissive: '#ffb357', emissiveIntensity: 0.3, roughness: 0.5 });
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(small ? 0.07 : 0.11, 10, 8), bulbMat);
      bulb.position.y = height + (small ? 0.05 : 0.08);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(small ? 0.09 : 0.15, 0.08, 8), wood);
      cap.position.y = bulb.position.y + (small ? 0.08 : 0.12);
      g.add(post, bulb, cap);
      this.bulbs.push(bulbMat);
    } else if (item.kind === 'seat') {
      const stump = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.3, 0.32, 9), flatStandard('#8b6745'));
      stump.position.y = 0.16;
      const top = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.03, 9), flatStandard('#c9a56f'));
      top.position.y = 0.33;
      g.add(stump, top);
      if (small) g.scale.setScalar(0.4);
    } else {
      const frameH = small ? 0.3 : 0.95;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, frameH, 5), wood);
      post.position.set(-0.12, frameH / 2, 0);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.025, 0.025), wood);
      arm.position.set(0.03, frameH, 0);
      const swing = new THREE.Group();
      swing.position.set(0.05, frameH - 0.02, 0);
      [-0.08, 0, 0.08].forEach((x, i) => {
        const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.14 + i * 0.04, 5), flatStandard('#d9cfb8'));
        tube.position.set(x, -0.1 - i * 0.02, 0);
        swing.add(tube);
      });
      g.add(post, arm, swing);
      this.chimes.push(swing);
    }
    g.traverse(o => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
    return g;
  }

  /** `night` is 0..1, `wind` 0..1 from the landscape clock. */
  update(nowMs: number, night: number, wind: number, gentle: boolean): void {
    for (const bulb of this.bulbs) bulb.emissiveIntensity = 0.25 + night * 2.2;
    this.light.intensity = this.bulbs.length ? night * 2.4 : 0;
    const t = nowMs / 1000;
    this.chimes.forEach((swing, i) => {
      swing.rotation.z = gentle ? 0 : Math.sin(t * (1.5 + wind * 4) + i) * (0.04 + wind * 0.4);
    });
  }

  dispose(): void {
    disposeObject3D(this.root);
  }
}
