import * as THREE from 'three';
import { NAV_EDGES, NAV_NODES, distance } from '../../shared/nav';
import { PLACES, type BiomeId, type NudgeKind, type PlaceId } from '../../shared/catalog';
import type { WorldState } from '../../shared/types';
import { canvasTexture, disposeObject3D, flatStandard, luminanceNoiseTexture, mulberry32, pick } from './utils';
import { easelSketchTexture, noticeBoardTexture } from './signs';
import { LivingPond } from './living-pond';
import { createPulseFx, disposePulseFx, updatePulseFx, type PulseFx } from './pulse-fx';
import type { SkyState } from '../../shared/world-clock';

interface BiomeTheme {
  turfTop: string;
  patchA: string;
  patchB: string;
  earth: string;
  earthDark: string;
  rockTip: string;
  rock: string;
  tuft: string;
  trailStone: string;
  water: string;
  waterDeep: string;
  lilyPad: string;
  lotusPetal: string;
  bark: string;
  leafA: string;
  leafB: string;
  leafC: string;
  hollowMound: string;
  flowerColors: string[];
  accentStyle: 'flowers' | 'autumn_leaves' | 'glow_mushrooms' | 'sakura' | 'coastal' | 'alpine';
}

const BIOME_THEMES: Record<BiomeId, BiomeTheme> = {
  meadow: {
    turfTop: '#7eb25c',
    patchA: '#90c26a',
    patchB: '#6ea14e',
    earth: '#7c5d45',
    earthDark: '#634a37',
    rockTip: '#513d2f',
    rock: '#868074',
    tuft: '#6da24d',
    trailStone: '#d2c2a3',
    water: '#4998a8',
    waterDeep: '#2e7285',
    lilyPad: '#528b4c',
    lotusPetal: '#f9ccd8',
    bark: '#7e5a3e',
    leafA: '#4f8544',
    leafB: '#6aa254',
    leafC: '#88bc66',
    hollowMound: '#79ab58',
    flowerColors: ['#fff0c8', '#f5b8c8', '#f8cc58', '#e6d3f7'],
    accentStyle: 'flowers',
  },
  autumn_grove: {
    turfTop: '#9c8c4f',
    patchA: '#ad9653',
    patchB: '#857442',
    earth: '#684834',
    earthDark: '#4f3626',
    rockTip: '#3e2c21',
    rock: '#7e7162',
    tuft: '#9d7c42',
    trailStone: '#bfa37e',
    water: '#4f7c82',
    waterDeep: '#365860',
    lilyPad: '#787e42',
    lotusPetal: '#f3c17a',
    bark: '#5f4331',
    leafA: '#b85335',
    leafB: '#d1783c',
    leafC: '#e3a84f',
    hollowMound: '#927f48',
    flowerColors: ['#e08941', '#c75234', '#efc05e', '#d99e6c'],
    accentStyle: 'autumn_leaves',
  },
  moonlit_fen: {
    turfTop: '#4c6c5a',
    patchA: '#557865',
    patchB: '#3e594b',
    earth: '#4b453d',
    earthDark: '#39342f',
    rockTip: '#2a2826',
    rock: '#636869',
    tuft: '#456a5a',
    trailStone: '#869492',
    water: '#356e75',
    waterDeep: '#214852',
    lilyPad: '#3a6856',
    lotusPetal: '#9be7dc',
    bark: '#4f433c',
    leafA: '#395a4e',
    leafB: '#486e5e',
    leafC: '#5e8875',
    hollowMound: '#496a57',
    flowerColors: ['#7cd9c6', '#8ec5e8', '#b7f0df'],
    accentStyle: 'glow_mushrooms',
  },
  cherry_blossom: {
    turfTop: '#86ab6c',
    patchA: '#94b879',
    patchB: '#73985b',
    earth: '#6f5543',
    earthDark: '#574234',
    rockTip: '#47362b',
    rock: '#858077',
    tuft: '#739a58',
    trailStone: '#dcd1be',
    water: '#51939e',
    waterDeep: '#39727f',
    lilyPad: '#5c8a56',
    lotusPetal: '#ffd6e2',
    bark: '#5e453b',
    leafA: '#ef9db5',
    leafB: '#f7becf',
    leafC: '#ffe0ea',
    hollowMound: '#81a566',
    flowerColors: ['#ffd5e2', '#f7b2c7', '#fff2f6', '#f4d9a6'],
    accentStyle: 'sakura',
  },
  coastal_cove: {
    turfTop: '#a3b37a',
    patchA: '#cfc29a',
    patchB: '#8ca16b',
    earth: '#8b7659',
    earthDark: '#6b5a44',
    rockTip: '#53473a',
    rock: '#948f83',
    tuft: '#7f9a65',
    trailStone: '#e2d7ba',
    water: '#4ea9b5',
    waterDeep: '#2e7e8f',
    lilyPad: '#68936e',
    lotusPetal: '#f8e6cb',
    bark: '#846b53',
    leafA: '#6c915d',
    leafB: '#83a471',
    leafC: '#9db786',
    hollowMound: '#9cad74',
    flowerColors: ['#f8e8c8', '#a3d5dc', '#f1b99a'],
    accentStyle: 'coastal',
  },
  alpine_glade: {
    turfTop: '#64816b',
    patchA: '#708e77',
    patchB: '#546e5a',
    earth: '#5d554d',
    earthDark: '#47423d',
    rockTip: '#363432',
    rock: '#7b848a',
    tuft: '#53735c',
    trailStone: '#b7c2c7',
    water: '#4c8ca0',
    waterDeep: '#326378',
    lilyPad: '#496e5a',
    lotusPetal: '#d8e7f2',
    bark: '#5a4334',
    leafA: '#325648',
    leafB: '#3f6a58',
    leafC: '#dbe6ea',
    hollowMound: '#5d7c66',
    flowerColors: ['#b6a4e2', '#dbe9f2', '#e9c8df'],
    accentStyle: 'alpine',
  },
};

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h) % 10000;
}

interface Ripple {
  mesh: THREE.Mesh;
  phase: number;
  speed: number;
  baseX: number;
  baseZ: number;
}

interface Floater {
  object: THREE.Object3D;
  baseY: number;
  phase: number;
  amp: number;
}

interface NightLight {
  light: THREE.PointLight;
  base: number;
}

interface NightMaterial {
  material: THREE.MeshStandardMaterial;
  base: number;
}

const FEATURE_TO_CENTER = (x: number, z: number): number => Math.atan2(-x, -z);

function box(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  options: { cast?: boolean; receive?: boolean; rx?: number; ry?: number; rz?: number } = {},
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  if (options.rx) mesh.rotation.x = options.rx;
  if (options.ry) mesh.rotation.y = options.ry;
  if (options.rz) mesh.rotation.z = options.rz;
  mesh.castShadow = options.cast ?? true;
  mesh.receiveShadow = options.receive ?? true;
  parent.add(mesh);
  return mesh;
}

function cylinder(
  parent: THREE.Object3D,
  radiusTop: number,
  radiusBottom: number,
  height: number,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  segments = 8,
  options: { cast?: boolean; receive?: boolean; rx?: number; rz?: number } = {},
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radiusTop, radiusBottom, height, segments), material);
  mesh.position.set(x, y, z);
  if (options.rx) mesh.rotation.x = options.rx;
  if (options.rz) mesh.rotation.z = options.rz;
  mesh.castShadow = options.cast ?? true;
  mesh.receiveShadow = options.receive ?? true;
  parent.add(mesh);
  return mesh;
}

function ico(
  parent: THREE.Object3D,
  radius: number,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  detail = 0,
  options: { cast?: boolean; sx?: number; sy?: number; sz?: number } = {},
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(radius, detail), material);
  mesh.position.set(x, y, z);
  if (options.sx || options.sy || options.sz) mesh.scale.set(options.sx ?? 1, options.sy ?? 1, options.sz ?? 1);
  mesh.castShadow = options.cast ?? true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

