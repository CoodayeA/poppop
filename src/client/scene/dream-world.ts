/**
 * Lush, interactive 3D Dream World rendered inside the existing Three.js scene.
 * Places an animated 3D Dream-Creature (with the resident's real body & palette)
 * right inside a surreal aurora-lit diorama that responds live to visitor stardust chimes.
 */
import * as THREE from 'three';
import type { DreamScene } from '../../shared/dreams';
import type { CreatureRecord } from '../../shared/types';
import { Creature } from './creature';

interface DreamRipple {
  mesh: THREE.Mesh;
  age: number;
  maxAge: number;
}

interface SparkParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
}

export class DreamWorldView {
  readonly root = new THREE.Group();
  private readonly diorama = new THREE.Group();
  private readonly starfield: THREE.Points;
  private readonly auroraBand: THREE.Mesh;
  private readonly ripples: DreamRipple[] = [];
  private readonly sparks: SparkParticle[] = [];
  private activeDream: DreamScene | null = null;
  private dreamCreature: Creature | null = null;
  private dreamCreatureGroup = new THREE.Group();
  private animators: Array<(elapsed: number, dt: number) => void> = [];
  private attractTarget: THREE.Vector3 | null = null;
  private attractTimer = 0;
  private dreamElapsed = 0;
  private chimeCount = 0;

