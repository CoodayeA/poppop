import * as THREE from 'three';
import { PLACES } from '../../shared/catalog';
import { rand01 } from '../../shared/world-clock';
import { POND_SPECIES, type PondSpecies } from '../../shared/pond';

/** Landscape motion is wall-clock driven, not tied to resident plans or brain calls. */
export class LivingPond {
  readonly root = new THREE.Group();
  private readonly fish: THREE.Group[] = [];
  private readonly stream = new THREE.Group();
  private readonly droplets: THREE.Mesh[] = [];
  private readonly splash: THREE.Mesh;
  private frozen = false;
  private species: PondSpecies | null = 'amberkip';
  private gentleMotion = false;
  /** How many of the five fish the food web currently supports. */
  private population = 5;
  private firstSeenMs: number | null = null;
  private promptedLeap: { at: number; key: string; species: PondSpecies } | null = null;

  constructor(private readonly seed: number) {
    const { x, z } = PLACES.pond.feature;
    this.root.position.set(x, 0, z);
    const bodyMat = new THREE.MeshStandardMaterial({ color: '#cba35a', roughness: 0.4 });
    for (let i = 0; i < 5; i++) {
      const fish = new THREE.Group();
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 8), bodyMat);
      body.scale.set(0.6, 0.55, 1.7);
      const tail = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.22, 3), bodyMat);
      tail.rotation.x = Math.PI / 2;
      tail.position.z = -0.38;
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 4), new THREE.MeshBasicMaterial({ color: '#263f44' }));
      eye.position.set(0.12, 0.04, 0.2);
      fish.add(body, tail, eye);
      this.root.add(fish);
      this.fish.push(fish);
    }
    this.splash = new THREE.Mesh(new THREE.RingGeometry(0.25, 0.28, 32), new THREE.MeshBasicMaterial({ color: '#e1f4ee', transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    this.splash.rotation.x = -Math.PI / 2;
    this.splash.name = 'pond-disturbance';
    this.splash.position.y = 0.14;
    this.root.add(this.splash);

    const rockMat = new THREE.MeshStandardMaterial({ color: '#718274', roughness: 0.9 });
    for (let i = 0; i < 7; i++) {
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.6 + rand01(seed, i, 101) * 0.35, 1), rockMat);
      rock.position.set(-1 + i * 0.34, 0.35 + Math.sin(i * 0.5) * 0.6, -3.1);
      rock.scale.set(0.9, 1.2, 0.85);
      rock.castShadow = true;
      this.root.add(rock);
    }
    const waterMat = new THREE.MeshStandardMaterial({ color: '#b9e8df', transparent: true, opacity: 0.65, roughness: 0.18, metalness: 0.15 });
    const fall = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 1.15, 4, 8), waterMat);
    fall.position.set(0, 0.75, -2.85);
    this.stream.add(fall);
    for (let i = 0; i < 24; i++) {
      const drop = new THREE.Mesh(new THREE.SphereGeometry(0.04, 6, 4), waterMat);
      drop.position.x = (rand01(seed, i, 102) - 0.5) * 0.65;
      this.droplets.push(drop);
      this.stream.add(drop);
    }
    this.root.add(this.stream);
  }

  setFrozen(frozen: boolean): void { this.frozen = frozen; }
  setPopulation(count: number): void { this.population = Math.max(0, Math.min(this.fish.length, Math.round(count))); }
  setGentleMotion(gentle: boolean): void { this.gentleMotion = gentle; }
  setSpecies(species: PondSpecies | null): void {
    this.species = species;
    const material = (this.fish[0].children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial;
    if (species) material.color.set(POND_SPECIES[species].color);
  }

  leap(nowMs: number, key: string, species: PondSpecies | null = this.species): void {
    if (this.frozen || !species) return;
    this.promptedLeap = { at: nowMs, key, species };
  }

  private leapState(nowMs: number) {
    const t = nowMs / 1000;
    const cycle = Math.floor(t / 22);
    const prompted = this.promptedLeap && nowMs - this.promptedLeap.at >= 0 && nowMs - this.promptedLeap.at < 3600
      ? this.promptedLeap : null;
    return {
      cycle,
      age: prompted ? (nowMs - prompted.at) / 1000 : t % 22 - (6 + rand01(this.seed, cycle, 103) * 6),
      key: `${prompted?.species ?? this.species}:${prompted?.key ?? `fish_leap:${cycle}`}`,
      index: prompted ? 0 : ((cycle % Math.max(1, this.population)) + this.population) % Math.max(1, this.population),
    };
  }

  sighting(nowMs: number): { key: string; fish: THREE.Object3D } | null {
    if (this.frozen || !this.species || this.population === 0) return null;
    const state = this.leapState(nowMs);
    return state.age >= 0.15 && state.age < 1.5 ? { key: state.key, fish: this.fish[state.index] } : null;
  }

  update(nowMs: number): void {
    this.firstSeenMs ??= nowMs;
    const t = nowMs / 1000;
    this.stream.visible = !this.frozen;
    this.droplets.forEach((drop, i) => {
      const p = ((t * 0.9 + i / 24) % 1 + 1) % 1;
      drop.position.y = 1.4 - p * 1.25;
      drop.position.z = -2.8 + p * p * 0.5;
      drop.scale.set(1, 2.5 - p, 1);
    });
    const state = this.leapState(nowMs);
    const leap = state.age / 1.6;
    this.fish.forEach((fish, i) => {
      const phase = t * (0.18 + i * 0.012) + i * 1.4;
      fish.visible = !this.frozen && this.species !== null && i < this.population;
      fish.position.set(Math.sin(phase) * (1.1 + i * 0.16), 0.115, Math.cos(phase) * (1.1 + i * 0.16));
      fish.rotation.set(0, phase + Math.PI / 2, 0);
      fish.scale.y = 0.35;
      if (i === state.index && leap > 0 && leap < 1) {
        fish.position.y += this.gentleMotion ? 0.65 : Math.sin(leap * Math.PI) * 1.25;
        fish.rotation.x = this.gentleMotion ? 0 : (leap - 0.5) * Math.PI;
        fish.scale.y = 1;
      }
    });
    const arrivalAge = (nowMs - this.firstSeenMs) / 1000;
    const quietAge = this.frozen || !this.species ? arrivalAge % 22 : arrivalAge;
    const quiet = quietAge >= 0 && quietAge < 2;
    const splashAge = quiet ? quietAge : state.age - 1.6;
    this.splash.visible = quiet || (!this.frozen && splashAge >= 0 && splashAge < 2);
    const fish = this.fish[state.index];
    this.splash.position.x = quiet ? 0 : fish.position.x;
    this.splash.position.z = quiet ? 0 : fish.position.z;
    this.splash.scale.setScalar(1 + Math.max(0, splashAge) * 3);
    (this.splash.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - splashAge / 2) * 0.7;
  }
}