export class Environment {
  readonly root = new THREE.Group();
  readonly benchGroup = new THREE.Group();
  readonly hatchPodGroup = new THREE.Group();
  /** The Hollow's mound and door; clicking it steps inside. */
  readonly hollowGroup = new THREE.Group();
  readonly pondGroup = new THREE.Group();
  private readonly livingPond: LivingPond;
  private readonly seasonalMaterials: { material: THREE.MeshStandardMaterial; color: THREE.Color; roughness: number }[] = [];
  private tuftTimeUniform: { value: number } | null = null;
  private pondMaterial: THREE.MeshStandardMaterial | null = null;
  private readonly stormGlass = new THREE.Group();
  private readonly theme: BiomeTheme;
  private readonly landRadius: number;
  private readonly turfOverride: string | null;
  private readonly earthOverride: string | null;
  private readonly seedOffset: number;
  private readonly nightMaterials: NightMaterial[] = [];
  private readonly nightLights: NightLight[] = [];
  private readonly ripples: Ripple[] = [];
  private readonly floaters: Floater[] = [];
  // Click/event pulses are unlit ring + halo (see pulse-fx.ts): never add lights here at runtime.
  private readonly nudgePulses: PulseFx[] = [];
  // Low-power devices get the ring only (no additive halo overdraw).
  private readonly lowPower: boolean;
  private easelMaterial: THREE.MeshStandardMaterial | null = null;
  private easelTexture: THREE.Texture | null = null;
  private easelSketch: THREE.Texture | null = null;
  private waystoneRingMat: THREE.MeshStandardMaterial | null = null;
  private waystoneLight: THREE.PointLight | null = null;
  private waystoneActive = false;
  private hatchPodShell: THREE.Mesh | null = null;
  private hatchPodWobble = 0;
  private readonly textureLoader = new THREE.TextureLoader();

