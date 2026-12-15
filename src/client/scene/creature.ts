import * as THREE from 'three';
import type { GrowthStage } from '../../shared/catalog';
import type { CreatureRecord } from '../../shared/types';
import { flatStandard } from './utils';

const SIZE_SCALE: Record<string, number> = { tiny: 0.86, small: 1.0, medium: 1.13 };
const GROWTH_SCALE: Record<GrowthStage, number> = {
  hatchling: 0.85,
  young: 0.96,
  grown: 1.08,
  elder: 1.2,
};

interface BodyShape {
  rx: number;
  ry: number;
  rz: number;
  geometry: () => THREE.BufferGeometry;
}

const BODY_SHAPES: Record<string, BodyShape> = {
  round: { rx: 0.62, ry: 0.62, rz: 0.6, geometry: () => new THREE.SphereGeometry(1, 16, 12) },
  pear: { rx: 0.55, ry: 0.7, rz: 0.55, geometry: () => new THREE.SphereGeometry(1, 16, 12) },
  noodle: { rx: 0.4, ry: 0.78, rz: 0.4, geometry: () => new THREE.SphereGeometry(1, 16, 12) },
  bean: { rx: 0.74, ry: 0.48, rz: 0.48, geometry: () => new THREE.SphereGeometry(1, 16, 12) },
  orb: { rx: 0.62, ry: 0.6, rz: 0.6, geometry: () => new THREE.IcosahedronGeometry(1, 1) },
};

function hexOr(value: string | undefined, fallback: string): string {
  return value && /^#[0-9a-fA-F]{6}$/.test(value) ? value : fallback;
}

