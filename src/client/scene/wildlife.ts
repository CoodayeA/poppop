/**
 * Living 3D wildlife & night atmosphere driven by real server ecology:
 * - Honey Puffs (day meadow pollinators)
 * - Wickmoths (night moths drawn toward lit Hollow lamps & meadow blooms)
 * - Fireflies (warm dusk/night pulses over the pond & reeds)
 * - Reed Heron (wading in the pond shallows when pondLife.herons > 0)
 * - Shooting Stars (occasional clear-night meteors across the sky)
 */
import * as THREE from 'three';
import { PLACES } from '../../shared/catalog';

interface WingedBug {
  mesh: THREE.Group;
  phase: number;
  radius: number;
  baseY: number;
  speed: number;
}

export class ClearingWildlife {
  readonly root = new THREE.Group();
  private readonly honeyPuffs: WingedBug[] = [];
  private readonly wickmoths: WingedBug[] = [];
  private readonly fireflies: Array<{ mesh: THREE.Mesh; phase: number; x: number; z: number; baseY: number }> = [];
  private readonly heron: THREE.Group;
  private readonly heronNeck: THREE.Group;
  private readonly meteorGroup: THREE.Group;
  private readonly meteorMat: THREE.MeshBasicMaterial;
  private meteorTimer = 14;
  private meteorProgress = -1;
  private meteorStart = new THREE.Vector3();
  private meteorEnd = new THREE.Vector3();

  private dayPollinators = 4;
  private nightPollinators = 3;
  private hasHeron = false;
  private lampsLit = false;