  constructor(
    private readonly scene: THREE.Scene,
    options: { biome?: BiomeId; seedKey?: string; worldState?: WorldState; lowPower?: boolean } = {},
  ) {
    this.lowPower = options.lowPower ?? false;
    this.theme = BIOME_THEMES[options.biome ?? 'meadow'] ?? BIOME_THEMES.meadow;
    this.landRadius = Math.max(14, Math.min(38, options.worldState?.landRadius ?? 14));
    this.turfOverride = options.worldState?.turfColor ?? null;
    this.earthOverride = options.worldState?.earthColor ?? null;
    this.seedOffset = hashSeed(options.seedKey ?? 'home');
    scene.add(this.root);
    this.buildIsland();
    this.buildPond();
    this.buildOldTree();
    this.buildHollow();
    this.buildWorkshop();
    this.buildGarden();
    this.buildNoticePost();
    this.buildOfferingStone();
    this.buildBench();
    this.buildWaystone();
    this.buildHatchPod();
    this.livingPond = new LivingPond(this.seedOffset);
    this.root.add(this.livingPond.root);
    const tree = PLACES.old_tree.nav;
    this.stormGlass.position.set(tree.x + 0.5, 0.2, tree.z);
    const glassMat = new THREE.MeshStandardMaterial({ color: '#b6e1d9', emissive: '#78b9be', emissiveIntensity: 0.4, roughness: 0.2, metalness: 0.3 });
    for (let i = 0; i < 3; i++) {
      const shard = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.45, 5), glassMat);
      shard.position.set(i * 0.13, i * 0.04, i * 0.08);
      shard.rotation.z = (i - 1) * 0.4;
      this.stormGlass.add(shard);
    }
    this.stormGlass.visible = false;
    this.root.add(this.stormGlass);
    const colors = [this.theme.turfTop, this.theme.patchA, this.theme.patchB, this.theme.tuft, this.theme.leafA, this.theme.leafB, this.theme.leafC, this.theme.hollowMound].map(c => new THREE.Color(c).getHex());
    const seen = new Set<THREE.Material>();
    this.root.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        if (material instanceof THREE.MeshStandardMaterial && !seen.has(material) && colors.includes(material.color.getHex())) {
          seen.add(material);
          this.seasonalMaterials.push({ material, color: material.color.clone(), roughness: material.roughness });
        }
      }
    });
  }

  // -------------------------------------------------------------------------
  // ISLAND

  private buildIsland(): void {
    const R = this.landRadius;
    const grass = flatStandard(this.turfOverride ?? this.theme.turfTop, {
      map: luminanceNoiseTexture(41 + this.seedOffset, 7),
    });
    const earth = flatStandard(this.earthOverride ?? this.theme.earth, {
      map: luminanceNoiseTexture(97 + this.seedOffset, 4),
    });
    const earthDark = flatStandard(this.theme.earthDark);
    const rock = flatStandard(this.theme.rock);

    const island = new THREE.Mesh(
      new THREE.CylinderGeometry(R, R * 0.78, 2.4, 28, 2),
      [earth, grass, earthDark],
    );
    const positions = island.geometry.getAttribute('position');
    for (let i = 0; i < positions.count; i++) {
      const x = positions.getX(i), z = positions.getZ(i);
      const radius = Math.hypot(x, z);
      if (radius < R * 0.7) continue;
      const a = Math.atan2(z, x);
      const contour = 1 + Math.sin(a * 5 + this.seedOffset % 7) * 0.035 + Math.sin(a * 9) * 0.02;
      positions.setXYZ(i, x * contour, positions.getY(i), z * contour);
    }
    island.geometry.computeVertexNormals();
    island.position.y = -1.2;
    island.receiveShadow = true;
    island.castShadow = true;
    this.root.add(island);
    const rimRand = mulberry32(this.seedOffset + 808);
    for (let i = 0; i < 18; i++) {
      const a = i / 18 * Math.PI * 2;
      const rr = R - 1.15;
      const mound = new THREE.Mesh(new THREE.SphereGeometry(0.9 + rimRand() * 0.75, 16, 10), grass);
      mound.scale.set(1.65, 0.36 + rimRand() * 0.28, 1.05);
      mound.position.set(Math.cos(a) * rr, -0.14, Math.sin(a) * rr);
      mound.rotation.y = -a;
      mound.receiveShadow = true;
      this.root.add(mound);
      if (i % 3 === 0 && Math.sin(a) < 0) {
        const shrub = new THREE.Group();
        shrub.position.set(Math.cos(a) * (R - 2.3), 0, Math.sin(a) * (R - 2.3));
        cylinder(shrub, 0.13, 0.24, 2, flatStandard(this.theme.bark), 0, 1, 0, 9);
        const leaves = flatStandard(this.theme.leafB);
        for (let b = 0; b < 4; b++) {
          const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.85, 16, 10), leaves);
          canopy.position.set(Math.sin(b * 2) * 0.5, 1.9 + b * 0.28, Math.cos(b * 2) * 0.4);
          canopy.scale.set(1.2, 0.8, 1);
          canopy.castShadow = true;
          shrub.add(canopy);
        }
        this.root.add(shrub);
      }
    }

    // Distant floating sky-islets framing the horizon so the clearing feels nestled in an archipelago.
    const horizonRand = mulberry32(this.seedOffset + 1903);
    const distantTurf = flatStandard(this.theme.patchB, { roughness: 0.95 });
    const distantEarth = flatStandard(this.theme.earthDark, { roughness: 0.98 });
    const distantTreeMat = flatStandard(this.theme.leafA, { roughness: 0.95 });
    for (let i = 0; i < 8; i += 1) {
      const ang = (i / 8) * Math.PI * 2 + 0.28 + (horizonRand() - 0.5) * 0.25;
      const dist = R + 22 + horizonRand() * 20;
      const rad = 3.2 + horizonRand() * 3.8;
      const elevation = -4.5 + horizonRand() * 4.5;
      const islet = new THREE.Group();
      islet.position.set(Math.cos(ang) * dist, elevation, Math.sin(ang) * dist);
      const top = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad * 0.7, 1.3, 12), [distantEarth, distantTurf, distantEarth]);
      islet.add(top);
      const underside = new THREE.Mesh(new THREE.ConeGeometry(rad * 0.72, rad * 1.15, 9), distantEarth);
      underside.rotation.x = Math.PI;
      underside.position.y = -0.65 - rad * 0.57;
      islet.add(underside);
      const hill = new THREE.Mesh(new THREE.SphereGeometry(rad * 0.58, 10, 7, 0, Math.PI * 2, 0, Math.PI / 2), distantTurf);
      hill.scale.set(1.1, 0.55, 1);
      hill.position.set(0, 0.62, 0);
      islet.add(hill);
      for (let t = 0; t < 2; t += 1) {
        const tx = (horizonRand() - 0.5) * rad * 0.8;
        const tz = (horizonRand() - 0.5) * rad * 0.8;
        const crown = new THREE.Mesh(new THREE.DodecahedronGeometry(0.75 + horizonRand() * 0.55, 0), distantTreeMat);
        crown.position.set(tx, 1.45 + horizonRand() * 0.5, tz);
        islet.add(crown);
      }
      this.root.add(islet);
      this.floaters.push({ object: islet, baseY: elevation, phase: horizonRand() * Math.PI * 2, amp: 0.28 });
    }

    const rock1 = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.77, R * 0.4, 5.2, 14, 2), earthDark);
    rock1.position.y = -4.8;
    rock1.castShadow = true;
    rock1.receiveShadow = true;
    this.root.add(rock1);

    const rockTip = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.4, 1.1, 4.2, 10, 2), flatStandard(this.theme.rockTip));
    rockTip.position.y = -9.4;
    rockTip.castShadow = true;
    this.root.add(rockTip);

    // Turf patches for tonal variation.
    const patchRand = mulberry32(11 + this.seedOffset);
    const patchCount = Math.round(9 * (R / 14));
    for (let i = 0; i < patchCount; i += 1) {
      const angle = patchRand() * Math.PI * 2;
      const radius = patchRand() * (R - 4);
      const patch = new THREE.Mesh(
        new THREE.CircleGeometry(1.6 + patchRand() * 1.8, 9),
        flatStandard(i % 2 ? this.theme.patchA : this.theme.patchB, { transparent: true, opacity: 0.45, depthWrite: false }),
      );
      patch.rotation.x = -Math.PI / 2;
      patch.position.set(Math.cos(angle) * radius, 0.012, Math.sin(angle) * radius);
      patch.receiveShadow = true;
      this.root.add(patch);
    }

    // Stepping trails along the navigation graph (spaced cleanly to avoid visual confetti).
    const steps: { x: number; z: number; rot: number; scale: number }[] = [];
    for (const [a, b] of NAV_EDGES) {
      const pa = NAV_NODES[a];
      const pb = NAV_NODES[b];
      const len = distance(pa, pb);
      const count = Math.min(4, Math.max(1, Math.floor(len / 2.2)));
      for (let i = 0; i < count; i += 1) {
        const t = (i + 0.5) / count;
        const sx = pa.x + (pb.x - pa.x) * t + (patchRand() - 0.5) * 0.16;
        const sz = pa.z + (pb.z - pa.z) * t + (patchRand() - 0.5) * 0.16;
        if (steps.some((existing) => Math.hypot(existing.x - sx, existing.z - sz) < 1.25)) continue;
        steps.push({
          x: sx,
          z: sz,
          rot: patchRand() * Math.PI,
          scale: 0.72 + patchRand() * 0.32,
        });
      }
    }
    const stepGeo = new THREE.CylinderGeometry(0.3, 0.34, 0.04, 8);
    const stepMat = flatStandard(this.theme.trailStone, { roughness: 0.92 });
    const stepInstances = new THREE.InstancedMesh(stepGeo, stepMat, steps.length);
    stepInstances.receiveShadow = true;
    const dummy = new THREE.Object3D();
    steps.forEach((step, index) => {
      dummy.position.set(step.x, 0.03, step.z);
      dummy.rotation.set(0, step.rot, 0);
      dummy.scale.set(step.scale, 1, step.scale * 0.8);
      dummy.updateMatrix();
      stepInstances.setMatrixAt(index, dummy.matrix);
    });
    stepInstances.instanceMatrix.needsUpdate = true;
    this.root.add(stepInstances);

    // Grass tufts.
    const tuftRand = mulberry32(51 + this.seedOffset);
    const tuftGeo = new THREE.ConeGeometry(0.1, 0.32, 4);
    tuftGeo.translate(0, 0.16, 0);
    const tuftMat = flatStandard(this.theme.tuft);
    // Wind sway: bend tips by instance world position so neighbouring tufts don't move in lockstep.
    const tuftTime = { value: 0 };
    this.tuftTimeUniform = tuftTime;
    tuftMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = tuftTime;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          #ifdef USE_INSTANCING
            vec3 iPos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
          #else
            vec3 iPos = vec3(0.0);
          #endif
          float swayAmt = smoothstep(0.04, 0.32, transformed.y);
          float swayPhase = iPos.x * 1.7 + iPos.z * 2.3;
          transformed.x += sin(uTime * 1.6 + swayPhase) * 0.045 * swayAmt;
          transformed.z += cos(uTime * 1.25 + swayPhase) * 0.03 * swayAmt;`,
        );
    };
    tuftMat.customProgramCacheKey = () => 'poppop-tuft-sway';
    const tuftCount = Math.min(540, Math.round(260 * (R / 14)));
    const tufts = new THREE.InstancedMesh(tuftGeo, tuftMat, tuftCount);
    let placed = 0;
    let guard = 0;
    const avoid: { x: number; z: number; r: number }[] = [
      { x: PLACES.pond.feature.x, z: PLACES.pond.feature.z, r: 4.2 },
      { x: PLACES.old_tree.feature.x, z: PLACES.old_tree.feature.z, r: 1.7 },
      { x: PLACES.workshop.feature.x, z: PLACES.workshop.feature.z, r: 3.0 },
      { x: PLACES.hollow.feature.x, z: PLACES.hollow.feature.z, r: 2.6 },
      { x: PLACES.garden.feature.x, z: PLACES.garden.feature.z, r: 2.6 },
      { x: PLACES.notice_post.feature.x, z: PLACES.notice_post.feature.z, r: 1.8 },
      { x: PLACES.offering_stone.feature.x, z: PLACES.offering_stone.feature.z, r: 2.2 },
      { x: PLACES.bench.feature.x, z: PLACES.bench.feature.z, r: 1.8 },
      { x: PLACES.waystone.feature.x, z: PLACES.waystone.feature.z, r: 2.0 },
    ];
    while (placed < tuftCount && guard < 7000) {
      guard += 1;
      const angle = tuftRand() * Math.PI * 2;
      const radius = Math.sqrt(tuftRand()) * (R - 1.4);
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      if (avoid.some((a) => Math.hypot(x - a.x, z - a.z) < a.r)) continue;
      dummy.position.set(x, 0, z);
      dummy.rotation.set(0, tuftRand() * Math.PI, 0);
      const s = 0.55 + tuftRand() * 0.65;
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      tufts.setMatrixAt(placed, dummy.matrix);
      placed += 1;
    }
    tufts.count = placed;
    tufts.instanceMatrix.needsUpdate = true;
    tufts.receiveShadow = true;
    this.root.add(tufts);

    // Biome-distinct ground details (flowers, fallen leaves, glow mushrooms, shells, crystals, petals).
    const flowerRand = mulberry32(123 + this.seedOffset);
    let accentCount = 0;
    let fGuard = 0;
    const baseAccent = this.theme.accentStyle === 'autumn_leaves' || this.theme.accentStyle === 'sakura' ? 36 : 26;
    const accentTarget = Math.min(72, Math.round(baseAccent * (R / 14)));
    const flowerSpots: { x: number; z: number; color: string; scale: number }[] = [];
    const flakeSpots: { x: number; z: number; color: string; scale: number; rot: number }[] = [];
    const coneSpots: {
      x: number; y: number; z: number; color: string;
      sx: number; sy: number; sz: number; rx: number; ry: number; rz: number;
    }[] = [];
    while (accentCount < accentTarget && fGuard < 2600) {
      fGuard += 1;
      const angle = flowerRand() * Math.PI * 2;
      const radius = 1.6 + Math.sqrt(flowerRand()) * (R - 3.2);
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      if (avoid.some((a) => Math.hypot(x - a.x, z - a.z) < a.r + 0.25)) continue;
      const color = pick(flowerRand, this.theme.flowerColors);

      if (this.theme.accentStyle === 'autumn_leaves' || this.theme.accentStyle === 'sakura') {
        flakeSpots.push({ x, z, color, scale: 0.14 + flowerRand() * 0.1, rot: flowerRand() * Math.PI * 2 });
      } else if (this.theme.accentStyle === 'glow_mushrooms') {
        const gMat = new THREE.MeshStandardMaterial({
          color,
          emissive: color,
          emissiveIntensity: 0.55,
          roughness: 0.4,
        });
        this.nightMaterials.push({ material: gMat, base: 1.5 });
        const stem = cylinder(this.root, 0.03, 0.04, 0.18, flatStandard('#d8dcd4'), x, 0.09, z, 5, { cast: false });
        stem.receiveShadow = false;
        const cap = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2), gMat);
        cap.position.set(x, 0.18, z);
        this.root.add(cap);
      } else if (this.theme.accentStyle === 'coastal') {
        coneSpots.push({
          x, y: 0.07, z, color, sx: 1.1, sy: 0.22, sz: 1,
          rx: Math.PI / 2.2, ry: flowerRand() * Math.PI * 2, rz: 0,
        });
      } else if (this.theme.accentStyle === 'alpine') {
        coneSpots.push({
          x, y: 0, z, color, sx: 1, sy: 0.34 + flowerRand() * 0.16, sz: 1,
          rx: 0, ry: 0, rz: (flowerRand() - 0.5) * 0.35,
        });
      } else {
        flowerSpots.push({ x, z, color, scale: 0.85 + flowerRand() * 0.3 });
      }
      accentCount += 1;
    }

    // Ground accents as instanced meshes (one draw call per kind instead of per item).
    const accentDummy = new THREE.Object3D();
    if (flowerSpots.length > 0) {
      const stemGeo = new THREE.CylinderGeometry(0.018, 0.025, 0.35, 4);
      stemGeo.translate(0, 0.17, 0);
      const stems = new THREE.InstancedMesh(stemGeo, flatStandard('#5f8548'), flowerSpots.length);
      const headGeo = new THREE.IcosahedronGeometry(0.1, 0);
      headGeo.translate(0, 0.38, 0);
      const heads = new THREE.InstancedMesh(headGeo, flatStandard('#ffffff'), flowerSpots.length);
      flowerSpots.forEach((spot, i) => {
        accentDummy.position.set(spot.x, 0, spot.z);
        accentDummy.rotation.set(0, 0, 0);
        accentDummy.scale.setScalar(spot.scale);
        accentDummy.updateMatrix();
        stems.setMatrixAt(i, accentDummy.matrix);
        heads.setMatrixAt(i, accentDummy.matrix);
        heads.setColorAt(i, new THREE.Color(spot.color));
      });
      stems.instanceMatrix.needsUpdate = true;
      heads.instanceMatrix.needsUpdate = true;
      if (heads.instanceColor) heads.instanceColor.needsUpdate = true;
      this.root.add(stems, heads);
    }
    if (flakeSpots.length > 0) {
      const flakes = new THREE.InstancedMesh(
        new THREE.CircleGeometry(1, 5),
        flatStandard('#ffffff', { side: THREE.DoubleSide }),
        flakeSpots.length,
      );
      flakeSpots.forEach((spot, i) => {
        accentDummy.position.set(spot.x, 0.028, spot.z);
        accentDummy.rotation.set(-Math.PI / 2, 0, spot.rot);
        accentDummy.scale.setScalar(spot.scale);
        accentDummy.updateMatrix();
        flakes.setMatrixAt(i, accentDummy.matrix);
        flakes.setColorAt(i, new THREE.Color(spot.color));
      });
      flakes.instanceMatrix.needsUpdate = true;
      if (flakes.instanceColor) flakes.instanceColor.needsUpdate = true;
      flakes.receiveShadow = true;
      this.root.add(flakes);
    }
    if (coneSpots.length > 0) {
      const coneGeo = new THREE.ConeGeometry(0.11, 1, 5);
      coneGeo.translate(0, 0.5, 0);
      const cones = new THREE.InstancedMesh(coneGeo, flatStandard('#ffffff'), coneSpots.length);
      coneSpots.forEach((spot, i) => {
        accentDummy.position.set(spot.x, spot.y, spot.z);
        accentDummy.rotation.set(spot.rx, spot.ry, spot.rz);
        accentDummy.scale.set(spot.sx, spot.sy, spot.sz);
        accentDummy.updateMatrix();
        cones.setMatrixAt(i, accentDummy.matrix);
        cones.setColorAt(i, new THREE.Color(spot.color));
      });
      cones.instanceMatrix.needsUpdate = true;
      if (cones.instanceColor) cones.instanceColor.needsUpdate = true;
      cones.receiveShadow = true;
      this.root.add(cones);
    }

    // Scattered rocks (coastal adds driftwood logs).
    const rockRand = mulberry32(77 + this.seedOffset);
    for (let i = 0; i < 12; i += 1) {
      const angle = rockRand() * Math.PI * 2;
      const radius = 3.2 + rockRand() * 9.0;
      const rx = Math.cos(angle) * radius;
      const rz = Math.sin(angle) * radius;
      if (avoid.some((a) => Math.hypot(rx - a.x, rz - a.z) < a.r + 0.3)) continue;
      if (this.theme.accentStyle === 'coastal' && i % 4 === 0) {
        cylinder(this.root, 0.09, 0.12, 1.35, flatStandard('#a99378'), rx, 0.1, rz, 6, {
          rx: Math.PI / 2,
          rz: rockRand() * Math.PI,
          cast: false,
        });
      } else {
        const size = 0.22 + rockRand() * 0.35;
        ico(this.root, size, rock, rx, size * 0.5, rz, 0, {
          cast: false,
          sx: 1 + rockRand() * 0.4,
          sy: 0.6 + rockRand() * 0.4,
          sz: 1 + rockRand() * 0.3,
        });
      }
    }

    // Small fallen sticks and twigs scattered across the grass for early curiosity.
    const stickRand = mulberry32(311 + this.seedOffset);
    const stickMat = flatStandard(this.theme.bark);
    for (let i = 0; i < 14; i += 1) {
      const ang = stickRand() * Math.PI * 2;
      const rad = 2.4 + stickRand() * (R - 4.0);
      const sx = Math.cos(ang) * rad;
      const sz = Math.sin(ang) * rad;
      if (avoid.some((a) => Math.hypot(sx - a.x, sz - a.z) < a.r + 0.2)) continue;
      cylinder(this.root, 0.032, 0.044, 0.55 + stickRand() * 0.55, stickMat, sx, 0.04, sz, 5, {
        rx: Math.PI / 2,
        rz: stickRand() * Math.PI,
        cast: false,
      });
    }

    // Tiny drifting rocks below/beside the island for a floating-island feel.
    const floaters = [
      { x: -17, y: -2.2, z: -8, s: 1.1 },
      { x: 16.5, y: -4.0, z: 5, s: 1.5 },
      { x: 10, y: -6.5, z: -14, s: 1.2 },
    ];
    for (const f of floaters) {
      const rockMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(f.s, 1), rock);
      rockMesh.position.set(f.x, f.y, f.z);
      rockMesh.scale.set(1.2, 0.8, 1);
      rockMesh.castShadow = true;
      this.root.add(rockMesh);
      this.floaters.push({ object: rockMesh, baseY: f.y, phase: rockRand() * 6, amp: 0.35 });
    }

    // A low mist disc under the island, catching the light.
    const mist = new THREE.Mesh(
      new THREE.CircleGeometry(22, 24),
      new THREE.MeshBasicMaterial({ color: 0xd7e4e6, transparent: true, opacity: 0.1, depthWrite: false }),
    );
    mist.rotation.x = -Math.PI / 2;
    mist.position.y = -7.5;
    this.root.add(mist);
  }

  // -------------------------------------------------------------------------
  // POND

  private buildPond(): void {
    const { x, z } = PLACES.pond.feature;
    const group = this.pondGroup;
    group.position.set(x, 0, z);
    this.root.add(group);

    const water = new THREE.Mesh(
      new THREE.CylinderGeometry(3.55, 3.35, 0.12, 36, 1),
      new THREE.MeshStandardMaterial({
        color: this.theme.water,
        roughness: 0.12,
        metalness: 0.25,
        transparent: true,
        opacity: 0.88,
        flatShading: true,
        envMapIntensity: 1.4,
      }),
    );
    water.position.y = 0.04;
    this.pondMaterial = water.material;
    water.userData = { kind: 'pond', id: 0 };
    water.receiveShadow = true;
    group.add(water);

    const innerWater = new THREE.Mesh(
      new THREE.CircleGeometry(2.5, 30),
      new THREE.MeshStandardMaterial({
        color: this.theme.waterDeep,
        roughness: 0.08,
        metalness: 0.35,
        transparent: true,
        opacity: 0.55,
        envMapIntensity: 1.6,
      }),
    );
    innerWater.rotation.x = -Math.PI / 2;
    innerWater.position.y = 0.105;
    group.add(innerWater);

    // Rim stones.
    const stoneMat = flatStandard(this.theme.rock);
    const rand = mulberry32(13 + this.seedOffset);
    for (let i = 0; i < 14; i += 1) {
      const angle = (i / 14) * Math.PI * 2 + rand() * 0.2;
      const s = 0.35 + rand() * 0.3;
      ico(
        group,
        s,
        stoneMat,
        Math.cos(angle) * (3.75 + rand() * 0.2),
        0.16 + rand() * 0.12,
        Math.sin(angle) * (3.75 + rand() * 0.2),
        0,
        { sx: 1.2, sy: 0.65, sz: 1, cast: false },
      );
    }

    // Lily pads and lotus.
    const padMat = flatStandard(this.theme.lilyPad);
    const pads = [
      { x: -1.5, z: 0.8, s: 0.5 },
      { x: 1.3, z: 1.3, s: 0.42 },
      { x: 2.1, z: -0.6, s: 0.48 },
      { x: -0.2, z: -1.7, s: 0.38 },
      { x: 0.7, z: 0.2, s: 0.34 },
      { x: -2.2, z: -0.8, s: 0.36 },
    ];
    const lotusMat = flatStandard(this.theme.lotusPetal);
    const lotusCenter = flatStandard('#f2c14e');
    pads.forEach((pad, index) => {
      const mesh = new THREE.Mesh(new THREE.CircleGeometry(pad.s, 12), padMat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.rotation.z = index * 0.8;
      mesh.position.set(pad.x, 0.108, pad.z);
      mesh.receiveShadow = true;
      group.add(mesh);
      if (index % 3 === 0) {
        const lotus = new THREE.Group();
        lotus.position.set(pad.x, 0.12, pad.z);
        for (let p = 0; p < 6; p += 1) {
          const petal = new THREE.Mesh(new THREE.SphereGeometry(0.1, 6, 4), lotusMat);
          const a = (p / 6) * Math.PI * 2;
          petal.position.set(Math.cos(a) * 0.1, 0.05, Math.sin(a) * 0.1);
          petal.scale.set(1, 0.45, 1.5);
          petal.rotation.y = -a;
          lotus.add(petal);
        }
        const center = new THREE.Mesh(new THREE.IcosahedronGeometry(0.07, 0), lotusCenter);
        center.position.y = 0.09;
        lotus.add(center);
        group.add(lotus);
      }
    });

    // Reeds.
    const reedMat = flatStandard('#64884a');
    const cattailMat = flatStandard('#7b5a3b');
    for (let i = 0; i < 9; i += 1) {
      const angle = (i / 9) * Math.PI * 2 + 0.3;
      const rr = 3.55;
      const h = 0.9 + rand() * 0.6;
      const reed = cylinder(group, 0.02, 0.03, h, reedMat, Math.cos(angle) * rr, h / 2 + 0.08, Math.sin(angle) * rr, 4, { cast: false });
      reed.receiveShadow = false;
      if (i % 2 === 0) {
        const cattail = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.24, 5), cattailMat);
        cattail.position.set(Math.cos(angle) * rr, h + 0.06, Math.sin(angle) * rr);
        group.add(cattail);
      }
    }

    // Ripples.
    for (let i = 0; i < 4; i += 1) {
      const mesh = new THREE.Mesh(
        new THREE.RingGeometry(0.7, 0.76, 30),
        new THREE.MeshBasicMaterial({
          color: 0xcfe9ea,
          transparent: true,
          opacity: 0.35,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = 0.1;
      const angle = (i / 4) * Math.PI * 2;
      const baseX = Math.cos(angle) * 1.2;
      const baseZ = Math.sin(angle) * 1.2;
      mesh.position.x = baseX;
      mesh.position.z = baseZ;
      group.add(mesh);
      this.ripples.push({ mesh, phase: i * 1.7, speed: 0.22 + i * 0.03, baseX, baseZ });
    }
  }

  // -------------------------------------------------------------------------
  // OLD TREE

  private buildOldTree(): void {
    const { x, z } = PLACES.old_tree.feature;
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    group.rotation.y = FEATURE_TO_CENTER(x, z);
    this.root.add(group);

    const bark = flatStandard(this.theme.bark);
    const leafA = flatStandard(this.theme.leafA);
    const leafB = flatStandard(this.theme.leafB);
    const leafC = flatStandard(this.theme.leafC);

    if (this.theme.accentStyle === 'alpine') {
      cylinder(group, 0.55, 0.95, 4.8, bark, 0, 2.4, 0, 7, { cast: true });
      const tiers: [number, number, number, THREE.Material][] = [
        [3.6, 3.1, 2.8, leafA],
        [5.3, 2.45, 2.5, leafB],
        [6.8, 1.85, 2.2, leafA],
        [8.1, 1.25, 1.8, leafC],
      ];
      for (const [ty, radius, height, mat] of tiers) {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(radius, height, 8), mat);
        cone.position.y = ty;
        cone.castShadow = true;
        cone.receiveShadow = true;
        group.add(cone);
      }
    } else {
      cylinder(group, 0.8, 1.25, 5.4, bark, 0, 2.7, 0, 7, { cast: true });
      cylinder(group, 0.55, 0.75, 2.2, bark, -0.3, 5.5, 0.1, 7, { rz: 0.35 });
      cylinder(group, 0.45, 0.65, 1.8, bark, 0.5, 5.3, -0.2, 7, { rz: -0.4 });

      const foliage: [number, number, number, number, THREE.Material][] = [
        [0, 7.2, 0, 2.7, leafA],
        [-2.1, 6.4, 0.4, 2.0, leafB],
        [2.0, 6.6, -0.3, 2.2, leafB],
        [-0.3, 8.7, 0.2, 1.9, leafC],
        [1.2, 7.8, 1.2, 1.7, leafC],
        [-1.1, 7.6, -1.1, 1.6, leafA],
      ];
      for (const [fx, fy, fz, radius, mat] of foliage) {
        ico(group, radius, mat, fx, fy, fz, 1, { sy: 0.85 });
      }
    }

    // A few roots at the base.
    for (let i = 0; i < 4; i += 1) {
      const angle = (i / 4) * Math.PI * 2 + 0.4;
      const root = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.32, 1.4, 5), bark);
      root.position.set(Math.cos(angle) * 1.1, 0.25, Math.sin(angle) * 1.1);
      root.rotation.z = Math.cos(angle) * 1.1;
      root.rotation.x = -Math.sin(angle) * 1.1;
      root.castShadow = true;
      group.add(root);
    }

    // Mushrooms.
    const capMat = flatStandard(this.theme.accentStyle === 'glow_mushrooms' ? '#63d8c6' : '#c9604e');
    const stemMat = flatStandard('#e8dcc4');
    for (const [mx, mz, ms] of [
      [1.4, 0.6, 0.75],
      [1.75, 0.95, 0.5],
      [-1.2, 1.25, 0.6],
    ] as [number, number, number][]) {
      cylinder(group, 0.07 * ms, 0.09 * ms, 0.28 * ms, stemMat, mx, 0.14 * ms, mz, 6, { cast: false });
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.22 * ms, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2), capMat);
      cap.position.set(mx, 0.3 * ms, mz);
      cap.scale.y = 0.6;
      cap.castShadow = false;
      group.add(cap);
    }
  }

  // -------------------------------------------------------------------------
  // HOLLOW (home)

  private buildHollow(): void {
    const { x, z } = PLACES.hollow.feature;
    const group = this.hollowGroup;
    group.position.set(x, 0, z);
    group.rotation.y = FEATURE_TO_CENTER(x, z);
    group.userData = { kind: 'home', id: 1 };
    this.root.add(group);

    const moundMat = flatStandard(this.theme.hollowMound);
    const mound = new THREE.Mesh(
      new THREE.SphereGeometry(2.15, 16, 9, 0, Math.PI * 2, 0, Math.PI / 2),
      moundMat,
    );
    mound.scale.set(1.25, 0.8, 1.05);
    mound.position.y = 0.0;
    mound.castShadow = true;
    mound.receiveShadow = true;
    group.add(mound);

    // Tiny grass tufts on top.
    const rand = mulberry32(31 + this.seedOffset);
    for (let i = 0; i < 8; i += 1) {
      const a = rand() * Math.PI * 2;
      const r = rand() * 1.7;
      const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.4, 4), flatStandard(this.theme.tuft));
      tuft.position.set(Math.cos(a) * r * 1.2, 1.45 + rand() * 0.15, Math.sin(a) * r);
      tuft.scale.y = 0.8 + rand() * 0.5;
      tuft.castShadow = false;
      group.add(tuft);
    }

    const wood = flatStandard('#7e5a3c');
    const dark = new THREE.MeshStandardMaterial({ color: '#2c241e', roughness: 1 });
    const doorZ = 2.08;
    const door = new THREE.Mesh(new THREE.CircleGeometry(0.62, 22), dark);
    door.position.set(0, 0.58, doorZ);
    group.add(door);
    const doorFrame = new THREE.Mesh(new THREE.TorusGeometry(0.63, 0.085, 6, 22), wood);
    doorFrame.position.set(0, 0.58, doorZ + 0.02);
    doorFrame.castShadow = true;
    group.add(doorFrame);
    // door knob
    ico(group, 0.045, flatStandard('#d4b06b'), 0.34, 0.55, doorZ + 0.06, 0, { cast: false });

    const glowMat = new THREE.MeshStandardMaterial({
      color: '#ffca7a',
      emissive: '#ffb357',
      emissiveIntensity: 0.4,
      roughness: 0.6,
    });
    const windowMesh = new THREE.Mesh(new THREE.CircleGeometry(0.17, 14), glowMat);
    windowMesh.position.set(0.92, 0.95, 1.86);
    windowMesh.rotation.y = -0.35;
    group.add(windowMesh);
    const windowFrame = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.035, 5, 14), wood);
    windowFrame.position.copy(windowMesh.position);
    windowFrame.position.z += 0.01;
    windowFrame.rotation.y = -0.35;
    group.add(windowFrame);
    this.nightMaterials.push({ material: glowMat, base: 2.6 });

    const warm = new THREE.PointLight('#ffb15c', 0.5, 5.5, 2);
    warm.position.set(1.0, 1.1, 2.25);
    group.add(warm);
    this.nightLights.push({ light: warm, base: 3.2 });
  }

  // -------------------------------------------------------------------------
  // WORKSHOP

  private buildWorkshop(): void {
    const { x, z } = PLACES.workshop.feature;
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    group.rotation.y = FEATURE_TO_CENTER(x, z);
    this.root.add(group);

    const wood = flatStandard('#a27850');
    const woodDark = flatStandard('#7c5a3c');
    const woodLight = flatStandard('#bd9469');
    const roofMat = flatStandard('#8a5b44');

    box(group, 4.3, 0.25, 3.3, woodLight, 0, 0.12, 0, { cast: false });
    box(group, 4.2, 2.35, 0.16, wood, 0, 1.3, -1.55);

    for (const px of [-1.98, 1.98]) {
      for (const pz of [-1.45, 1.45]) {
        box(group, 0.16, 2.55, 0.16, woodDark, px, 1.35, pz);
      }
    }

    // Side shelves/rails for depth.
    box(group, 0.12, 0.8, 2.8, wood, -2.0, 1.45, 0);
    box(group, 0.12, 0.8, 2.8, wood, 2.0, 1.45, 0);

    // Gabled roof.
    box(group, 2.4, 0.14, 3.9, roofMat, -1.05, 2.95, 0, { rz: -0.36 });
    box(group, 2.4, 0.14, 3.9, roofMat, 1.05, 2.95, 0, { rz: 0.36 });

    // Workbench.
    box(group, 2.5, 0.16, 0.95, woodLight, 0, 1.05, 0.05);
    for (const [lx, lz] of [
      [-1.08, -0.3],
      [1.08, -0.3],
      [-1.08, 0.45],
      [1.08, 0.45],
    ] as [number, number][]) {
      box(group, 0.11, 0.9, 0.11, woodDark, lx, 0.56, 0.05 + lz * 0.35);
    }

    // Paint pots on the bench.
    const potColors = ['#d87766', '#e6bf61', '#6f9db5', '#e9dfca'];
    potColors.forEach((color, index) => {
      const pot = new THREE.Mesh(
        new THREE.CylinderGeometry(0.12, 0.14, 0.18, 10),
        flatStandard(color),
      );
      pot.position.set(-0.85 + index * 0.32, 1.22, 0.12);
      pot.castShadow = true;
      group.add(pot);
    });
    // A jar of brushes.
    const jar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.12, 0.13, 0.3, 10),
      new THREE.MeshStandardMaterial({ color: '#c8d7d4', transparent: true, opacity: 0.55, roughness: 0.15 }),
    );
    jar.position.set(0.95, 1.28, 0.1);
    jar.castShadow = true;
    group.add(jar);
    for (let i = 0; i < 3; i += 1) {
      const brush = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.52, 5), flatStandard('#9c7b53'));
      brush.position.set(0.89 + i * 0.045, 1.5, 0.1 + (i - 1) * 0.025);
      brush.rotation.z = -0.12 + i * 0.1;
      group.add(brush);
    }

    // Easel with a canvas (this texture is filled with the latest painting when available).
    const easel = new THREE.Group();
    easel.position.set(1.15, 0, 0.78);
    group.add(easel);
    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 1.8, 5), wood);
      leg.position.set(side * 0.44, 0.9, 0);
      leg.rotation.z = side * 0.14;
      leg.castShadow = true;
      easel.add(leg);
    }
    const crossbar = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.09, 0.09), wood);
    crossbar.position.set(0, 1.0, 0);
  crossbar.castShadow = true;
    easel.add(crossbar);
    this.easelSketch = easelSketchTexture();
    this.easelMaterial = new THREE.MeshStandardMaterial({ map: this.easelSketch, roughness: 0.9 });
    const canvasMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 0.86), this.easelMaterial);
    canvasMesh.position.set(0, 1.45, 0.06);
    canvasMesh.rotation.x = -0.13;
    // The plane's front faces +z; the easel is angled so the front looks outward.
    canvasMesh.castShadow = false;
    easel.add(canvasMesh);
    const canvasBack = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.92, 0.05), woodDark);
    canvasBack.position.set(0, 1.45, 0.025);
    canvasBack.rotation.x = -0.13;
    canvasBack.castShadow = true;
    easel.add(canvasBack);

    // Hanging lantern and its warm light.
    const lanternGlow = new THREE.MeshStandardMaterial({
      color: '#ffd28a',
      emissive: '#ffb45b',
      emissiveIntensity: 0.5,
      roughness: 0.5,
    });
    const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.19, 8, 6), lanternGlow);
    lantern.position.set(-1.55, 2.1, 1.15);
    lantern.scale.y = 1.25;
    group.add(lantern);
    const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.5, 4), woodDark);
    chain.position.set(-1.55, 2.45, 1.15);
    group.add(chain);
    this.nightMaterials.push({ material: lanternGlow, base: 2.0 });
    const lanternLight = new THREE.PointLight('#ffba6b', 0.4, 6.5, 2);
    lanternLight.position.set(-1.55, 2.0, 1.15);
    group.add(lanternLight);
    this.nightLights.push({ light: lanternLight, base: 3.5 });

    // A little shelf of jars on the back wall.
    box(group, 1.5, 0.09, 0.28, woodDark, -0.8, 1.85, -1.38);
    for (let i = 0; i < 4; i += 1) {
      const jarColor = ['#d9c7a3', '#a4c0a7', '#caa4a4', '#c6b6d8'][i];
      const shelfJar = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, 0.22, 8), flatStandard(jarColor));
      shelfJar.position.set(-1.3 + i * 0.34, 2.01, -1.36);
      group.add(shelfJar);
    }
  }

  // -------------------------------------------------------------------------
  // GARDEN

  private buildGarden(): void {
    const { x, z } = PLACES.garden.feature;
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    group.rotation.y = FEATURE_TO_CENTER(x, z);
    this.root.add(group);

    const soil = flatStandard('#5f4737');
    const wood = flatStandard('#8a6544');
    const woodDark = flatStandard('#6d5038');

    box(group, 3.9, 0.22, 2.2, soil, 0, 0.18, 0, { cast: false });
    box(group, 3.9, 0.16, 0.18, wood, 0, 0.44, 1.1);
    box(group, 3.9, 0.16, 0.18, wood, 0, 0.44, -1.1);
    box(group, 0.18, 0.16, 2.2, wood, 1.95, 0.44, 0);
    box(group, 0.18, 0.16, 2.2, wood, -1.95, 0.44, 0);

    const sproutMat = flatStandard('#6e9752');
    const stemMat = flatStandard('#5d8448');
    const flowerColors = ['#f2c14e', '#f0b7c3', '#f4ead2', '#d8c2ef'];
    const rand = mulberry32(63);
    const rows = 4;
    const cols = 3;
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const px = -1.45 + r * 0.95;
        const pz = -0.65 + c * 0.65;
        const h = 0.3 + rand() * 0.25;
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.02, h, 4), stemMat);
        stem.position.set(px, 0.3 + h / 2, pz);
        stem.castShadow = false;
        group.add(stem);
        if ((r + c) % 2 === 0) {
          const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.3, 5), sproutMat);
          leaf.position.set(px, 0.34 + h, pz);
          leaf.rotation.z = (rand() - 0.5) * 0.3;
          leaf.castShadow = false;
          group.add(leaf);
        } else {
          const head = new THREE.Mesh(
            new THREE.IcosahedronGeometry(0.11, 0),
            flatStandard(pick(rand, flowerColors)),
          );
          head.position.set(px, 0.34 + h, pz);
          head.castShadow = false;
          group.add(head);
        }
      }
    }

    // Watering can.
    const canMat = flatStandard('#7e9ca4');
    const can = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.34, 10), canMat);
    can.position.set(-2.35, 0.22, 0.7);
    can.castShadow = true;
    group.add(can);
    const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 0.55, 6), canMat);
    spout.position.set(-2.05, 0.34, 0.7);
    spout.rotation.z = -0.9;
    group.add(spout);
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.025, 5, 12, Math.PI), canMat);
    handle.position.set(-2.4, 0.42, 0.7);
    handle.rotation.x = Math.PI / 2;
    group.add(handle);

    // A tiny garden rock border.
    for (let i = 0; i < 5; i += 1) {
      ico(group, 0.16 + rand() * 0.1, flatStandard('#8b877c'), -2.0 + i * 0.95, 0.11, 1.35, 0, { cast: false });
    }
  }

  // -------------------------------------------------------------------------
  // NOTICE POST

  private buildNoticePost(): void {
    const { x, z } = PLACES.notice_post.feature;
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    group.rotation.y = FEATURE_TO_CENTER(x, z);
    this.root.add(group);

    const postMat = flatStandard('#7d5c3d');
    const woodDark = flatStandard('#63472f');
    const boardMat = flatStandard('#b39062');

    box(group, 0.17, 2.5, 0.17, postMat, 0, 1.25, -0.05);
    box(group, 2.9, 1.75, 0.12, postMat, 0, 1.72, 0.0);
    box(group, 2.62, 1.46, 0.07, boardMat, 0, 1.72, 0.075, { cast: false });
    // A painted face so the board reads as a notice board even before anyone pins a note.
    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(2.56, 1.4),
      new THREE.MeshStandardMaterial({ map: noticeBoardTexture(), roughness: 0.95 }),
    );
    face.position.set(0, 1.72, 0.112);
    group.add(face);

    // Small pitched cap.
    box(group, 1.7, 0.1, 0.55, woodDark, -0.82, 2.68, 0.02, { rz: -0.33 });
    box(group, 1.7, 0.1, 0.55, woodDark, 0.82, 2.68, 0.02, { rz: 0.33 });
    box(group, 0.16, 0.28, 0.16, woodDark, 0, 2.52, 0);

    // Small tucked notes/pins are added dynamically by WorldScene.
  }

  // -------------------------------------------------------------------------
  // OFFERING STONE

  private buildOfferingStone(): void {
    const { x, z } = PLACES.offering_stone.feature;
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    this.root.add(group);

    const stone = flatStandard('#8d8c85');
    const stoneDark = flatStandard('#6f6e68');
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 2.0, 0.7, 10, 1), stone);
    base.position.y = 0.35;
    base.castShadow = true;
    base.receiveShadow = true;
    group.add(base);
    const topStone = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.45, 0.3, 10, 1), stoneDark);
    topStone.position.y = 0.85;
    topStone.castShadow = true;
    topStone.receiveShadow = true;
    group.add(topStone);

    // A mossy patch and a few pebbles around the base.
    const moss = new THREE.Mesh(new THREE.CircleGeometry(0.55, 9), flatStandard('#6f9150'));
    moss.rotation.x = -Math.PI / 2;
    moss.position.set(-1.35, 0.71, 0.8);
    group.add(moss);
    const rand = mulberry32(87);
    for (let i = 0; i < 7; i += 1) {
      const a = (i / 7) * Math.PI * 2 + rand() * 0.3;
      ico(group, 0.18 + rand() * 0.12, flatStandard('#7f7c74'), Math.cos(a) * 2.1, 0.12, Math.sin(a) * 2.1, 0, { cast: false });
    }

    // An engraved ring on the top surface, hinting that this is a place for gifts.
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.92, 1.0, 26),
      new THREE.MeshBasicMaterial({ color: 0xd7c9a3, transparent: true, opacity: 0.35, side: THREE.DoubleSide }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 1.002;
    group.add(ring);
  }

  // -------------------------------------------------------------------------
  // THE TEA BENCH

  private buildBench(): void {
    const { x, z } = PLACES.bench.feature;
    const group = this.benchGroup;
    group.position.set(x, 0, z);
    group.rotation.y = FEATURE_TO_CENTER(x, z);
    group.userData = { kind: 'bench', id: 1 };
    this.root.add(group);

    const wood = flatStandard('#846241');
    const woodDark = flatStandard('#5f452d');
    // Seat & legs
    box(group, 1.9, 0.11, 0.62, wood, 0, 0.56, 0);
    box(group, 0.16, 0.54, 0.52, woodDark, -0.74, 0.27, 0);
    box(group, 0.16, 0.54, 0.52, woodDark, 0.74, 0.27, 0);
    // Backrest
    box(group, 1.9, 0.14, 0.09, wood, 0, 0.98, -0.26, { rx: -0.1 });
    box(group, 0.1, 0.52, 0.1, woodDark, -0.72, 0.78, -0.25);
    box(group, 0.1, 0.52, 0.1, woodDark, 0.72, 0.78, -0.25);

    // A small warm tea mug resting on the corner of the bench
    cylinder(group, 0.09, 0.08, 0.14, flatStandard('#e8dcc6'), 0.62, 0.68, 0.08, 8);
    // Small hanging lantern beside the bench
    cylinder(group, 0.04, 0.05, 1.65, woodDark, -1.18, 0.82, -0.1, 6);
    box(group, 0.34, 0.06, 0.06, woodDark, -1.04, 1.62, -0.1);
    const lanternMat = new THREE.MeshStandardMaterial({
      color: '#f5cb78',
      emissive: '#f5b855',
      emissiveIntensity: 0.65,
      roughness: 0.4,
    });
    this.nightMaterials.push({ material: lanternMat, base: 1.1 });
    const lantern = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.09, 0.24, 6), lanternMat);
    lantern.position.set(-0.9, 1.44, -0.1);
    group.add(lantern);
    const light = new THREE.PointLight('#ffcf7c', 0.45, 7, 1.8);
    light.position.set(-0.9, 1.42, -0.1);
    group.add(light);
    this.nightLights.push({ light, base: 1.0 });
  }

  // -------------------------------------------------------------------------
  // THE WAYSTONE

  private buildWaystone(): void {
    const { x, z } = PLACES.waystone.feature;
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    group.rotation.y = FEATURE_TO_CENTER(x, z);
    this.root.add(group);

    const stone = flatStandard('#7f8079');
    const stoneDark = flatStandard('#5f615b');
    const moss = flatStandard('#688b4e');

    // Stepped plinth base
    box(group, 2.7, 0.24, 1.1, stoneDark, 0, 0.12, 0);
    // Left and right standing pillars
    box(group, 0.48, 2.05, 0.56, stone, -0.82, 1.24, 0, { rz: -0.04 });
    box(group, 0.48, 2.05, 0.56, stone, 0.82, 1.24, 0, { rz: 0.04 });
    // Arch lintels
    box(group, 2.24, 0.36, 0.62, stone, 0, 2.34, 0);
    box(group, 1.4, 0.24, 0.48, stoneDark, 0, 2.62, 0);
    // Moss tufts
    ico(group, 0.22, moss, -0.88, 2.26, 0.18, 0, { sx: 1.4, sy: 0.55 });
    ico(group, 0.2, moss, 0.72, 2.52, -0.1, 0, { sx: 1.2, sy: 0.5 });
    ico(group, 0.28, moss, 1.15, 0.26, 0.3, 0, { sx: 1.3, sy: 0.55 });

    // Glowing rune ring inside the arch
    const ringMat = new THREE.MeshStandardMaterial({
      color: '#9ad5de',
      emissive: '#7bc6d4',
      emissiveIntensity: 0.35,
      roughness: 0.35,
    });
    this.waystoneRingMat = ringMat;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.54, 0.055, 8, 24), ringMat);
    ring.position.set(0, 1.28, 0);
    group.add(ring);

    const portalLight = new THREE.PointLight('#8ad2dc', 0.35, 8, 1.6);
    portalLight.position.set(0, 1.32, 0.35);
    group.add(portalLight);
    this.waystoneLight = portalLight;
  }

  setWaystoneActive(accentHex: string | null): void {
    this.waystoneActive = Boolean(accentHex);
    if (!this.waystoneRingMat || !this.waystoneLight) return;
    const colorHex = accentHex || '#7bc6d4';
    this.waystoneRingMat.color.set(colorHex);
    this.waystoneRingMat.emissive.set(colorHex);
    this.waystoneLight.color.set(colorHex);
    if (!this.waystoneActive) {
      this.waystoneRingMat.emissiveIntensity = 0.35;
      this.waystoneLight.intensity = 0.35;
    }
  }

  private buildHatchPod(): void {
    const pod = this.hatchPodGroup;
    pod.position.set(0, 0.92, 0);
    pod.userData = { kind: 'hatch_pod', id: 1 };
    pod.visible = false;
    this.root.add(pod);

    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(1.05, 1.25, 0.16, 18),
      flatStandard(this.theme.patchA),
    );
    base.position.y = -0.84;
    base.receiveShadow = true;
    pod.add(base);

    const shellMat = new THREE.MeshStandardMaterial({
      color: '#f5ebd3',
      emissive: '#f1c46b',
      emissiveIntensity: 0.42,
      roughness: 0.32,
      flatShading: true,
    });
    this.nightMaterials.push({ material: shellMat, base: 1.0 });
    const shell = new THREE.Mesh(new THREE.IcosahedronGeometry(0.66, 1), shellMat);
    shell.scale.set(0.9, 1.25, 0.9);
    shell.castShadow = true;
    this.hatchPodShell = shell;
    pod.add(shell);

    const haloMat = new THREE.MeshStandardMaterial({
      color: '#f5cb78',
      emissive: '#f5cb78',
      emissiveIntensity: 0.7,
      roughness: 0.3,
    });
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.88, 0.045, 6, 28), haloMat);
    halo.rotation.x = Math.PI / 2;
    halo.position.y = -0.2;
    pod.add(halo);

    const podLight = new THREE.PointLight('#ffdf96', 1.5, 9, 1.6);
    podLight.position.set(0, 0.25, 0);
    pod.add(podLight);
  }

  setHatching(active: boolean): void {
    this.hatchPodGroup.visible = active;
  }

  triggerHatchPulse(): void {
    this.hatchPodWobble = 1;
    this.triggerPulseAt(0, 0, '#f5cb78');
  }

  triggerPulseAt(x: number, z: number, colorHex = '#f5df9c'): void {
    // No PointLight: a changing light count recompiles every lit shader (a lag spike per click).
    const pulse = createPulseFx(x, z, colorHex, { halo: !this.lowPower });
    this.root.add(pulse.ring);
    if (pulse.halo) this.root.add(pulse.halo);
    this.nudgePulses.push(pulse);
  }

  triggerNudge(kind: NudgeKind): void {
    const place: PlaceId =
      kind === 'chime' ? 'old_tree' : kind === 'lantern' ? 'bench' : kind === 'whistle' ? 'hollow' : 'pond';
    const target = PLACES[place].feature;
    const color =
      kind === 'chime' ? '#f5df9c' : kind === 'lantern' ? '#ffb75e' : kind === 'whistle' ? '#f4cf7a' : '#8ed0dc';
    this.triggerPulseAt(target.x, target.z, color);
  }

  // -------------------------------------------------------------------------

  setEaselPainting(url: string | null): void {
    if (!this.easelMaterial) return;
    if (!url) {
      // No painting yet: show the pencil sketch rather than a blank sheet.
      this.easelMaterial.map = this.easelSketch;
      this.easelMaterial.color.set('#ffffff');
      this.easelMaterial.needsUpdate = true;
      if (this.easelTexture) {
        this.easelTexture.dispose();
        this.easelTexture = null;
      }
      return;
    }
    this.textureLoader.load(
      url,
      (texture) => {
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = 4;
        if (this.easelTexture) this.easelTexture.dispose();
        this.easelTexture = texture;
        if (this.easelMaterial) {
          this.easelMaterial.map = texture;
          this.easelMaterial.color.set('#ffffff');
          this.easelMaterial.needsUpdate = true;
        }
      },
      undefined,
      () => {
        // keep the blank canvas
      },
    );
  }

  applyLandscape(sky: SkyState): void {
    const tones = { spring: '#b2c77b', summer: '#82a75b', autumn: '#be894b', winter: '#9bada0' };
    const tone = new THREE.Color(tones[sky.season.season]).lerp(new THREE.Color(tones[sky.season.next]), sky.season.blend);
    for (const { material, color, roughness } of this.seasonalMaterials) {
      material.color.copy(color).lerp(tone, 0.3).lerp(new THREE.Color('#ecf1eb'), sky.snowCover * 0.85);
      material.roughness = roughness * (1 - sky.wetness * 0.35);
    }
    if (this.pondMaterial) {
      this.pondMaterial.color.set(sky.pondFrozen ? '#b8dbe1' : this.theme.water);
      this.pondMaterial.roughness = sky.pondFrozen ? 0.35 : 0.12;
    }
    this.livingPond.setFrozen(sky.pondFrozen);
  }

  pondSighting(nowMs: number) { return this.livingPond.sighting(nowMs); }
  setStormGlass(visible: boolean, atHome = false): void {
    this.stormGlass.visible = visible;
    const place = PLACES[atHome ? 'hollow' : 'old_tree'].nav;
    this.stormGlass.position.set(place.x + 0.5, 0.2, place.z);
  }
  setPondSpecies(species: import('../../shared/pond').PondSpecies | null): void { this.livingPond.setSpecies(species); }
  setGentleMotion(gentle: boolean): void { this.livingPond.setGentleMotion(gentle); }
  setPondPopulation(count: number): void { this.livingPond.setPopulation(count); }
  leapPond(nowMs: number, key: string, species?: import('../../shared/pond').PondSpecies | null): void { this.livingPond.leap(nowMs, key, species); }

  update(elapsed: number, night: number, weather: 'clear' | 'rain', dt = 0.016, nowMs = Date.now()): void {
    if (this.tuftTimeUniform) this.tuftTimeUniform.value = elapsed;
    this.livingPond.update(nowMs);
    const lightFactor = 0.12 + Math.max(0, night) * 0.95;
    for (const { light, base } of this.nightLights) {
      light.intensity = 0.05 + base * lightFactor * (weather === 'rain' ? 1.15 : 1);
    }
    for (const { material, base } of this.nightMaterials) {
      material.emissiveIntensity = 0.15 + base * (0.18 + Math.max(0, night) * 0.82);
    }
    for (let i = this.nudgePulses.length - 1; i >= 0; i -= 1) {
      const pulse = this.nudgePulses[i];
      pulse.life -= dt * 0.45;
      if (pulse.life <= 0) {
        disposePulseFx(pulse);
        this.nudgePulses.splice(i, 1);
        continue;
      }
      updatePulseFx(pulse);
    }
    for (const ripple of this.ripples) {
      const t = ((elapsed * ripple.speed + ripple.phase) % 1 + 1) % 1;
      const scale = 0.45 + t * 2.3;
      ripple.mesh.scale.set(scale, scale, 1);
      (ripple.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.35;
      ripple.mesh.position.x = ripple.baseX;
      ripple.mesh.position.z = ripple.baseZ;
    }
    for (const floater of this.floaters) {
      floater.object.position.y = floater.baseY + Math.sin(elapsed * 0.35 + floater.phase) * floater.amp;
      floater.object.rotation.y = Math.sin(elapsed * 0.08 + floater.phase) * 0.15;
    }
    if (this.waystoneActive && this.waystoneRingMat && this.waystoneLight) {
      const pulse = 0.78 + 0.22 * Math.sin(elapsed * 2.8);
      this.waystoneRingMat.emissiveIntensity = 1.45 * pulse;
      this.waystoneLight.intensity = 2.2 * pulse;
    }
    if (this.hatchPodGroup.visible && this.hatchPodShell) {
      this.hatchPodWobble = Math.max(0, this.hatchPodWobble - dt * 2.2);
      const wobble = Math.sin(elapsed * 22) * 0.18 * this.hatchPodWobble;
      this.hatchPodShell.position.y = Math.sin(elapsed * 2.2) * 0.12;
      this.hatchPodShell.rotation.y = elapsed * 0.45;
      this.hatchPodShell.rotation.z = wobble;
    }
  }

  dispose(): void {
    if (this.easelTexture) this.easelTexture.dispose();
    // Detach pulses first so disposeObject3D below doesn't free the shared glow texture.
    for (const pulse of this.nudgePulses) disposePulseFx(pulse);
    this.nudgePulses.length = 0;
    this.scene.remove(this.root);
    disposeObject3D(this.root);
  }
}

export type { PlaceId };
