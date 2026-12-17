import * as THREE from 'three';
import type { GrowthStage } from '../../shared/catalog';
import type { CreatureAbility, CreatureRecord, OutfitSpec, PublicAct } from '../../shared/types';
import { canvasTexture, createBlobShadow, createGlowHalo, disposeObject3D, flatStandard } from './utils';

const SIZE_SCALE: Record<string, number> = { tiny: 0.86, small: 1.0, medium: 1.13 };
const GROWTH_SCALE: Record<GrowthStage, number> = {
  hatchling: 0.85,
  fledgling: 0.89,
  sprout: 0.93,
  young: 0.97,
  grown: 1.02,
  wanderer: 1.07,
  elder: 1.12,
  sage: 1.16,
  luminary: 1.2,
  worldheart: 1.24,
};

interface BodyShape {
  rx: number;
  ry: number;
  rz: number;
  geometry: () => THREE.BufferGeometry;
}

const BODY_SHAPES: Record<string, BodyShape> = {
  round: { rx: 0.62, ry: 0.62, rz: 0.6, geometry: () => new THREE.SphereGeometry(1, 28, 20) },
  pear: { rx: 0.56, ry: 0.7, rz: 0.56, geometry: () => new THREE.SphereGeometry(1, 28, 20) },
  noodle: { rx: 0.42, ry: 0.78, rz: 0.42, geometry: () => new THREE.SphereGeometry(1, 28, 20) },
  bean: { rx: 0.74, ry: 0.5, rz: 0.5, geometry: () => new THREE.SphereGeometry(1, 28, 20) },
  orb: { rx: 0.62, ry: 0.6, rz: 0.6, geometry: () => new THREE.SphereGeometry(1, 28, 20) },
};

function plushStandard(color: THREE.ColorRepresentation, overrides: Partial<THREE.MeshStandardMaterialParameters> = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: 0.68,
    metalness: 0.02,
    flatShading: false,
    ...overrides,
  });
}

