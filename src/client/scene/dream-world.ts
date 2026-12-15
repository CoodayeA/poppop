/**
 * Reversible 3D Dream World rendered inside the existing Three.js scene.
 * Builds a bespoke surreal diorama from the server's persisted DreamScene
 * (`turn_door`, `two_moons`, `water_climb`, `float`, `long_path`, `mirror_room`)
 * with interactive starlight Dream Chime ripples.
 */
import * as THREE from 'three';
import type { DreamScene } from '../../shared/dreams';

interface DreamRipple {
  mesh: THREE.Mesh;
  age: number;
  maxAge: number;
}

export class DreamWorldView {
  readonly root = new THREE.Group();
  private readonly diorama = new THREE.Group();
  private readonly starfield: THREE.Points;
  private readonly ripples: DreamRipple[] = [];
  private activeDream: DreamScene | null = null;
  private animators: Array<(elapsed: number, dt: number) => void> = [];

  constructor() {
    this.root.visible = false;
    this.root.name = 'dream_world';
    // Place high above the clearing so switching camera cleanly isolates the dreamscape
    this.root.position.set(0, 60, 0);

    // Dreamy twilight starfield dome around the diorama
    const starCount = 260;
    const pos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i += 1) {
      const r = 14 + Math.random() * 16;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = r * Math.cos(phi);
      pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.starfield = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({ color: '#d7e8ff', size: 0.16, transparent: true, opacity: 0.85 }),
    );
    this.root.add(this.starfield);