  constructor() {
    this.root.visible = false;
    this.root.name = 'dream_world';
    this.root.position.set(0, 60, 0);

    // Deep midnight-indigo cosmos dome so the dream is always starry even during daytime
    const cosmosDome = new THREE.Mesh(
      new THREE.SphereGeometry(34, 24, 16),
      new THREE.MeshBasicMaterial({ color: '#0f1632', side: THREE.BackSide, fog: false }),
    );
    this.root.add(cosmosDome);

    // Rich multicolored starfield dome
    const starCount = 420;
    const pos = new Float32Array(starCount * 3);
    const col = new Float32Array(starCount * 3);
    const starPalette = [new THREE.Color('#ffe8b3'), new THREE.Color('#b5dcff'), new THREE.Color('#e3c2ff'), new THREE.Color('#ffffff')];
    for (let i = 0; i < starCount; i += 1) {
      const r = 13 + Math.random() * 18;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      pos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      pos[i * 3 + 1] = r * Math.cos(phi);
      pos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
      const c = starPalette[i % starPalette.length];
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    starGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.starfield = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({ vertexColors: true, size: 0.22, transparent: true, opacity: 0.92 }),
    );
    this.root.add(this.starfield);

    // Undulating aurora ribbon overhead
    const auroraGeo = new THREE.TorusGeometry(11, 1.3, 12, 48);
    auroraGeo.scale(1.4, 0.35, 1.0);
    this.auroraBand = new THREE.Mesh(
      auroraGeo,
      new THREE.MeshBasicMaterial({
        color: '#6ce2d8',
        transparent: true,
        opacity: 0.18,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.auroraBand.position.set(0, 6.5, -4);
    this.auroraBand.rotation.x = Math.PI / 2.6;
    this.root.add(this.auroraBand);

    // Lush dream lighting (warm golden key + lavender rim + cyan underglow)
    const key = new THREE.PointLight('#ffe0a3', 3.0, 32);
    key.position.set(4.5, 7, 5);
    const rim = new THREE.PointLight('#9e8cff', 2.2, 32);
    rim.position.set(-5.5, 4, -5);
    const under = new THREE.PointLight('#6ce2d8', 1.4, 22);
    under.position.set(0, -1.5, 2);
    this.root.add(key, rim, under, this.diorama, this.dreamCreatureGroup);
  }

  enter(dream: DreamScene, creatureRecord?: CreatureRecord | null): void {
    this.activeDream = dream;
    this.dreamElapsed = 0;
    this.chimeCount = 0;
    this.attractTarget = null;
    this.attractTimer = 0;
    this.root.visible = true;
    this.rebuildDreamCreature(creatureRecord ?? null);
    this.rebuildDiorama(dream);
    // Welcoming shimmer burst when stepping into the dream
    this.triggerDreamChime(0, 0.8, 0);
  }

  exit(): void {
    this.activeDream = null;
    this.root.visible = false;
    this.attractTarget = null;
    this.attractTimer = 0;
  }

  isOpen(): boolean {
    return this.root.visible && this.activeDream !== null;
  }

  getDream(): DreamScene | null {
    return this.activeDream;
  }

  private rebuildDreamCreature(record: CreatureRecord | null): void {
    while (this.dreamCreatureGroup.children.length > 0) {
      this.dreamCreatureGroup.remove(this.dreamCreatureGroup.children[0]);
    }
    this.dreamCreature = null;
    if (!record) return;

    const dc = new Creature(record);
    dc.setAct('play');
    // Soft luminous dream aura ring beneath the dreaming PopPop
    const aura = new THREE.Mesh(
      new THREE.RingGeometry(0.48, 0.68, 24),
      new THREE.MeshBasicMaterial({ color: '#ffe599', transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false }),
    );
    aura.rotation.x = -Math.PI / 2;
    aura.position.y = 0.04;
    dc.root.add(aura);
    this.dreamCreatureGroup.add(dc.root);
    this.dreamCreature = dc;
  }

  /**
   * Spawns a luminous stardust burst + expanding ripple where the visitor clicked,
   * and draws Dream-Mottle curiously toward the starlight!
   */
  triggerDreamChime(localX = 0, localY = 0.6, localZ = 0): number {
    this.chimeCount += 1;
    const x = Math.max(-4.2, Math.min(4.2, localX));
    const z = Math.max(-4.2, Math.min(4.2, localZ));
    this.attractTarget = new THREE.Vector3(x, Math.max(0.5, localY), z);
    this.attractTimer = 4.2;

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.18, 0.32, 32),
      new THREE.MeshBasicMaterial({
        color: this.chimeCount % 2 === 0 ? '#9ef0ff' : '#ffe599',
        transparent: true,
        opacity: 0.95,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, 0.12, z);
    this.root.add(ring);
    this.ripples.push({ mesh: ring, age: 0, maxAge: 2.1 });

    // Burst of 14 rising stardust sparkles
    const colors = ['#ffe599', '#9ef0ff', '#f3b8ff', '#ffffff'];
    for (let i = 0; i < 14; i += 1) {
      const sp = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.08 + Math.random() * 0.05, 0),
        new THREE.MeshBasicMaterial({
          color: colors[i % colors.length],
          transparent: true,
          opacity: 0.95,
        }),
      );
      sp.position.set(x, localY, z);
      const ang = (i / 14) * Math.PI * 2 + Math.random() * 0.4;
      const spd = 0.9 + Math.random() * 1.4;
      this.root.add(sp);
      this.sparks.push({
        mesh: sp,
        vel: new THREE.Vector3(Math.cos(ang) * spd, 1.4 + Math.random() * 1.8, Math.sin(ang) * spd),
        age: 0,
        maxAge: 1.5 + Math.random() * 0.8,
      });
    }
    return this.chimeCount;
  }

  private clearDiorama(): void {
    this.animators = [];
    while (this.diorama.children.length > 0) {
      this.diorama.remove(this.diorama.children[0]);
    }
  }

  private rebuildDiorama(dream: DreamScene): void {
    this.clearDiorama();

    // Glowing starry island base with luminous cyan rim
    const island = new THREE.Mesh(
      new THREE.CylinderGeometry(5.6, 3.8, 0.55, 36),
      new THREE.MeshStandardMaterial({ color: '#242c4f', roughness: 0.75, metalness: 0.1 }),
    );
    island.position.y = -0.3;
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(5.62, 0.07, 10, 48),
      new THREE.MeshBasicMaterial({ color: '#7fd8ff', transparent: true, opacity: 0.6 }),
    );
    rim.rotation.x = Math.PI / 2;
    rim.position.y = -0.02;
    this.diorama.add(island, rim);

    if (dream.transformation === 'turn_door') {
      // Giant steaming porcelain teacup + tiny four-legged cottage + distant lighthouse
      const cup = new THREE.Mesh(
        new THREE.CylinderGeometry(2.8, 2.0, 2.1, 32, 1, true),
        new THREE.MeshStandardMaterial({ color: '#f5ede0', roughness: 0.3, side: THREE.DoubleSide }),
      );
      cup.position.y = 1.05;
      const tea = new THREE.Mesh(
        new THREE.CircleGeometry(2.65, 32),
        new THREE.MeshStandardMaterial({ color: '#d4904c', emissive: '#8a4c16', emissiveIntensity: 0.55, roughness: 0.15 }),
      );
      tea.rotation.x = -Math.PI / 2;
      tea.position.y = 1.85;
      this.diorama.add(cup, tea);

      const house = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.58, 0.7), new THREE.MeshStandardMaterial({ color: '#d99e6c', roughness: 0.65 }));
      const roof = new THREE.Mesh(new THREE.ConeGeometry(0.62, 0.52, 4), new THREE.MeshStandardMaterial({ color: '#784e3d', roughness: 0.75 }));
      roof.position.y = 0.54;
      roof.rotation.y = Math.PI / 4;
      const win = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.26), new THREE.MeshBasicMaterial({ color: '#ffe58a' }));
      win.position.set(0, 0.05, 0.36);
      house.add(body, roof, win);
      this.diorama.add(house);

      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.36, 18, 18), new THREE.MeshBasicMaterial({ color: '#9ef0ff' }));
      beacon.position.set(4.8, 3.2, -3.4);
      this.diorama.add(beacon);

      this.animators.push((elapsed) => {
        const ang = elapsed * 0.42;
        house.position.set(Math.cos(ang) * 2.65, 2.4 + Math.abs(Math.sin(elapsed * 4.2)) * 0.1, Math.sin(ang) * 2.65);
        house.lookAt(beacon.position.x, house.position.y, beacon.position.z);
        beacon.scale.setScalar(0.9 + Math.sin(elapsed * 2.8) * 0.18);
      });
    } else if (dream.transformation === 'two_moons') {
      // Mirror-bright tilting pond under twin glowing moons
      const pond = new THREE.Mesh(
        new THREE.CylinderGeometry(4.0, 4.0, 0.16, 40),
        new THREE.MeshStandardMaterial({ color: '#3b79a8', emissive: '#1e4a73', emissiveIntensity: 0.65, roughness: 0.12, metalness: 0.35 }),
      );
      pond.position.y = 0.1;
      const moonA = new THREE.Mesh(new THREE.SphereGeometry(1.05, 24, 24), new THREE.MeshBasicMaterial({ color: '#fff4cf' }));
      const moonB = new THREE.Mesh(new THREE.SphereGeometry(0.75, 24, 24), new THREE.MeshBasicMaterial({ color: '#9ee2ff' }));
      this.diorama.add(pond, moonA, moonB);
      this.animators.push((elapsed) => {
        moonA.position.set(-2.3, 3.6 + Math.sin(elapsed * 0.75) * 0.4, -1.6);
        moonB.position.set(2.4, 3.0 + Math.cos(elapsed * 0.9) * 0.45, -1.2);
        pond.rotation.z = Math.sin(elapsed * 0.75) * 0.1;
      });
    } else if (dream.transformation === 'water_climb') {
      // Luminous water droplets climbing uphill along a glowing spiral melody
      const drops: THREE.Mesh[] = [];
      const dropMat = new THREE.MeshStandardMaterial({ color: '#8ee4ff', emissive: '#45b6f0', emissiveIntensity: 0.85, roughness: 0.1 });
      for (let i = 0; i < 24; i += 1) {
        const drop = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 12), dropMat);
        this.diorama.add(drop);
        drops.push(drop);
      }
      this.animators.push((elapsed) => {
        drops.forEach((drop, i) => {
          const t = (elapsed * 0.24 + i / drops.length) % 1;
          const ang = t * Math.PI * 5;
          const r = 3.2 * (1 - t * 0.65);
          drop.position.set(Math.cos(ang) * r, 0.3 + t * 4.2, Math.sin(ang) * r);
          drop.scale.setScalar(0.75 + Math.sin(t * Math.PI) * 0.55);
        });
      });
    } else {
      // 'mirror_room', 'long_path', or 'float': glowing golden doorways + floating warm lanterns & prisms
      const doorFrameMat = new THREE.MeshStandardMaterial({ color: '#d8b27c', emissive: '#7a5424', emissiveIntensity: 0.45 });
      const glowMat = new THREE.MeshBasicMaterial({ color: '#ffe8a3', transparent: true, opacity: 0.75, side: THREE.DoubleSide });
      const doors: THREE.Group[] = [];
      for (let i = 0; i < 6; i += 1) {
        const ang = (i / 6) * Math.PI * 2;
        const door = new THREE.Group();
        const frame = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.85, 0.14), doorFrameMat);
        const portal = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 1.62), glowMat);
        portal.position.z = 0.08;
        door.add(frame, portal);
        door.position.set(Math.cos(ang) * 3.8, 1.05, Math.sin(ang) * 3.8);
        door.lookAt(0, 1.05, 0);
        this.diorama.add(door);
        doors.push(door);
      }
      // Floating glowing lanterns orbiting gently
      const lanterns: Array<{ mesh: THREE.Mesh; phase: number; r: number; y: number }> = [];
      const lanternMat = new THREE.MeshBasicMaterial({ color: '#ffdf85' });
      for (let i = 0; i < 10; i += 1) {
        const mesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), lanternMat);
        this.diorama.add(mesh);
        lanterns.push({ mesh, phase: i * 0.63, r: 1.6 + (i % 3) * 0.85, y: 0.8 + (i % 3) * 0.9 });
      }
      this.animators.push((elapsed) => {
        doors.forEach((d, i) => {
          d.position.y = 1.05 + Math.sin(elapsed * 0.9 + i * 1.05) * 0.28;
        });
        for (const l of lanterns) {
          const ang = elapsed * 0.35 + l.phase;
          l.mesh.position.set(Math.cos(ang) * l.r, l.y + Math.sin(elapsed * 1.4 + l.phase) * 0.4, Math.sin(ang) * l.r);
          l.mesh.rotation.y = elapsed * 0.9 + l.phase;
        }
      });
    }
  }

  update(elapsed: number, dt: number): void {
    if (!this.root.visible) return;
    this.dreamElapsed += dt;
    this.starfield.rotation.y = elapsed * 0.035;
    this.auroraBand.rotation.z = elapsed * 0.12;
    (this.auroraBand.material as THREE.MeshBasicMaterial).color.setHSL((0.52 + Math.sin(elapsed * 0.15) * 0.12) % 1, 0.72, 0.68);

    for (const fn of this.animators) fn(elapsed, dt);

    // Animate Dream-Mottle gliding, exploring, and reacting to visitor starlight chimes!
    if (this.dreamCreature) {
      const root = this.dreamCreature.root;
      let goalX = Math.cos(elapsed * 0.55) * 2.1;
      let goalZ = Math.sin(elapsed * 0.42) * 1.8;
      let goalY = 0.55 + Math.sin(elapsed * 1.6) * 0.38;

      if (this.attractTimer > 0 && this.attractTarget) {
        this.attractTimer = Math.max(0, this.attractTimer - dt);
        goalX = this.attractTarget.x;
        goalZ = this.attractTarget.z;
        goalY = this.attractTarget.y + 0.35 + Math.sin(elapsed * 5.0) * 0.22;
      }

      const dx = goalX - root.position.x;
      const dy = goalY - root.position.y;
      const dz = goalZ - root.position.z;
      root.position.x += dx * Math.min(1, dt * 2.4);
      root.position.y += dy * Math.min(1, dt * 2.8);
      root.position.z += dz * Math.min(1, dt * 2.4);
      if (Math.hypot(dx, dz) > 0.04) {
        root.rotation.y = Math.atan2(dx, dz);
      }
      this.dreamCreature.update(elapsed, dt);
    }

    // Update expanding ripples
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
        const s = 1 + p * 9.5;
        r.mesh.scale.set(s, s, 1);
        (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.9;
      }
    }

    // Update rising stardust sparkles
    for (let i = this.sparks.length - 1; i >= 0; i -= 1) {
      const sp = this.sparks[i];
      sp.age += dt;
      const p = sp.age / sp.maxAge;
      if (p >= 1) {
        this.root.remove(sp.mesh);
        sp.mesh.geometry.dispose();
        (sp.mesh.material as THREE.Material).dispose();
        this.sparks.splice(i, 1);
      } else {
        sp.mesh.position.addScaledVector(sp.vel, dt);
        sp.vel.multiplyScalar(0.96);
        sp.vel.y += dt * 0.35; // gentle dream updraft
        sp.mesh.rotation.y += dt * 4;
        sp.mesh.scale.setScalar(1 - p * 0.7);
        (sp.mesh.material as THREE.MeshBasicMaterial).opacity = 1 - p;
      }
    }
  }
}