function addMesh(
  parent: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  x = 0,
  y = 0,
  z = 0,
  cast = true,
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = cast;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function ellipsoid(parent: THREE.Object3D, material: THREE.Material, rx: number, ry: number, rz: number, x: number, y: number, z: number): THREE.Mesh {
  const mesh = addMesh(parent, new THREE.SphereGeometry(1, 12, 9), material, x, y, z);
  mesh.scale.set(rx, ry, rz);
  return mesh;
}

/** Builds the creature from its self-chosen body parts. Origin is on the ground. */
export class Creature {
  readonly root = new THREE.Group();
  private readonly rig = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly eyes: THREE.Mesh[] = [];
  private eyeBaseScaleY = 1.15;
  private actType: string | null = null;
  private faceDir = 0;
  private readonly baseSizeScale: number;
  private growthScale = 1;

  constructor(readonly record: CreatureRecord) {
    this.root.add(this.rig);
    this.rig.add(this.head);
    this.build();

    this.baseSizeScale = SIZE_SCALE[record.body.size] ?? 1;
    this.root.scale.setScalar(this.baseSizeScale * this.growthScale * 1.32);
  }

  setAct(actType: string | null): void {
    this.actType = actType;
  }

  setGrowthStage(stage: GrowthStage | null): void {
    const next = stage ? GROWTH_SCALE[stage] ?? 1 : 1;
    if (next === this.growthScale) return;
    this.growthScale = next;
    this.root.scale.setScalar(this.baseSizeScale * this.growthScale * 1.32);
  }

  private build(): void {
    const { body } = this.record;
    const mainMat = flatStandard(hexOr(this.record.palette[0], '#9bbf7a'));
    const accentMat = flatStandard(hexOr(this.record.palette[1], '#f1c46b'));
    const thirdMat = flatStandard(hexOr(this.record.palette[2], '#3f4a3a'));
    const darkMat = new THREE.MeshStandardMaterial({ color: '#2c2520', roughness: 0.3, metalness: 0.05 });
    const whiteMat = new THREE.MeshStandardMaterial({ color: '#fbf6e9', roughness: 0.35 });
    const cheekMat = new THREE.MeshBasicMaterial({
      color: hexOr(this.record.palette[1], '#f1c46b'),
      transparent: true,
      opacity: 0.35,
    });

    const shape = BODY_SHAPES[body.body] ?? BODY_SHAPES.round;
    const hasLegs = body.legs !== 'none';
    const groundGap = hasLegs ? 0.34 : 0.24;
    const bodyY = groundGap + shape.ry;
    const headY = bodyY + shape.ry * 0.84;

    // ---------------- torso ----------------
    const torso = addMesh(this.rig, shape.geometry(), mainMat, 0, bodyY, 0);
    torso.scale.set(shape.rx, shape.ry, shape.rz);
    torso.receiveShadow = true;

    // Belly patch.
    ellipsoid(this.rig, accentMat, shape.rx * 0.55, shape.ry * 0.62, 0.12, 0, bodyY - shape.ry * 0.05, shape.rz * 0.88);

    // ---------------- legs ----------------
    if (hasLegs) {
      const legXs = body.legs === 'two' ? [-0.23, 0.23] : body.legs === 'four' ? [-0.3, -0.16, 0.16, 0.3] : [-0.34, -0.2, -0.06, 0.06, 0.2, 0.34];
      const legZs = body.legs === 'two' ? [0, 0] : body.legs === 'four' ? [-0.26, 0.26, -0.26, 0.26] : [-0.32, 0, 0.32, -0.32, 0, 0.32];
      const legHeight = groundGap + shape.ry * 0.55;
      legXs.forEach((lx, i) => {
        const lz = legZs[i] ?? 0;
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.065, legHeight, 6), thirdMat);
        leg.position.set(lx, legHeight / 2, lz * (shape.rz / 0.6));
        leg.castShadow = true;
        this.rig.add(leg);
        const foot = new THREE.Mesh(new THREE.SphereGeometry(0.095, 8, 6), thirdMat);
        foot.scale.set(1, 0.55, 1.25);
        foot.position.set(lx, 0.055, (lz * (shape.rz / 0.6)) + 0.05);
        foot.castShadow = true;
        this.rig.add(foot);
      });
    }

    // ---------------- tail ----------------
    if (body.tail !== 'none') {
      const tailZ = -shape.rz * 0.82;
      if (body.tail === 'thin') {
        const tail = addMesh(this.rig, new THREE.CylinderGeometry(0.045, 0.06, 0.8, 5), accentMat, 0, bodyY - 0.1, tailZ - 0.28);
        tail.rotation.x = -1.0;
      } else if (body.tail === 'bushy') {
        ellipsoid(this.rig, accentMat, 0.24, 0.24, 0.28, 0, bodyY - 0.08, tailZ - 0.25);
        ellipsoid(this.rig, accentMat, 0.19, 0.19, 0.22, 0, bodyY + 0.08, tailZ - 0.5);
        ellipsoid(this.rig, accentMat, 0.14, 0.14, 0.18, 0, bodyY + 0.22, tailZ - 0.7);
      } else if (body.tail === 'feathered') {
        for (let i = -1; i <= 1; i += 1) {
          const feather = addMesh(this.rig, new THREE.ConeGeometry(0.14, 0.62, 5), i === 0 ? accentMat : thirdMat, i * 0.22, bodyY + 0.02, tailZ - 0.35);
          feather.rotation.x = -1.2;
          feather.rotation.z = i * 0.35;
          feather.scale.z = 0.45;
        }
      } else if (body.tail === 'curly') {
        const curl = addMesh(this.rig, new THREE.TorusGeometry(0.22, 0.06, 6, 12, Math.PI * 1.55), accentMat, 0.08, bodyY + 0.02, tailZ - 0.22);
        curl.rotation.x = Math.PI / 2;
        curl.rotation.z = 0.4;
      }
    }

    // ---------------- wings ----------------
    if (body.wings !== 'none') {
      for (const side of [-1, 1]) {
        if (body.wings === 'tiny') {
          const wing = ellipsoid(this.rig, accentMat, 0.18, 0.27, 0.06, side * 0.38, bodyY + 0.18, -shape.rz * 0.62);
          wing.rotation.z = side * 0.55;
        } else if (body.wings === 'broad') {
          const wing = ellipsoid(this.rig, accentMat, 0.5, 0.72, 0.07, side * 0.55, bodyY + 0.28, -shape.rz * 0.58);
          wing.rotation.z = side * 0.65;
          wing.rotation.y = side * -0.35;
        } else {
          const wing = ellipsoid(this.rig, accentMat, 0.62, 0.5, 0.05, side * 0.56, bodyY + 0.28, -shape.rz * 0.58);
          wing.rotation.z = side * 0.55;
          wing.rotation.y = side * -0.4;
          const inner = ellipsoid(this.rig, thirdMat, 0.31, 0.27, 0.055, side * 0.62, bodyY + 0.28, -shape.rz * 0.56);
          inner.rotation.z = side * 0.55;
          inner.rotation.y = side * -0.4;
        }
      }
    }

    // ---------------- pattern on torso ----------------
    if (body.pattern !== 'solid') {
      const spots = [
        [0.55, 0.35],
        [-0.65, 0.18],
        [0.1, -0.35],
        [-0.3, 0.65],
        [0.86, -0.18],
        [-0.12, 0.82],
      ];
      const count = body.pattern === 'patches' ? 3 : body.pattern === 'stripes' ? 0 : spots.length;
      for (let i = 0; i < count; i += 1) {
        const [theta, phi] = spots[i % spots.length];
        const x = shape.rx * Math.cos(phi) * Math.sin(theta);
        const y = shape.ry * Math.sin(phi);
        const z = shape.rz * Math.cos(phi) * Math.cos(theta);
        const dot = ellipsoid(
          this.rig,
          i % 2 === 0 ? accentMat : thirdMat,
          body.pattern === 'patches' ? 0.19 : 0.11,
          body.pattern === 'patches' ? 0.15 : 0.095,
          0.055,
          x,
          bodyY + y,
          z * 0.985 + 0.02,
        );
        dot.castShadow = false;
      }
      if (body.pattern === 'stripes') {
        for (const frac of [-0.35, 0.05, 0.42]) {
          const ringRadius = shape.rx * Math.sqrt(Math.max(0.05, 1 - (frac * 0.9) ** 2)) * 1.01;
          const ring = addMesh(
            this.rig,
            new THREE.TorusGeometry(ringRadius, 0.045, 5, 22),
            accentMat,
            0,
            bodyY + shape.ry * frac,
            0,
            false,
          );
          ring.rotation.x = Math.PI / 2;
          ring.scale.z = shape.rz / shape.rx;
        }
      }
    }

    // ---------------- head ----------------
    this.head.position.set(0, headY, 0);
    const headMesh = addMesh(this.head, new THREE.SphereGeometry(0.44, 16, 12), mainMat, 0, 0, 0);
    headMesh.scale.set(1.02, 0.96, 0.96);
    headMesh.receiveShadow = true;

    // Eyes.
    for (const side of [-1, 1]) {
      const eye = addMesh(this.head, new THREE.SphereGeometry(0.085, 10, 8), darkMat, side * 0.165, 0.055, 0.37, false);
      eye.scale.set(0.95, this.eyeBaseScaleY, 0.85);
      this.eyes.push(eye);
      const glint = addMesh(this.head, new THREE.SphereGeometry(0.026, 6, 4), whiteMat, side * 0.165 - 0.03, 0.095, 0.435, false);
      glint.scale.set(1, 1, 0.7);
    }
    // Nose + smile.
    addMesh(this.head, new THREE.SphereGeometry(0.048, 8, 6), darkMat, 0, -0.04, 0.43, false);
    const smile = addMesh(
      this.head,
      new THREE.TorusGeometry(0.075, 0.012, 4, 10, Math.PI),
      darkMat,
      0,
      -0.115,
      0.41,
      false,
    );
    smile.rotation.z = Math.PI;

    // Cheeks.
    for (const side of [-1, 1]) {
      const cheek = ellipsoid(this.head, cheekMat, 0.1, 0.065, 0.03, side * 0.28, -0.06, 0.31);
      cheek.castShadow = false;
    }

    // ---------------- ears ----------------
    if (body.ears !== 'none') {
      for (const side of [-1, 1]) {
        if (body.ears === 'pointed') {
          const ear = addMesh(this.head, new THREE.ConeGeometry(0.14, 0.34, 5), accentMat, side * 0.24, 0.4, 0.0);
          ear.rotation.z = side * -0.25;
          ear.rotation.x = -0.08;
        } else if (body.ears === 'round') {
          const ear = ellipsoid(this.head, accentMat, 0.16, 0.16, 0.08, side * 0.33, 0.29, 0.0);
          ear.rotation.z = side * -0.12;
          const inner = ellipsoid(this.head, thirdMat, 0.08, 0.08, 0.04, side * 0.33, 0.29, 0.055);
          inner.castShadow = false;
        } else if (body.ears === 'long') {
          const ear = ellipsoid(this.head, accentMat, 0.12, 0.35, 0.09, side * 0.22, 0.55, 0.0);
          ear.rotation.z = side * -0.15;
          const inner = ellipsoid(this.head, thirdMat, 0.06, 0.24, 0.045, side * 0.23, 0.55, 0.055);
          inner.rotation.z = side * -0.15;
          inner.castShadow = false;
        } else {
          // frill: fan of small cones around the side/back of the head
          for (let i = 0; i < 3; i += 1) {
            const cone = addMesh(this.head, new THREE.ConeGeometry(0.08, 0.24, 4), i % 2 ? accentMat : thirdMat, side * (0.34 + i * 0.03), 0.1 - i * 0.12, -0.1 - i * 0.1);
            cone.rotation.z = side * -0.7;
            cone.rotation.x = 0.4;
            cone.castShadow = false;
          }
        }
      }
    }

    // ---------------- horns ----------------
    if (body.horns !== 'none') {
      if (body.horns === 'nub') {
        for (const side of [-1, 1]) {
          addMesh(this.head, new THREE.ConeGeometry(0.075, 0.2, 5), thirdMat, side * 0.16, 0.44, 0.03).rotation.z = side * -0.12;
        }
      } else if (body.horns === 'antlers') {
        for (const side of [-1, 1]) {
          const stem = addMesh(this.head, new THREE.CylinderGeometry(0.035, 0.045, 0.5, 5), accentMat, side * 0.18, 0.54, 0.0);
          stem.rotation.z = side * -0.25;
          const branch = addMesh(this.head, new THREE.CylinderGeometry(0.025, 0.03, 0.28, 5), accentMat, side * 0.25, 0.62, 0.02);
          branch.rotation.z = side * -0.8;
        }
      } else if (body.horns === 'antennae') {
        for (const side of [-1, 1]) {
          const stem = addMesh(this.head, new THREE.CylinderGeometry(0.018, 0.022, 0.55, 5), accentMat, side * 0.17, 0.62, 0.05);
          stem.rotation.z = side * -0.15;
          addMesh(this.head, new THREE.SphereGeometry(0.06, 8, 6), thirdMat, side * 0.215, 0.9, 0.05, false);
        }
      } else if (body.horns === 'crest') {
        for (let i = -1; i <= 1; i += 1) {
          const crest = addMesh(this.head, new THREE.ConeGeometry(0.1, 0.3, 5), accentMat, 0, 0.44 + (i === 0 ? 0.06 : 0), i * 0.16);
          crest.rotation.x = -0.25 + i * 0.15;
          crest.scale.z = 0.5;
        }
      }
    }

    // set all meshes to cast/receive shadows unless explicitly opted out (handled above)
    this.rig.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (mesh.isMesh) {
        if (mesh.castShadow === false) return;
        mesh.castShadow = true;
      }
    });
  }

  update(elapsed: number, dt: number): void {
    const act = this.actType;
    const isSleeping = act === 'sleep';
    const isWalking = act === 'walk';
    const isBusy = act === 'paint' || act === 'build';
    const isThinking = act === 'think';

    let bob = Math.sin(elapsed * 1.6) * 0.015;
    if (isWalking) bob = Math.abs(Math.sin(elapsed * 6.2)) * 0.075;
    if (isSleeping) bob = Math.sin(elapsed * 0.8) * 0.012 - 0.08;
    if (isBusy) bob = Math.abs(Math.sin(elapsed * 3.4)) * 0.025;
    this.rig.position.y = bob;

    this.rig.rotation.z = isWalking ? Math.sin(elapsed * 6.2) * 0.035 : 0;
    this.rig.rotation.x = isWalking ? 0.04 : 0;

    const headTilt = isSleeping ? 0.22 : isThinking ? Math.sin(elapsed * 0.7) * 0.07 : Math.sin(elapsed * 0.8) * 0.025;
    this.head.rotation.x = headTilt;
    this.head.rotation.z = isWalking ? Math.sin(elapsed * 6.2 + 0.6) * 0.045 : Math.sin(elapsed * 0.7) * 0.025;

    let eyeScale = 1;
    if (isSleeping) {
      eyeScale = 0.06;
    } else {
      const cycle = elapsed % 4.6;
      eyeScale = cycle > 4.34 && cycle < 4.5 ? 0.08 : 1;
    }
    for (const eye of this.eyes) {
      eye.scale.y = this.eyeBaseScaleY * eyeScale;
    }
  }

  dispose(): void {
    // WorldScene disposes the whole root object graph.
  }
}