    // Warm dream key light + cool rim light
    const key = new THREE.PointLight('#ffdca8', 2.4, 30);
    key.position.set(4, 6, 5);
    const rim = new THREE.PointLight('#8ab8ff', 1.8, 30);
    rim.position.set(-5, 3, -4);
    this.root.add(key, rim, this.diorama);
  }

  enter(dream: DreamScene): void {
    this.activeDream = dream;
    this.root.visible = true;
    this.rebuildDiorama(dream);
  }

  exit(): void {
    this.activeDream = null;
    this.root.visible = false;
  }

  isOpen(): boolean {
    return this.root.visible && this.activeDream !== null;
  }

  getDream(): DreamScene | null {
    return this.activeDream;
  }

  /** Spawns an expanding luminous starlight ring at a local point inside the dream. */
  triggerDreamChime(localX = 0, localY = 0.6, localZ = 0): void {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.2, 0.3, 32),
      new THREE.MeshBasicMaterial({
        color: '#ffe6a8',
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(localX, localY, localZ);
    this.root.add(ring);
    this.ripples.push({ mesh: ring, age: 0, maxAge: 1.9 });
  }

  private clearDiorama(): void {
    this.animators = [];
    while (this.diorama.children.length > 0) {
      const child = this.diorama.children[0];
      this.diorama.remove(child);
    }
  }

  private rebuildDiorama(dream: DreamScene): void {
    this.clearDiorama();

    // Soft floating mist platform beneath every dream
    const floor = new THREE.Mesh(
      new THREE.CylinderGeometry(5.6, 4.4, 0.28, 32),
      new THREE.MeshStandardMaterial({ color: '#2b3354', roughness: 0.85, metalness: 0.05 }),
    );
    floor.position.y = -0.35;
    this.diorama.add(floor);

    if (dream.transformation === 'turn_door') {
      // Giant porcelain teacup with a tiny four-legged house walking along the rim toward a distant lighthouse
      const cup = new THREE.Mesh(
        new THREE.CylinderGeometry(2.8, 2.0, 2.2, 28, 1, true),
        new THREE.MeshStandardMaterial({ color: '#efe7dc', roughness: 0.35, side: THREE.DoubleSide }),
      );
      cup.position.y = 0.9;
      const tea = new THREE.Mesh(
        new THREE.CircleGeometry(2.65, 28),
        new THREE.MeshStandardMaterial({ color: '#c4864b', roughness: 0.2, emissive: '#6e3d12', emissiveIntensity: 0.4 }),
      );
      tea.rotation.x = -Math.PI / 2;
      tea.position.y = 1.75;
      const saucer = new THREE.Mesh(
        new THREE.CylinderGeometry(3.5, 2.7, 0.2, 32),
        new THREE.MeshStandardMaterial({ color: '#e6ddd0', roughness: 0.4 }),
      );
      saucer.position.y = -0.15;
      this.diorama.add(cup, tea, saucer);

      const house = new THREE.Group();
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(0.65, 0.55, 0.65),
        new THREE.MeshStandardMaterial({ color: '#d49b6a', roughness: 0.7 }),
      );
      const roof = new THREE.Mesh(
        new THREE.ConeGeometry(0.58, 0.48, 4),
        new THREE.MeshStandardMaterial({ color: '#6b4c3b', roughness: 0.8 }),
      );
      roof.position.y = 0.52;
      roof.rotation.y = Math.PI / 4;
      const win = new THREE.Mesh(
        new THREE.PlaneGeometry(0.24, 0.24),
        new THREE.MeshBasicMaterial({ color: '#ffdf88' }),
      );
      win.position.set(0, 0.04, 0.33);
      house.add(body, roof, win);
      this.diorama.add(house);

      const beacon = new THREE.Mesh(
        new THREE.SphereGeometry(0.28, 16, 16),
        new THREE.MeshBasicMaterial({ color: '#9ee2ff' }),
      );
      beacon.position.set(4.5, 2.8, -3.2);
      this.diorama.add(beacon);

      this.animators.push((elapsed) => {
        const ang = elapsed * 0.45;
        house.position.set(Math.cos(ang) * 2.65, 2.3 + Math.abs(Math.sin(elapsed * 4.2)) * 0.08, Math.sin(ang) * 2.65);
        house.lookAt(beacon.position.x, house.position.y, beacon.position.z);
        beacon.scale.setScalar(0.9 + Math.sin(elapsed * 2.5) * 0.16);
      });
    } else if (dream.transformation === 'two_moons') {
      // Twin pale moons hovering over a gently tilting luminous mirror pond
      const pond = new THREE.Mesh(
        new THREE.CylinderGeometry(3.8, 3.8, 0.18, 36),
        new THREE.MeshStandardMaterial({ color: '#3b6a8c', roughness: 0.15, metalness: 0.3, emissive: '#183852', emissiveIntensity: 0.5 }),
      );
      pond.position.y = 0.2;
      const moonA = new THREE.Mesh(
        new THREE.SphereGeometry(0.95, 24, 24),
        new THREE.MeshBasicMaterial({ color: '#f3f1dc' }),
      );
      const moonB = new THREE.Mesh(
        new THREE.SphereGeometry(0.68, 24, 24),
        new THREE.MeshBasicMaterial({ color: '#b7dcff' }),
      );
      this.diorama.add(pond, moonA, moonB);
      this.animators.push((elapsed) => {
        moonA.position.set(-2.1, 3.3 + Math.sin(elapsed * 0.7) * 0.35, -1.6);
        moonB.position.set(2.2, 2.7 + Math.cos(elapsed * 0.85) * 0.4, -1.2);
        pond.rotation.z = Math.sin(elapsed * 0.7) * 0.12;
        pond.rotation.x = Math.cos(elapsed * 0.5) * 0.08;
      });
    } else if (dream.transformation === 'water_climb') {
      // Luminous water droplets climbing uphill along a musical spiral
      const drops: THREE.Mesh[] = [];
      const dropMat = new THREE.MeshStandardMaterial({
        color: '#88d8ff',
        emissive: '#4aa8e0',
        emissiveIntensity: 0.7,
        roughness: 0.15,
      });
      for (let i = 0; i < 18; i += 1) {
        const drop = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 12), dropMat);
        this.diorama.add(drop);
        drops.push(drop);
      }
      this.animators.push((elapsed) => {
        drops.forEach((drop, i) => {
          const t = ((elapsed * 0.22 + i / drops.length) % 1);
          const ang = t * Math.PI * 4;
          const r = 2.8 * (1 - t * 0.65);
          drop.position.set(Math.cos(ang) * r, 0.3 + t * 3.8, Math.sin(ang) * r);
          drop.scale.setScalar(0.75 + Math.sin(t * Math.PI) * 0.45);
        });
      });
    } else if (dream.transformation === 'long_path') {
      // Floating lantern-lit footbridge planks stretching into dream mist
      const planks: THREE.Mesh[] = [];
      const plankMat = new THREE.MeshStandardMaterial({ color: '#9d7453', roughness: 0.85 });
      for (let i = 0; i < 10; i += 1) {
        const p = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.12, 0.55), plankMat);
        p.position.set(0, 0.3, 3.2 - i * 0.85);
        this.diorama.add(p);
        planks.push(p);
      }
      const lantern = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.32, 0),
        new THREE.MeshBasicMaterial({ color: '#ffd980' }),
      );
      lantern.position.set(0, 1.5, -3.5);
      this.diorama.add(lantern);
      this.animators.push((elapsed) => {
        planks.forEach((p, i) => {
          p.position.y = 0.25 + Math.sin(elapsed * 1.4 - i * 0.45) * 0.16;
        });
        lantern.position.y = 1.5 + Math.sin(elapsed * 1.8) * 0.25;
        lantern.rotation.y = elapsed * 0.8;
      });
    } else {
      // 'float' or 'mirror_room': zero-gravity glowing lanterns & drifting pebbles/doorways
      const floaters: Array<{ mesh: THREE.Object3D; phase: number; radius: number; baseY: number }> = [];
      const lanternMat = new THREE.MeshBasicMaterial({ color: '#ffe194' });
      const pebbleMat = new THREE.MeshStandardMaterial({ color: '#b4c6d8', roughness: 0.6 });
      for (let i = 0; i < 12; i += 1) {
        const isLantern = i % 2 === 0;
        const mesh = isLantern
          ? new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.52, 0.36), lanternMat)
          : new THREE.Mesh(new THREE.DodecahedronGeometry(0.28, 0), pebbleMat);
        const radius = 1.3 + (i % 4) * 0.85;
        const baseY = 0.6 + (i % 3) * 0.9;
        this.diorama.add(mesh);
        floaters.push({ mesh, phase: i * 0.72, radius, baseY });
      }
      this.animators.push((elapsed) => {
        for (const f of floaters) {
          const ang = elapsed * 0.3 + f.phase;
          f.mesh.position.set(Math.cos(ang) * f.radius, f.baseY + Math.sin(elapsed * 1.1 + f.phase) * 0.45, Math.sin(ang) * f.radius);
          f.mesh.rotation.y = elapsed * 0.5 + f.phase;
        }
      });
    }
  }

  update(elapsed: number, dt: number): void {
    if (!this.root.visible) return;
    this.starfield.rotation.y = elapsed * 0.03;
    for (const fn of this.animators) fn(elapsed, dt);

    for (let i = this.ripples.length - 1; i >= 0; i -= 1) {
      const r = this.ripples[i];
      r.age += dt;
      const p = r.age / r.maxAge;
      if (p >= 1) {
        this.root.remove(r.mesh);
        r.mesh.geometry.dispose();
        (r.mesh.material as THREE.Material).dispose();
        this.ripples.splice(i, 1);
      } else {
        const s = 1 + p * 8.5;
        r.mesh.scale.set(s, s, 1);
        (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.85;
      }
    }
  }
}
