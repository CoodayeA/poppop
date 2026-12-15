/**
 * Handmade miniature renderer for the clearing's Pocket Kite pet:
 * a charming stitched diamond paper-kite companion with glossy catchlight eyes,
 * rosy cheeks, fluttering ribbon ears, and a flowing multi-bow ribbon tail.
 */
import * as THREE from 'three';
import type { PetState } from '../../shared/pet';
import { createBlobShadow } from './utils';

export class PocketKiteMesh {
  readonly root = new THREE.Group();
  private readonly bodyGroup = new THREE.Group();
  private readonly leftRibbon: THREE.Mesh;
  private readonly rightRibbon: THREE.Mesh;
  private readonly tailNodes: THREE.Mesh[] = [];
  private readonly squeakRing: THREE.Mesh;
  private readonly blobShadow: THREE.Mesh;
  private targetX = 0;
  private targetZ = 0;
  private targetY = 0.42;
  private initialized = false;
  private windSqueak = false;
  private interest: PetState['interest'] = 'wind_watch';
  private playSpin = 0;

  constructor() {
    this.root.visible = false;
    this.root.name = 'pocket_kite';
    this.root.userData = { kind: 'pet', id: 1 };

    this.blobShadow = createBlobShadow(0.32);
    this.root.add(this.blobShadow);

    const paperMat = new THREE.MeshStandardMaterial({
      color: '#fbf3e1',
      roughness: 0.62,
      metalness: 0.02,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: '#df8264',
      roughness: 0.55,
      side: THREE.DoubleSide,
    });
    const bowMat = new THREE.MeshStandardMaterial({
      color: '#f2c46d',
      roughness: 0.55,
      side: THREE.DoubleSide,
    });
    const eyeMat = new THREE.MeshStandardMaterial({
      color: '#1e1a1b',
      roughness: 0.08,
      metalness: 0.15,
    });
    const glintMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
    const cheekMat = new THREE.MeshBasicMaterial({ color: '#f49a9a', transparent: true, opacity: 0.5 });

    // Sculpted plush diamond-kite body (beveled kite silhouette)
    const kiteShape = new THREE.Shape();
    kiteShape.moveTo(0, 0.34);
    kiteShape.quadraticCurveTo(0.22, 0.14, 0.28, 0.02);
    kiteShape.quadraticCurveTo(0.2, -0.18, 0, -0.34);
    kiteShape.quadraticCurveTo(-0.2, -0.18, -0.28, 0.02);
    kiteShape.quadraticCurveTo(-0.22, 0.14, 0, 0.34);
    const kiteGeo = new THREE.ExtrudeGeometry(kiteShape, {
      depth: 0.12,
      bevelEnabled: true,
      bevelThickness: 0.05,
      bevelSize: 0.04,
      bevelSegments: 4,
    });
    kiteGeo.translate(0, 0, -0.06);
    const body = new THREE.Mesh(kiteGeo, paperMat);
    body.castShadow = true;
    body.receiveShadow = true;
    this.bodyGroup.add(body);

    // Subtle decorative cross-spars on front
    const vSpar = new THREE.Mesh(new THREE.CapsuleGeometry(0.012, 0.52, 4, 8), trimMat);
    vSpar.position.set(0, 0, 0.095);
    const hSpar = new THREE.Mesh(new THREE.CapsuleGeometry(0.012, 0.42, 4, 8), trimMat);
    hSpar.rotation.z = Math.PI / 2;
    hSpar.position.set(0, 0.02, 0.095);
    this.bodyGroup.add(vSpar, hSpar);

    // Glossy eyes + catchlights + rosy cheeks
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.036, 12, 10), eyeMat);
      eye.position.set(side * 0.095, 0.06, 0.115);
      const glint = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 6), glintMat);
      glint.position.set(side * 0.095 - 0.012, 0.075, 0.144);
      const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.034, 10, 8), cheekMat);
      cheek.scale.set(1.2, 0.7, 0.35);
      cheek.position.set(side * 0.15, -0.01, 0.105);
      this.bodyGroup.add(eye, glint, cheek);
    }

    // Soft curved ribbon ears
    const earGeo = new THREE.CapsuleGeometry(0.032, 0.22, 6, 10);
    earGeo.translate(0, 0.11, 0);
    this.leftRibbon = new THREE.Mesh(earGeo, trimMat);
    this.leftRibbon.scale.set(1.1, 1, 0.42);
    this.leftRibbon.position.set(-0.14, 0.2, -0.02);
    this.leftRibbon.rotation.z = 0.42;
    this.rightRibbon = new THREE.Mesh(earGeo, trimMat);
    this.rightRibbon.scale.set(1.1, 1, 0.42);
    this.rightRibbon.position.set(0.14, 0.2, -0.02);
    this.rightRibbon.rotation.z = -0.42;
    this.bodyGroup.add(this.leftRibbon, this.rightRibbon);

    // Flowing multi-bow kite tail trailing behind
    for (let i = 0; i < 4; i += 1) {
      const bow = new THREE.Mesh(new THREE.OctahedronGeometry(0.055 - i * 0.008, 0), i % 2 === 0 ? bowMat : trimMat);
      bow.scale.set(1.3, 0.55, 0.65);
      bow.position.set(0, -0.36 - i * 0.12, -0.08 - i * 0.15);
      this.bodyGroup.add(bow);
      this.tailNodes.push(bow);
    }

    // Soft wind-squeak ring
    this.squeakRing = new THREE.Mesh(
      new THREE.RingGeometry(0.26, 0.31, 20),
      new THREE.MeshBasicMaterial({
        color: '#f2d399',
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.squeakRing.rotation.x = -Math.PI / 2;
    this.squeakRing.position.y = 0.05;
    this.root.add(this.bodyGroup, this.squeakRing);
  }

  setState(pet: PetState | null): void {
    if (!pet) {
      this.root.visible = false;
      return;
    }
    this.root.visible = true;
    this.targetX = pet.x;
    this.targetZ = pet.z;
    this.interest = pet.interest;
    this.windSqueak = pet.windSqueak;
    this.targetY =
      pet.interest === 'rooftop' ? 1.55 : pet.interest === 'wind_watch' ? 0.62 : pet.interest === 'following' ? 0.52 : 0.34;
    if (!this.initialized) {
      this.root.position.set(this.targetX, 0, this.targetZ);
      this.bodyGroup.position.y = this.targetY;
      this.initialized = true;
    }
  }

  /** Triggered when a visitor taps the Pocket Kite to toss a yarn ribbon. */
  playRibbonReaction(): void {
    this.playSpin = 1.4;
  }

  update(elapsed: number, dt: number): void {
    if (!this.root.visible) return;
    const swooping = this.interest !== 'napping' && this.interest !== 'doorstep';
    const swoopX = swooping ? Math.sin(elapsed * 0.55) * 0.75 : 0;
    const swoopZ = swooping ? Math.cos(elapsed * 0.42) * 0.55 : 0;
    const goalX = this.targetX + swoopX;
    const goalZ = this.targetZ + swoopZ;

    const dx = goalX - this.root.position.x;
    const dz = goalZ - this.root.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 0.03) {
      const step = Math.min(dist, dt * 1.45);
      this.root.position.x += (dx / dist) * step;
      this.root.position.z += (dz / dist) * step;
      this.root.rotation.y = Math.atan2(dx, dz);
    }

    if (this.playSpin > 0) {
      this.playSpin = Math.max(0, this.playSpin - dt);
      this.bodyGroup.rotation.y = this.playSpin * Math.PI * 3;
      this.bodyGroup.position.y = this.targetY + Math.sin(this.playSpin * Math.PI) * 0.48;
    } else {
      this.bodyGroup.rotation.y *= 0.9;
      const hover = Math.sin(elapsed * 2.4) * (swooping ? 0.09 : 0.03);
      this.bodyGroup.position.y += (this.targetY + hover - this.bodyGroup.position.y) * Math.min(1, dt * 4);
    }

    this.bodyGroup.rotation.z = Math.sin(elapsed * 1.6) * 0.08;
    const flutter = Math.sin(elapsed * (this.windSqueak ? 11 : 4.2)) * (this.windSqueak ? 0.34 : 0.14);
    this.leftRibbon.rotation.z = 0.42 + flutter;
    this.rightRibbon.rotation.z = -0.42 - flutter;

    this.tailNodes.forEach((bow, i) => {
      bow.position.x = Math.sin(elapsed * 4.5 - i * 0.9) * (0.05 + i * 0.03);
      bow.rotation.z = Math.sin(elapsed * 4.5 - i * 0.9) * 0.4;
    });

    (this.blobShadow.material as THREE.MeshBasicMaterial).opacity = Math.max(0.18, 0.72 - this.bodyGroup.position.y * 0.25);

    const ringMat = this.squeakRing.material as THREE.MeshBasicMaterial;
    if (this.windSqueak) {
      const pulse = (elapsed * 1.4) % 1;
      this.squeakRing.scale.setScalar(1 + pulse * 2.2);
      ringMat.opacity = (1 - pulse) * 0.55;
    } else {
      ringMat.opacity = 0;
    }
  }
}