  constructor() {
    this.root.name = 'clearing_wildlife';

    // 1. Honey Puffs (up to 8 reusable day bees)
    const puffMat = new THREE.MeshStandardMaterial({ color: '#f4c84b', roughness: 0.65 });
    const wingMat = new THREE.MeshBasicMaterial({ color: '#fff8e7', transparent: true, opacity: 0.72, side: THREE.DoubleSide });
    for (let i = 0; i < 8; i += 1) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 8), puffMat);
      body.scale.set(1, 0.9, 1.25);
      const wingL = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 0.05), wingMat);
      wingL.position.set(-0.06, 0.05, 0);
      const wingR = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 0.05), wingMat);
      wingR.position.set(0.06, 0.05, 0);
      g.add(body, wingL, wingR);
      g.visible = false;
      this.root.add(g);
      this.honeyPuffs.push({ mesh: g, phase: i * 1.15, radius: 1.0 + (i % 4) * 0.55, baseY: 0.55 + (i % 3) * 0.22, speed: 0.8 + (i % 3) * 0.25 });
    }

    // 2. Wickmoths (up to 8 reusable luminous night moths)
    const mothMat = new THREE.MeshBasicMaterial({ color: '#e6f4ff', transparent: true, opacity: 0.9, side: THREE.DoubleSide });
    for (let i = 0; i < 8; i += 1) {
      const g = new THREE.Group();
      const wingL = new THREE.Mesh(new THREE.PlaneGeometry(0.11, 0.07), mothMat);
      wingL.position.set(-0.05, 0, 0);
      const wingR = new THREE.Mesh(new THREE.PlaneGeometry(0.11, 0.07), mothMat);
      wingR.position.set(0.05, 0, 0);
      g.add(wingL, wingR);
      g.visible = false;
      this.root.add(g);
      this.wickmoths.push({ mesh: g, phase: i * 0.95, radius: 0.65 + (i % 4) * 0.42, baseY: 0.8 + (i % 3) * 0.35, speed: 1.1 + (i % 3) * 0.3 });
    }

    // 3. Fireflies (14 warm glowing pond/reed sparks at dusk & night)
    const pond = PLACES.pond.feature;
    for (let i = 0; i < 14; i += 1) {
      const mat = new THREE.MeshBasicMaterial({ color: '#ffe57f', transparent: true, opacity: 0 });
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.042, 6, 6), mat);
      const ang = (i / 14) * Math.PI * 2;
      const dist = 2.0 + (i % 4) * 0.85;
      const x = pond.x + Math.cos(ang) * dist;
      const z = pond.z + Math.sin(ang) * dist;
      mesh.position.set(x, 0.5, z);
      this.root.add(mesh);
      this.fireflies.push({ mesh, phase: i * 0.83, x, z, baseY: 0.45 + (i % 3) * 0.35 });
    }

    // 4. Reed Heron (low-poly graceful wading bird near pond reeds)
    this.heron = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color: '#c4cdd4', roughness: 0.75 });
    const legMat = new THREE.MeshStandardMaterial({ color: '#4c5259', roughness: 0.9 });
    const beakMat = new THREE.MeshStandardMaterial({ color: '#d8a24a', roughness: 0.6 });
    const legGeo = new THREE.CylinderGeometry(0.018, 0.015, 0.62, 6);
    const legL = new THREE.Mesh(legGeo, legMat);
    legL.position.set(-0.07, 0.31, 0);
    const legR = new THREE.Mesh(legGeo, legMat);
    legR.position.set(0.07, 0.31, 0);
    const torso = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 10), bodyMat);
    torso.scale.set(0.75, 0.72, 1.35);
    torso.position.set(0, 0.68, 0);
    this.heronNeck = new THREE.Group();
    this.heronNeck.position.set(0, 0.76, 0.18);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.045, 0.42, 7), bodyMat);
    neck.position.set(0, 0.18, 0.05);
    neck.rotation.x = 0.25;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 8), bodyMat);
    head.position.set(0, 0.38, 0.12);
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.22, 6), beakMat);
    beak.rotation.x = Math.PI / 2;
    beak.position.set(0, 0.37, 0.28);
    this.heronNeck.add(neck, head, beak);
    this.heron.add(legL, legR, torso, this.heronNeck);
    this.heron.position.set(pond.x - 1.45, 0, pond.z - 0.85);
    this.heron.rotation.y = 0.9;
    this.heron.visible = false;
    this.root.add(this.heron);

    // 5. Shooting Star (clear-night streak)
    this.meteorGroup = new THREE.Group();
    this.meteorMat = new THREE.MeshBasicMaterial({ color: '#fff4cc', transparent: true, opacity: 0 });
    const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 8), this.meteorMat);
    const tailMesh = new THREE.Mesh(new THREE.ConeGeometry(0.07, 2.2, 6), this.meteorMat);
    tailMesh.rotation.x = -Math.PI / 2;
    tailMesh.position.z = -1.1;
    this.meteorGroup.add(headMesh, tailMesh);
    this.meteorGroup.visible = false;
    this.root.add(this.meteorGroup);
  }

  setEcology(params: {
    visibleByDay: number;
    visibleByNight: number;
    herons: number;
    lampsLit: boolean;
  }): void {
    this.dayPollinators = Math.max(0, Math.min(this.honeyPuffs.length, params.visibleByDay));
    this.nightPollinators = Math.max(0, Math.min(this.wickmoths.length, params.visibleByNight));
    this.hasHeron = params.herons > 0;
    this.lampsLit = params.lampsLit;
  }

  update(elapsed: number, dt: number, nightFactor: number, raining: boolean): void {
    const garden = PLACES.garden.feature;
    const hollow = PLACES.hollow.nav;
    const isNight = nightFactor > 0.45;
    const isDuskOrNight = nightFactor > 0.25;

    // Honey puffs fly in dry daylight
    const showDay = !isNight && !raining;
    for (let i = 0; i < this.honeyPuffs.length; i += 1) {
      const b = this.honeyPuffs[i];
      b.mesh.visible = showDay && i < this.dayPollinators;
      if (!b.mesh.visible) continue;
      const ang = elapsed * b.speed + b.phase;
      b.mesh.position.set(
        garden.x + Math.cos(ang) * b.radius,
        b.baseY + Math.sin(elapsed * 4.2 + b.phase) * 0.14,
        garden.z + Math.sin(ang * 1.2) * b.radius,
      );
      b.mesh.rotation.y = ang + Math.PI / 2;
    }

    // Wickmoths orbit lit outdoor Hollow lamps at night (or meadow flowers if no lamps are lit)
    const showNight = isNight && !raining;
    const mothCenter = this.lampsLit ? { x: hollow.x + 0.6, z: hollow.z + 0.8 } : garden;
    for (let i = 0; i < this.wickmoths.length; i += 1) {
      const m = this.wickmoths[i];
      m.mesh.visible = showNight && i < this.nightPollinators;
      if (!m.mesh.visible) continue;
      const ang = elapsed * m.speed + m.phase;
      m.mesh.position.set(
        mothCenter.x + Math.cos(ang) * m.radius,
        m.baseY + Math.sin(elapsed * 3.1 + m.phase) * 0.18,
        mothCenter.z + Math.sin(ang) * m.radius,
      );
      const flap = Math.sin(elapsed * 18 + m.phase) * 0.55;
      m.mesh.children[0].rotation.z = flap;
      m.mesh.children[1].rotation.z = -flap;
    }

    // Fireflies pulse warmly over the pond at dusk & night
    for (const f of this.fireflies) {
      const mat = f.mesh.material as THREE.MeshBasicMaterial;
      if (!isDuskOrNight || raining) {
        f.mesh.visible = false;
        continue;
      }
      f.mesh.visible = true;
      const pulse = Math.max(0, Math.sin(elapsed * 1.9 + f.phase));
      mat.opacity = pulse * pulse * Math.min(1, nightFactor * 1.4);
      f.mesh.position.set(
        f.x + Math.sin(elapsed * 0.7 + f.phase) * 0.35,
        f.baseY + Math.sin(elapsed * 1.1 + f.phase * 1.3) * 0.25,
        f.z + Math.cos(elapsed * 0.6 + f.phase) * 0.35,
      );
    }

    // Reed Heron stands & occasionally dips its beak
    this.heron.visible = this.hasHeron;
    if (this.hasHeron) {
      const dip = Math.max(0, Math.sin(elapsed * 0.45) - 0.72) * 3.2;
      this.heronNeck.rotation.x = dip * 0.85;
      this.heron.position.y = Math.sin(elapsed * 0.9) * 0.015;
    }

    // Shooting stars on clear nights
    if (isNight && !raining) {
      if (this.meteorProgress < 0) {
        this.meteorTimer -= dt;
        if (this.meteorTimer <= 0) {
          this.meteorProgress = 0;
          this.meteorTimer = 20 + Math.random() * 20;
          const startAng = Math.random() * Math.PI * 2;
          this.meteorStart.set(Math.cos(startAng) * 26, 18 + Math.random() * 6, Math.sin(startAng) * 26);
          this.meteorEnd.set(
            this.meteorStart.x * -0.4 + (Math.random() - 0.5) * 14,
            10 + Math.random() * 4,
            this.meteorStart.z * -0.4 + (Math.random() - 0.5) * 14,
          );
          this.meteorGroup.visible = true;
        }
      } else {
        this.meteorProgress += dt * 0.75;
        if (this.meteorProgress >= 1) {
          this.meteorProgress = -1;
          this.meteorGroup.visible = false;
        } else {
          this.meteorGroup.position.lerpVectors(this.meteorStart, this.meteorEnd, this.meteorProgress);
          this.meteorGroup.lookAt(this.meteorEnd);
          this.meteorMat.opacity = Math.sin(this.meteorProgress * Math.PI) * 0.95;
        }
      }
    } else {
      this.meteorGroup.visible = false;
      this.meteorProgress = -1;
    }
  }
}
