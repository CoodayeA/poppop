/**
 * Handmade miniature renderer for the clearing's Pocket Kite pet:
 * a tiny round wind-loving creature with ribbon ears that glides smoothly
 * toward its server-authoritative position and flutters before wind shifts.
 */
import * as THREE from 'three';
import type { PetState } from '../../shared/pet';

export class PocketKiteMesh {
  readonly root = new THREE.Group();
  private readonly bodyGroup = new THREE.Group();
  private readonly leftRibbon: THREE.Mesh;
  private readonly rightRibbon: THREE.Mesh;
  private readonly squeakRing: THREE.Mesh;
  private targetX = 0;
  private targetZ = 0;
  private targetY = 0.28;
  private initialized = false;
  private windSqueak = false;
  private interest: PetState['interest'] = 'wind_watch';
  private playSpin = 0;

  constructor() {
    this.root.visible = false;
    this.root.name = 'pocket_kite';
    this.root.userData = { kind: 'pet', id: 1 };

    const bodyMat = new THREE.MeshStandardMaterial({
      color: '#f4ead8',
      roughness: 0.72,
      metalness: 0.02,
    });
    const ribbonMat = new THREE.MeshStandardMaterial({
      color: '#d97b66',
      roughness: 0.6,
      side: THREE.DoubleSide,
    });
    const eyeMat = new THREE.MeshStandardMaterial({
      color: '#232024',
      roughness: 0.15,
      metalness: 0.1,
    });

    // Round body
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 12), bodyMat);
    body.scale.set(1.0, 0.88, 1.08);
    body.castShadow = true;
    body.receiveShadow = true;
    this.bodyGroup.add(body);

    // Glossy eyes
    const eyeGeo = new THREE.SphereGeometry(0.036, 8, 8);
    const leftEye = new THREE.Mesh(eyeGeo, eyeMat);
    leftEye.position.set(-0.085, 0.04, 0.21);
    const rightEye = new THREE.Mesh(eyeGeo, eyeMat);
    rightEye.position.set(0.085, 0.04, 0.21);
    this.bodyGroup.add(leftEye, rightEye);

    // Ribbon ears
    const ribbonGeo = new THREE.BoxGeometry(0.08, 0.34, 0.02);
    ribbonGeo.translate(0, 0.15, 0);
    this.leftRibbon = new THREE.Mesh(ribbonGeo, ribbonMat);
    this.leftRibbon.position.set(-0.14, 0.14, -0.02);
    this.leftRibbon.rotation.z = 0.38;
    this.rightRibbon = new THREE.Mesh(ribbonGeo, ribbonMat);
    this.rightRibbon.position.set(0.14, 0.14, -0.02);
    this.rightRibbon.rotation.z = -0.38;
    this.bodyGroup.add(this.leftRibbon, this.rightRibbon);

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
      pet.interest === 'rooftop' ? 1.55 : pet.interest === 'wind_watch' ? 0.52 : pet.interest === 'following' ? 0.42 : 0.24;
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
    // Gentle gliding swoop offset around its server-authoritative spot when awake/watching wind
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
      this.bodyGroup.rotation.z = Math.sin(this.playSpin * Math.PI * 2.2) * 0.65;
      this.bodyGroup.rotation.y = this.playSpin * Math.PI * 2;
    } else {
      this.bodyGroup.rotation.z *= 0.9;
      this.bodyGroup.rotation.y *= 0.9;
    }

    const bob =
      this.interest === 'napping'
        ? Math.sin(elapsed * 1.4) * 0.015
        : Math.sin(elapsed * 3.1) * (this.interest === 'wind_watch' ? 0.09 : 0.055) + (this.playSpin > 0 ? 0.35 * Math.sin((this.playSpin / 1.4) * Math.PI) : 0);
    this.bodyGroup.position.y += (this.targetY + bob - this.bodyGroup.position.y) * Math.min(1, dt * 4);

    // Ribbon ears flutter more briskly when the wind is shifting or playing
    const flutterSpeed = this.windSqueak || this.playSpin > 0 ? 10.5 : 3.4;
    const flutterAmp = this.windSqueak || this.playSpin > 0 ? 0.48 : 0.18;
    this.leftRibbon.rotation.x = Math.sin(elapsed * flutterSpeed) * flutterAmp;
    this.rightRibbon.rotation.x = Math.sin(elapsed * flutterSpeed + 0.9) * flutterAmp;

    const ringMat = this.squeakRing.material as THREE.MeshBasicMaterial;
    if (this.windSqueak) {
      const pulse = (elapsed * 0.8) % 1;
      const scale = 1 + pulse * 1.8;
      this.squeakRing.scale.set(scale, scale, 1);
      ringMat.opacity = (1 - pulse) * 0.45;
    } else {
      ringMat.opacity = 0;
    }
  }
}