function createBodyPatternTexture(mainHex: string, accentHex: string, pattern: string): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  return canvasTexture(256, 256, (ctx) => {
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, mainHex);
    grad.addColorStop(1, mainHex);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);

    // Subtle soft shading at bottom
    const shade = ctx.createLinearGradient(0, 140, 0, 256);
    shade.addColorStop(0, 'rgba(0,0,0,0)');
    shade.addColorStop(1, 'rgba(30,24,18,0.12)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, 256, 256);

    ctx.fillStyle = accentHex;
    ctx.globalAlpha = 0.28;
    if (pattern === 'stripes') {
      for (const y of [68, 128, 186]) {
        ctx.beginPath();
        ctx.roundRect(0, y - 10, 256, 20, 10);
        ctx.fill();
      }
    } else if (pattern !== 'solid') {
      const spots = [
        [44, 72, 18], [192, 86, 22], [84, 152, 16], [168, 162, 20], [122, 62, 14], [220, 144, 15],
      ];
      for (const [x, y, r] of spots) {
        ctx.beginPath();
        ctx.ellipse(x, y, r * 1.15, r * 0.85, 0.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  });
}

function createWingGeometry(style: string): THREE.BufferGeometry {
  const s = new THREE.Shape();
  if (style === 'tiny') {
    s.moveTo(0, 0);
    s.bezierCurveTo(0.14, 0.22, 0.36, 0.24, 0.38, 0.04);
    s.bezierCurveTo(0.36, -0.14, 0.16, -0.18, 0, -0.06);
  } else if (style === 'broad') {
    s.moveTo(0, 0.08);
    s.bezierCurveTo(0.28, 0.56, 0.86, 0.52, 0.88, 0.06);
    s.bezierCurveTo(0.84, -0.24, 0.54, -0.44, 0.36, -0.36);
    s.bezierCurveTo(0.2, -0.32, 0.06, -0.18, 0, -0.1);
  } else {
    // Sculpted two-lobe lantern moth wing
    s.moveTo(0, 0.1);
    s.bezierCurveTo(0.26, 0.52, 0.86, 0.56, 0.92, 0.14);
    s.bezierCurveTo(0.94, -0.08, 0.66, -0.18, 0.52, -0.16);
    s.bezierCurveTo(0.7, -0.26, 0.64, -0.56, 0.34, -0.5);
    s.bezierCurveTo(0.14, -0.46, 0.04, -0.24, 0, -0.12);
  }
  s.closePath();
  return new THREE.ExtrudeGeometry(s, {
    depth: 0.025,
    bevelEnabled: true,
    bevelThickness: 0.014,
    bevelSize: 0.014,
    bevelSegments: 2,
    curveSegments: 14,
  });
}

function createWingMaterial(accentHex: string, thirdHex: string): THREE.MeshStandardMaterial {
  if (typeof document === 'undefined') {
    return plushStandard(accentHex, { roughness: 0.55, side: THREE.DoubleSide });
  }
  const tex = canvasTexture(256, 256, (ctx) => {
    const grad = ctx.createRadialGradient(90, 120, 12, 130, 128, 165);
    grad.addColorStop(0, '#fff4d6');
    grad.addColorStop(0.45, accentHex);
    grad.addColorStop(1, thirdHex);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
    // Soft glowing eye-spot on the wing
    ctx.fillStyle = 'rgba(255, 243, 198, 0.65)';
    ctx.beginPath();
    ctx.arc(150, 96, 28, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = thirdHex;
    ctx.globalAlpha = 0.75;
    ctx.beginPath();
    ctx.arc(150, 96, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  });
  return new THREE.MeshStandardMaterial({
    map: tex,
    emissive: new THREE.Color(accentHex),
    emissiveIntensity: 0.14,
    roughness: 0.52,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
}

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
  const mesh = addMesh(parent, new THREE.SphereGeometry(1, 18, 14), material, x, y, z);
  mesh.scale.set(rx, ry, rz);
  return mesh;
}

/** Builds the creature from its self-chosen body parts. Origin is on the ground. */
export class Creature {
  readonly root = new THREE.Group();
  private readonly rig = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly eyes: THREE.Mesh[] = [];
  private readonly eyeGlints: THREE.Mesh[] = [];
  private readonly legPivots: { pivot: THREE.Group; phase: number }[] = [];
  private tailPivot: THREE.Group | null = null;
  private readonly wingPivots: { pivot: THREE.Group; side: number; baseRotY: number }[] = [];
  private readonly blobShadow: THREE.Mesh;
  private lookTarget: THREE.Vector3 | null = null;
  private headYaw = 0;
  private readonly orbiters: { mesh: THREE.Object3D; radius: number; y: number; speed: number; phase: number }[] = [];
  private readonly abilities: CreatureAbility[];
  private eyeBaseScaleY = 1.15;
  private actType: string | null = null;
  private activityProp: THREE.Group | null = null;
  private fishingFloat: THREE.Mesh | null = null;
  private fishingLine: THREE.Line | null = null;
  private releasedFish: THREE.Mesh | null = null;
  private actTiming: Pick<PublicAct, 'startedAt' | 'endsAt'> | null = null;
  private fishingState = { caught: false, frozen: false };
  private craftSparks: THREE.Mesh[] = [];
  private actElapsed = 0;
  private waveTimer = 0;
  private paused = false;
  private faceDir = 0;
  private readonly baseSizeScale: number;
  private growthScale = 1;
  private levitateOffset = 0;
  private giantBoost = 1;

  constructor(
    readonly record: CreatureRecord,
    options: { abilities?: CreatureAbility[] } = {},
  ) {
    this.abilities = options.abilities ?? [];
    this.blobShadow = createBlobShadow(0.76);
    this.root.add(this.blobShadow);
    this.root.add(this.rig);
    this.rig.add(this.head);
    this.build();

    if (this.abilities.some((a) => a.visual === 'levitate')) this.levitateOffset = 0.36;
    if (this.abilities.some((a) => a.visual === 'giant_stride')) this.giantBoost = 1.18;

    this.baseSizeScale = SIZE_SCALE[record.body.size] ?? 1;
    this.root.scale.setScalar(this.baseSizeScale * this.growthScale * this.giantBoost * 1.32);
  }

  setAct(actType: string | null, timing?: Pick<PublicAct, 'startedAt' | 'endsAt'> | null, fishing = { caught: false, frozen: false }): void {
    this.actTiming = timing ?? null;
    this.fishingState = fishing;
    if (actType === this.actType) return;
    if (this.activityProp) {
      this.root.remove(this.activityProp);
      disposeObject3D(this.activityProp);
      this.activityProp = null;
      this.fishingFloat = null;
      this.fishingLine = null;
      this.releasedFish = null;
    }
    this.actType = actType;
    this.actElapsed = 0;
    if (actType === 'fish') {
      const prop = new THREE.Group();
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.028, 2.2, 7), flatStandard('#9c7546'));
      rod.position.set(0.45, 1.15, 0.75);
      rod.rotation.x = 0.65;
      rod.castShadow = true;
      const lineGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0.45, 2.03, 1.42), new THREE.Vector3(0.45, 0.1, 2.1)]);
      const line = new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: '#e5e3c6', transparent: true, opacity: 0.8 }));
      line.name = 'fishing-line';
      const float = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 7), flatStandard('#e99871'));
      float.name = 'fishing-float';
      float.position.set(0.45, 0.1, 2.1);
      const fish = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 7), flatStandard('#b7dce4'));
      fish.name = 'released-fish';
      fish.scale.set(0.6, 0.7, 1.5);
      fish.visible = false;
      prop.add(rod, line, float, fish);
      this.root.add(prop);
      this.activityProp = prop;
      this.fishingFloat = float;
      this.fishingLine = line;
      this.releasedFish = fish;
    }
    if (actType === 'forage' || actType === 'eat') {
      const prop = new THREE.Group();
      const basket = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.085, 8, 16), flatStandard('#ba915a'));
      basket.rotation.x = Math.PI / 2;
      basket.position.set(0.55, 0.25, 0.4);
      prop.add(basket);
      this.root.add(prop);
      this.activityProp = prop;
    }
  }

  /** A point just above the top of the head, for floating bubbles. */
  headWorldPosition(target: THREE.Vector3): THREE.Vector3 {
    this.head.updateWorldMatrix(true, false);
    this.head.getWorldPosition(target);
    target.y += 0.95 * this.root.scale.y;
    return target;
  }

  setPaused(paused: boolean): void { this.paused = paused; }

  /** Joyful hop & head-perk reaction when a visitor whistles or waves nearby. */
  triggerWave(): void {
    this.waveTimer = 2.2;
  }

  /** Optional world-space point for clamped head look-at (e.g. visitor in Walk Mode or Waystone guest). */
  setLookTarget(worldPos: THREE.Vector3 | null): void {
    this.lookTarget = worldPos ? worldPos.clone() : null;
  }

  setGrowthStage(stage: GrowthStage | null): void {
    const next = stage ? GROWTH_SCALE[stage] ?? 1 : 1;
    if (next === this.growthScale) return;
    this.growthScale = next;
    this.root.scale.setScalar(this.baseSizeScale * this.growthScale * this.giantBoost * 1.32);
  }

  private build(): void {
    const { body } = this.record;
    const mainHex = hexOr(this.record.palette[0], '#9bbf7a');
    const accentHex = hexOr(this.record.palette[1], '#f1c46b');
    const thirdHex = hexOr(this.record.palette[2], '#5e6b58');
    const bodyTex = createBodyPatternTexture(mainHex, accentHex, body.pattern);
    const mainMat = plushStandard(bodyTex ? '#ffffff' : mainHex, bodyTex ? { map: bodyTex } : {});
    const headMat = plushStandard(mainHex);
    const accentMat = plushStandard(accentHex);
    const thirdMat = plushStandard(thirdHex);
    // Warm harmonized paw color (blended main + accent so legs never look like black sticks)
    const pawColor = new THREE.Color(mainHex).lerp(new THREE.Color(accentHex), 0.42).lerp(new THREE.Color('#5a4838'), 0.22);
    const pawMat = plushStandard(pawColor);
    const bellyColor = new THREE.Color(mainHex).lerp(new THREE.Color('#fff7e6'), 0.62);
    const bellyMat = plushStandard(bellyColor);
    const darkMat = new THREE.MeshStandardMaterial({ color: '#1e1918', roughness: 0.1, metalness: 0.14 });
    const whiteMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
    const cheekMat = new THREE.MeshBasicMaterial({
      color: '#f49a9a',
      transparent: true,
      opacity: 0.52,
    });

    const shape = BODY_SHAPES[body.body] ?? BODY_SHAPES.round;
    const hasLegs = body.legs !== 'none';
    const groundGap = hasLegs ? 0.26 : 0.2;
    const bodyY = groundGap + shape.ry;
    const headY = bodyY + shape.ry * 0.92 + 0.08;

    // ---------------- torso ----------------
    const torso = addMesh(this.rig, shape.geometry(), mainMat, 0, bodyY, 0);
    torso.scale.set(shape.rx, shape.ry, shape.rz);
    torso.receiveShadow = true;

    // Soft cream plush belly patch
    const belly = ellipsoid(this.rig, bellyMat, shape.rx * 0.56, shape.ry * 0.58, shape.rz * 0.34, 0, bodyY - shape.ry * 0.08, shape.rz * 0.72);
    belly.castShadow = false;

    // ---------------- stubby plush paws ----------------
    if (hasLegs) {
      const legXs = body.legs === 'two' ? [-0.24, 0.24] : body.legs === 'four' ? [-0.28, -0.18, 0.18, 0.28] : [-0.32, -0.22, -0.12, 0.12, 0.22, 0.32];
      const legZs = body.legs === 'two' ? [0.04, 0.04] : body.legs === 'four' ? [-0.2, 0.22, -0.2, 0.22] : [-0.26, 0.02, 0.26, -0.26, 0.02, 0.26];
      const legHeight = groundGap + shape.ry * 0.38;
      const capLen = Math.max(0.06, legHeight - 0.2);
      legXs.forEach((lx, i) => {
        const lz = legZs[i] ?? 0;
        const pivot = new THREE.Group();
        pivot.position.set(lx, legHeight, lz * (shape.rz / 0.6));
        const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, capLen, 8, 14), pawMat);
        leg.position.set(0, -legHeight * 0.45, 0);
        leg.castShadow = true;
        pivot.add(leg);
        const foot = new THREE.Mesh(new THREE.SphereGeometry(0.115, 14, 10), pawMat);
        foot.scale.set(1.05, 0.62, 1.32);
        foot.position.set(0, -legHeight + 0.07, 0.055);
        foot.castShadow = true;
        pivot.add(foot);
        this.rig.add(pivot);
        this.legPivots.push({ pivot, phase: i * Math.PI });
      });
    }

    // ---------------- tail ----------------
    if (body.tail !== 'none') {
      const tailZ = -shape.rz * 0.82;
      const tailPivot = new THREE.Group();
      tailPivot.position.set(0, bodyY, tailZ);
      this.rig.add(tailPivot);
      this.tailPivot = tailPivot;
      if (body.tail === 'thin') {
        const tail = addMesh(tailPivot, new THREE.CylinderGeometry(0.045, 0.06, 0.8, 5), accentMat, 0, -0.1, -0.28);
        tail.rotation.x = -1.0;
      } else if (body.tail === 'bushy') {
        ellipsoid(tailPivot, accentMat, 0.24, 0.24, 0.28, 0, -0.08, -0.25);
        ellipsoid(tailPivot, accentMat, 0.19, 0.19, 0.22, 0, 0.08, -0.5);
        ellipsoid(tailPivot, accentMat, 0.14, 0.14, 0.18, 0, 0.22, -0.7);
      } else if (body.tail === 'feathered') {
        for (let i = -1; i <= 1; i += 1) {
          const feather = addMesh(tailPivot, new THREE.ConeGeometry(0.14, 0.62, 5), i === 0 ? accentMat : thirdMat, i * 0.22, 0.02, -0.35);
          feather.rotation.x = -1.2;
          feather.rotation.z = i * 0.35;
          feather.scale.z = 0.45;
        }
      } else if (body.tail === 'curly') {
        const curl = addMesh(tailPivot, new THREE.TorusGeometry(0.22, 0.06, 6, 12, Math.PI * 1.55), accentMat, 0.08, 0.02, -0.22);
        curl.rotation.x = Math.PI / 2;
        curl.rotation.z = 0.4;
      }
    }

    // ---------------- sculpted Bézier wings ----------------
    if (body.wings !== 'none') {
      const wingGeo = createWingGeometry(body.wings);
      const wingMat = createWingMaterial(accentHex, thirdHex);
      for (const side of [-1, 1]) {
        const wPivot = new THREE.Group();
        wPivot.position.set(side * 0.18, bodyY + 0.22, -shape.rz * 0.58);
        const wingMesh = new THREE.Mesh(wingGeo, wingMat);
        wingMesh.scale.x = side;
        wingMesh.castShadow = true;
        wPivot.add(wingMesh);
        const baseRotY = side * -0.45;
        wPivot.rotation.y = baseRotY;
        this.rig.add(wPivot);
        this.wingPivots.push({ pivot: wPivot, side, baseRotY });
      }
    }

    // ---------------- head ----------------
    this.head.position.set(0, headY, 0.02);
    const headMesh = addMesh(this.head, new THREE.SphereGeometry(0.47, 28, 20), headMat, 0, 0, 0);
    headMesh.scale.set(1.06, 0.96, 0.98);
    headMesh.receiveShadow = true;

    // Glossy expressive eyes with dual catchlights
    for (const side of [-1, 1]) {
      const eye = addMesh(this.head, new THREE.SphereGeometry(0.092, 16, 12), darkMat, side * 0.175, 0.06, 0.39, false);
      eye.scale.set(0.96, this.eyeBaseScaleY, 0.82);
      this.eyes.push(eye);
      // Primary & secondary specular catchlights (hidden when eyes close/sleep)
      this.eyeGlints.push(
        addMesh(this.head, new THREE.SphereGeometry(0.029, 10, 8), whiteMat, side * 0.175 - 0.028, 0.102, 0.455, false),
        addMesh(this.head, new THREE.SphereGeometry(0.014, 8, 6), whiteMat, side * 0.175 + 0.026, 0.035, 0.455, false),
      );
    }
    // Cute rounded nose + smile
    addMesh(this.head, new THREE.SphereGeometry(0.042, 12, 8), darkMat, 0, -0.025, 0.455, false);
    const smile = addMesh(
      this.head,
      new THREE.TorusGeometry(0.068, 0.013, 8, 16, Math.PI),
      darkMat,
      0,
      -0.095,
      0.435,
      false,
    );
    smile.rotation.z = Math.PI;

    // Soft rosy blush cheeks
    for (const side of [-1, 1]) {
      const cheek = ellipsoid(this.head, cheekMat, 0.11, 0.065, 0.025, side * 0.295, -0.045, 0.35);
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
        const bulbMat = new THREE.MeshStandardMaterial({
          color: '#fff1bd',
          emissive: accentHex,
          emissiveIntensity: 0.95,
          roughness: 0.25,
        });
        for (const side of [-1, 1]) {
          const curve = new THREE.CatmullRomCurve3([
            new THREE.Vector3(side * 0.13, 0.38, 0.04),
            new THREE.Vector3(side * 0.22, 0.62, 0.08),
            new THREE.Vector3(side * 0.3, 0.78, 0.02),
          ]);
          addMesh(this.head, new THREE.TubeGeometry(curve, 14, 0.02, 8, false), accentMat, 0, 0, 0);
          const bulb = addMesh(this.head, new THREE.SphereGeometry(0.062, 14, 10), bulbMat, side * 0.3, 0.79, 0.02, false);
          bulb.add(createGlowHalo('#ffe599', 0.42, 0.55));
        }
      } else if (body.horns === 'crest') {
        for (let i = -1; i <= 1; i += 1) {
          const crest = addMesh(this.head, new THREE.ConeGeometry(0.1, 0.3, 5), accentMat, 0, 0.44 + (i === 0 ? 0.06 : 0), i * 0.16);
          crest.rotation.x = -0.25 + i * 0.15;
          crest.scale.z = 0.5;
        }
      }
    }

    // ---------------- outfit & ability visuals ----------------
    if (this.record.outfit) {
      this.buildOutfit(this.record.outfit, bodyY, shape);
    }
    this.buildAbilityVisuals(bodyY);
    const sparkMat = new THREE.MeshBasicMaterial({ color: '#ffe082', transparent: true, opacity: 0.9 });
    for (let i = 0; i < 4; i += 1) {
      const spark = new THREE.Mesh(new THREE.OctahedronGeometry(0.055, 0), sparkMat);
      spark.visible = false;
      this.rig.add(spark);
      this.craftSparks.push(spark);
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

  private buildOutfit(outfit: OutfitSpec, bodyY: number, shape: BodyShape): void {
    const matA = flatStandard(hexOr(outfit.primaryColor, '#4f7a48'));
    const matB = flatStandard(hexOr(outfit.secondaryColor, '#f1c46b'));
    const matC = flatStandard(hexOr(outfit.accentColor, '#b4613e'));

    // Hats on head
    switch (outfit.hat) {
      case 'wizard': {
        const brim = addMesh(this.head, new THREE.CylinderGeometry(0.62, 0.62, 0.05, 14), matA, 0, 0.39, 0);
        brim.rotation.z = -0.06;
        const cone = addMesh(this.head, new THREE.ConeGeometry(0.36, 0.85, 12), matA, 0, 0.8, 0);
        cone.rotation.z = -0.08;
        addMesh(this.head, new THREE.TorusGeometry(0.35, 0.045, 5, 14), matB, 0, 0.44, 0).rotation.x = Math.PI / 2;
        break;
      }
      case 'crown': {
        const band = addMesh(this.head, new THREE.TorusGeometry(0.31, 0.055, 6, 14), matB, 0, 0.42, 0);
        band.rotation.x = Math.PI / 2;
        for (let i = 0; i < 5; i += 1) {
          const a = (i / 5) * Math.PI * 2;
          addMesh(this.head, new THREE.ConeGeometry(0.065, 0.22, 4), matB, Math.cos(a) * 0.28, 0.54, Math.sin(a) * 0.28);
        }
        break;
      }
      case 'beret': {
        const beret = ellipsoid(this.head, matA, 0.46, 0.14, 0.46, 0.05, 0.43, 0);
        beret.rotation.z = -0.18;
        addMesh(this.head, new THREE.CylinderGeometry(0.03, 0.03, 0.1, 6), matC, 0.08, 0.57, 0);
        break;
      }
      case 'mushroom_cap': {
        const cap = new THREE.Mesh(
          new THREE.SphereGeometry(0.58, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
          matC,
        );
        cap.position.set(0, 0.32, 0);
        cap.castShadow = true;
        this.head.add(cap);
        for (const [sx, sy, sz] of [
          [0.24, 0.58, 0.2],
          [-0.22, 0.55, 0.18],
          [0.02, 0.62, -0.25],
        ] as [number, number, number][]) {
          ellipsoid(this.head, matB, 0.085, 0.04, 0.085, sx, sy, sz).castShadow = false;
        }
        break;
      }
      case 'halo': {
        const haloMat = new THREE.MeshStandardMaterial({
          color: hexOr(outfit.secondaryColor, '#ffe999'),
          emissive: new THREE.Color(hexOr(outfit.secondaryColor, '#ffe999')),
          emissiveIntensity: 1.2,
          roughness: 0.2,
        });
        const halo = addMesh(this.head, new THREE.TorusGeometry(0.36, 0.04, 6, 20), haloMat, 0, 0.68, 0, false);
        halo.rotation.x = Math.PI / 2;
        break;
      }
      case 'astronaut_visor': {
        const glassMat = new THREE.MeshStandardMaterial({
          color: '#cfe9ff',
          transparent: true,
          opacity: 0.34,
          roughness: 0.12,
          metalness: 0.2,
        });
        addMesh(this.head, new THREE.SphereGeometry(0.55, 16, 12), glassMat, 0, 0.02, 0, false);
        addMesh(this.head, new THREE.TorusGeometry(0.45, 0.05, 6, 16), matB, 0, -0.35, 0).rotation.x = Math.PI / 2;
        break;
      }
      case 'leaf_hood': {
        const hood = new THREE.Mesh(
          new THREE.SphereGeometry(0.5, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.62),
          matA,
        );
        hood.position.set(0, 0.06, -0.04);
        hood.rotation.x = -0.25;
        this.head.add(hood);
        const sprout = addMesh(this.head, new THREE.ConeGeometry(0.1, 0.3, 5), matB, 0, 0.6, 0);
        sprout.rotation.z = 0.22;
        break;
      }
      default:
        break;
    }

    // Cloaks on body rig
    switch (outfit.cloak) {
      case 'cape': {
        const cape = addMesh(this.rig, new THREE.BoxGeometry(shape.rx * 1.65, shape.ry * 1.45, 0.09), matA, 0, bodyY - 0.05, -shape.rz * 0.92);
        cape.rotation.x = 0.24;
        break;
      }
      case 'poncho': {
        const poncho = addMesh(this.rig, new THREE.ConeGeometry(shape.rx * 1.25, shape.ry * 1.25, 10, 1, true), matA, 0, bodyY + 0.08, 0);
        poncho.material = matA.clone();
        poncho.material.side = THREE.DoubleSide;
        break;
      }
      case 'scarf': {
        const neckY = bodyY + shape.ry * 0.68;
        const softScarf = plushStandard(hexOr(outfit.accentColor, '#d8a657'));
        const softTail = plushStandard(hexOr(outfit.secondaryColor, '#f1c46b'));
        addMesh(this.rig, new THREE.TorusGeometry(shape.rx * 0.6, 0.082, 12, 28), softScarf, 0, neckY, 0.02).rotation.x = Math.PI / 2;
        const tail = addMesh(this.rig, new THREE.CapsuleGeometry(0.065, 0.28, 6, 12), softTail, 0.25, neckY - 0.2, shape.rz * 0.62);
        tail.scale.set(1.25, 1, 0.45);
        tail.rotation.z = -0.22;
        break;
      }
      case 'star_mantle': {
        const mantleMat = new THREE.MeshStandardMaterial({
          color: hexOr(outfit.primaryColor, '#263459'),
          emissive: new THREE.Color(hexOr(outfit.secondaryColor, '#8ed6ff')),
          emissiveIntensity: 0.45,
          roughness: 0.6,
          side: THREE.DoubleSide,
        });
        addMesh(this.rig, new THREE.ConeGeometry(shape.rx * 1.32, shape.ry * 1.5, 12, 1, true), mantleMat, 0, bodyY, 0);
        break;
      }
      case 'coat': {
        addMesh(this.rig, new THREE.CylinderGeometry(shape.rx * 0.98, shape.rx * 1.12, shape.ry * 1.35, 12), matA, 0, bodyY - 0.05, 0);
        addMesh(this.rig, new THREE.TorusGeometry(shape.rx * 1.0, 0.06, 5, 14), matB, 0, bodyY - 0.18, 0).rotation.x = Math.PI / 2;
        break;
      }
      default:
        break;
    }

    // Accessories
    switch (outfit.accessory) {
      case 'glasses': {
        for (const side of [-1, 1]) {
          addMesh(this.head, new THREE.TorusGeometry(0.11, 0.018, 5, 14), matB, side * 0.165, 0.055, 0.44, false);
        }
        addMesh(this.head, new THREE.BoxGeometry(0.12, 0.018, 0.018), matB, 0, 0.055, 0.44, false);
        break;
      }
      case 'lantern_satchel': {
        const pouchMat = plushStandard(hexOr(outfit.accentColor, '#9c6644'));
        const bag = ellipsoid(this.rig, pouchMat, 0.13, 0.14, 0.085, shape.rx * 0.88, bodyY - 0.14, 0.14);
        bag.rotation.z = -0.18;
        const glowMat = new THREE.MeshStandardMaterial({
          color: '#fff1be',
          emissive: new THREE.Color(hexOr(outfit.secondaryColor, '#ffd37a')),
          emissiveIntensity: 1.35,
          roughness: 0.2,
        });
        const miniLantern = addMesh(this.rig, new THREE.SphereGeometry(0.068, 12, 10), glowMat, shape.rx * 0.96, bodyY - 0.28, 0.18, false);
        miniLantern.add(createGlowHalo('#ffd980', 0.48, 0.6));
        break;
      }
      case 'staff': {
        const rod = addMesh(this.rig, new THREE.CylinderGeometry(0.035, 0.04, 1.45, 6), matC, shape.rx + 0.38, bodyY + 0.1, 0.22);
        rod.rotation.z = -0.1;
        const gemMat = new THREE.MeshStandardMaterial({
          color: hexOr(outfit.secondaryColor, '#7be8d8'),
          emissive: new THREE.Color(hexOr(outfit.secondaryColor, '#7be8d8')),
          emissiveIntensity: 1.2,
        });
        addMesh(this.rig, new THREE.OctahedronGeometry(0.14, 0), gemMat, shape.rx + 0.46, bodyY + 0.88, 0.22, false);
        break;
      }
      case 'wings_aura': {
        const wMat = new THREE.MeshStandardMaterial({
          color: hexOr(outfit.secondaryColor, '#b9f0ff'),
          emissive: new THREE.Color(hexOr(outfit.secondaryColor, '#b9f0ff')),
          emissiveIntensity: 0.85,
          transparent: true,
          opacity: 0.72,
        });
        for (const side of [-1, 1]) {
          const wing = ellipsoid(this.rig, wMat, 0.65, 0.48, 0.05, side * 0.68, bodyY + 0.34, -shape.rz * 0.7);
          wing.rotation.z = side * 0.45;
          wing.rotation.y = side * -0.45;
        }
        break;
      }
      case 'flower_garland': {
        for (let i = 0; i < 7; i += 1) {
          const a = (i / 7) * Math.PI * 2;
          addMesh(
            this.rig,
            new THREE.IcosahedronGeometry(0.085, 0),
            i % 2 === 0 ? matB : matC,
            Math.cos(a) * shape.rx * 0.72,
            bodyY + shape.ry * 0.72,
            Math.sin(a) * shape.rz * 0.72,
            false,
          );
        }
        break;
      }
      case 'orbiting_orbs': {
        const orbMat = new THREE.MeshStandardMaterial({
          color: hexOr(outfit.secondaryColor, '#ffd88a'),
          emissive: new THREE.Color(hexOr(outfit.secondaryColor, '#ffd88a')),
          emissiveIntensity: 1.2,
        });
        for (let i = 0; i < 3; i += 1) {
          const orb = addMesh(this.rig, new THREE.SphereGeometry(0.08, 8, 6), orbMat, 0, bodyY + 0.2, 0, false);
          this.orbiters.push({ mesh: orb, radius: shape.rx + 0.48, y: bodyY + 0.2 + i * 0.14, speed: 1.4, phase: (i * Math.PI * 2) / 3 });
        }
        break;
      }
      default:
        break;
    }
  }

  private buildAbilityVisuals(bodyY: number): void {
    if (this.abilities.length === 0) return;
    const hasGlow = this.abilities.some((a) => a.visual === 'glow_aura');
    const hasHalo = this.abilities.some((a) => a.visual === 'crown_halo');
    const hasSparks = this.abilities.some((a) => a.visual === 'orbiting_sparks' || a.visual === 'star_trail');

    if (hasGlow) {
      const ringMat = new THREE.MeshBasicMaterial({
        color: '#f2d38a',
        transparent: true,
        opacity: 0.4,
        side: THREE.DoubleSide,
      });
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.68, 0.86, 24), ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.04;
      this.root.add(ring);
    }

    if (hasHalo) {
      const hMat = new THREE.MeshBasicMaterial({ color: '#fff2b8' });
      const halo = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.035, 6, 20), hMat);
      halo.rotation.x = Math.PI / 2;
      halo.position.y = 0.74;
      this.head.add(halo);
    }

    if (hasSparks) {
      const sMat = new THREE.MeshBasicMaterial({ color: '#a8f0e4' });
      for (let i = 0; i < 4; i += 1) {
        const spark = addMesh(this.rig, new THREE.OctahedronGeometry(0.075, 0), sMat, 0, bodyY + 0.3, 0, false);
        this.orbiters.push({
          mesh: spark,
          radius: 0.92,
          y: bodyY + 0.1 + i * 0.2,
          speed: 1.9,
          phase: (i * Math.PI) / 2,
        });
      }
    }
  }

  update(elapsed: number, _dt: number, worldNow = Date.now()): void {
    if (this.paused) return;
    this.actElapsed = this.actTiming ? Math.max(0, (worldNow - Date.parse(this.actTiming.startedAt)) / 1000) : this.actElapsed + _dt;
    const act = this.actType;
    const isSleeping = act === 'sleep';
    const isWalking = act === 'walk';
    const isBusy = act === 'paint' || act === 'build' || act === 'write' || act === 'tend';
    const isThinking = act === 'think';

    let bob = Math.sin(elapsed * 1.6) * 0.015;
    if (isWalking) bob = Math.abs(Math.sin(elapsed * 6.2)) * 0.075;
    if (isSleeping) bob = Math.sin(elapsed * 0.8) * 0.012 - 0.08;
    if (isBusy) bob = Math.abs(Math.sin(elapsed * 3.4)) * 0.025;
    if (act === 'dance' || act === 'play') bob = Math.abs(Math.sin(elapsed * 4.5)) * 0.22;
    if (act === 'forage' || act === 'tend') bob = -0.08 + Math.sin(elapsed * 2.1) * 0.05;
    if (this.fishingFloat && this.activityProp) {
      const beat = this.actElapsed % 10;
      const remaining = this.actTiming ? (Date.parse(this.actTiming.endsAt) - worldNow) / 1000 : Infinity;
      const cast = Math.min(1, beat / 1.5);
      const reel = remaining < 3 ? Math.max(0, remaining / 3) : beat > 7 ? Math.max(0, 1 - (beat - 7) / 2.5) : 1;
      this.fishingFloat.visible = !this.fishingState.frozen;
      this.fishingFloat.position.z = 0.75 + 1.35 * cast * reel;
      this.fishingFloat.position.y = 0.1 + (beat < 1.5 ? Math.sin(cast * Math.PI) * 0.65 : reel < 1 ? (1 - reel) * 0.5 : Math.sin(this.actElapsed * 2.4) * 0.035 - (this.fishingState.caught && remaining > 5 && remaining < 6 ? 0.08 : 0));
      if (this.fishingLine) {
        this.fishingLine.visible = !this.fishingState.frozen;
        const positions = this.fishingLine.geometry.getAttribute('position');
        positions.setXYZ(1, this.fishingFloat.position.x, this.fishingFloat.position.y, this.fishingFloat.position.z);
        positions.needsUpdate = true;
        this.fishingLine.geometry.computeBoundingSphere();
      }
      this.activityProp.rotation.x = reel < 1 ? -(1 - reel) * 0.25 : 0;
      if (this.releasedFish) {
        this.releasedFish.visible = this.fishingState.caught && !this.fishingState.frozen && remaining > 0 && remaining < 1;
        const release = Math.max(0, Math.min(1, 1 - remaining));
        this.releasedFish.position.set(0.45, 0.2 + Math.sin(release * Math.PI) * 0.7, 0.8 + release * 1.8);
        this.releasedFish.rotation.x = release * Math.PI;
      }
    }
    this.rig.position.y = bob + (isSleeping ? 0 : this.levitateOffset);
    if (this.waveTimer > 0) {
      this.waveTimer = Math.max(0, this.waveTimer - _dt);
      const p = this.waveTimer / 2.2;
      this.rig.position.y += Math.abs(Math.sin(p * Math.PI * 3)) * 0.28;
    }

    // Lively pottering during idle/think so the PopPop never looks frozen like a statue
    if (act === 'idle' || isThinking) {
      const potterX = Math.sin(elapsed * 0.55) * 0.42;
      const potterZ = Math.sin(elapsed * 1.1) * 0.24;
      const littleHop = Math.max(0, Math.sin(elapsed * 0.9) - 0.88) * 1.1;
      this.rig.position.x = potterX;
      this.rig.position.z = potterZ;
      this.rig.position.y += littleHop;
      this.rig.rotation.y = Math.cos(elapsed * 0.55) * 0.55;
    } else if (isBusy) {
      // Energetic crafting sway
      this.rig.position.x = Math.sin(elapsed * 2.2) * 0.14;
      this.rig.position.z = 0;
      this.rig.rotation.y = Math.sin(elapsed * 3.1) * 0.28;
    } else {
      this.rig.position.x *= 0.88;
      this.rig.position.z *= 0.88;
      this.rig.rotation.y *= 0.88;
    }

    // Golden crafting/inspiration sparks while actively building, painting, tending, or foraging
    const showSparks = isBusy || act === 'forage';
    for (let i = 0; i < this.craftSparks.length; i += 1) {
      const sp = this.craftSparks[i];
      sp.visible = showSparks;
      if (!showSparks) continue;
      const phase = elapsed * 2.6 + (i * Math.PI) / 2;
      const rise = (elapsed * 0.9 + i * 0.25) % 1;
      sp.position.set(Math.cos(phase) * 0.55, 0.35 + rise * 0.85, Math.sin(phase) * 0.55);
      sp.scale.setScalar(1 - rise * 0.55);
      sp.rotation.y = phase * 2;
    }

    for (const orb of this.orbiters) {
      const a = elapsed * orb.speed + orb.phase;
      orb.mesh.position.set(
        Math.cos(a) * orb.radius,
        orb.y + Math.sin(elapsed * 2.1 + orb.phase) * 0.08,
        Math.sin(a) * orb.radius,
      );
      orb.mesh.rotation.y += 0.04;
    }

    this.rig.rotation.z = isWalking ? Math.sin(elapsed * 6.2) * 0.035 : 0;
    if (this.waveTimer > 0) {
      this.rig.rotation.z = Math.sin(elapsed * 11) * 0.16;
    }
    this.rig.rotation.x = isWalking ? 0.04 : 0;
    this.rig.rotation.y = act === 'dance' ? (this.actElapsed % 10 > 4 && this.actElapsed % 10 < 7 ? ((this.actElapsed % 10 - 4) / 3) * Math.PI * 2 : 0) : 0;
    if (act === 'dance' || act === 'play') this.rig.rotation.z = Math.sin(elapsed * 4.5) * 0.16;
    if (act === 'forage' || act === 'tend') this.rig.rotation.x = 0.2 + Math.sin(elapsed * 2.1) * 0.12;
    if (act === 'dance' && this.actElapsed % 10 > 8) this.rig.rotation.x = 0.3;

    // Subtle breathing squash/stretch + grounded contact shadow scaling
    const breathFreq = isSleeping ? 1.15 : 2.2;
    const breathAmp = isSleeping ? 0.035 : 0.02;
    this.rig.scale.y = 1 + Math.sin(elapsed * breathFreq) * breathAmp;
    const lift = Math.max(0, this.rig.position.y);
    this.blobShadow.scale.setScalar(Math.max(0.55, 1 - lift * 0.28));
    (this.blobShadow.material as THREE.MeshBasicMaterial).opacity = Math.max(0.22, 0.85 - lift * 0.38);

    // Leg scuttle during walk
    for (const lp of this.legPivots) {
      lp.pivot.rotation.x = isWalking ? Math.sin(elapsed * 9.2 + lp.phase) * 0.42 : lp.pivot.rotation.x * 0.85;
    }

    // Expressive wing flutter (gentle idle, lively walk/play/wave, quiet rest in sleep)
    const flapSpeed = this.waveTimer > 0 ? 12 : act === 'play' || act === 'dance' ? 9.5 : isWalking ? 7.5 : isSleeping ? 0.9 : 2.1;
    const flapAmp = this.waveTimer > 0 ? 0.36 : act === 'play' || act === 'dance' ? 0.32 : isWalking ? 0.22 : isSleeping ? 0.04 : 0.09;
    for (const wp of this.wingPivots) {
      wp.pivot.rotation.y = wp.baseRotY + wp.side * Math.sin(elapsed * flapSpeed) * flapAmp;
    }

    // Tail wag: enthusiastic when greeting/playing, gentle when walking, still when asleep.
    if (this.tailPivot) {
      const wagSpeed = this.waveTimer > 0 || act === 'play' || act === 'dance' ? 11 : isWalking ? 6.2 : 2.4;
      const wagAmp = isSleeping ? 0 : this.waveTimer > 0 || act === 'play' || act === 'dance' ? 0.38 : isWalking ? 0.14 : 0.07;
      this.tailPivot.rotation.y = Math.sin(elapsed * wagSpeed) * wagAmp;
    }

    const headTilt = isSleeping ? 0.22 : isThinking ? Math.sin(elapsed * 0.7) * 0.07 : Math.sin(elapsed * 0.8) * 0.025;
    this.head.rotation.x = headTilt;
    if (act === 'fish') this.head.rotation.x = 0.1;
    if (act === 'eat') this.head.rotation.x = 0.1 + Math.sin(elapsed * 5) * 0.1;
    if (act === 'write' || act === 'paint') this.head.rotation.x = 0.15 + Math.sin(elapsed * 2.8) * 0.05;
    this.head.rotation.z = isWalking ? Math.sin(elapsed * 6.2 + 0.6) * 0.045 : Math.sin(elapsed * 0.7) * 0.025;

    // Clamped head look-at toward nearby visitor / guest when awake
    let targetHeadYaw = 0;
    if (!isSleeping && this.lookTarget) {
      const dx = this.lookTarget.x - this.root.position.x;
      const dz = this.lookTarget.z - this.root.position.z;
      if (Math.hypot(dx, dz) < 12) {
        const worldYaw = Math.atan2(dx, dz);
        let rel = ((worldYaw - this.root.rotation.y + Math.PI) % (Math.PI * 2)) - Math.PI;
        if (rel < -Math.PI) rel += Math.PI * 2;
        targetHeadYaw = Math.max(-0.55, Math.min(0.55, rel));
      }
    }
    this.headYaw += (targetHeadYaw - this.headYaw) * Math.min(1, _dt * 4.5);
    this.head.rotation.y = this.headYaw;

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
    const showGlints = eyeScale > 0.25;
    for (const glint of this.eyeGlints) {
      glint.visible = showGlints;
    }
  }

  dispose(): void {
    // WorldScene disposes the whole root object graph.
  }
}
