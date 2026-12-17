import * as THREE from 'three';
import { PatchGrowth, WaterParts } from './water-parts';
import { HomeDecor } from './home-decor';
import { PocketKiteMesh } from './pet';
import { createGlowSprite, disposeGlowSprite } from './pulse-fx';
import { DreamWorldView } from './dream-world';
import { ClearingWildlife } from './wildlife';
import { PondLanternsMesh } from './pond-lanterns';
import { WorldEchoesMesh } from './echoes';
import { VisitorWispsMesh } from './visitors';
import { clearingAudio } from '../lib/audio';
import type { DreamScene } from '../../shared/dreams';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { NudgeKind } from '../../shared/catalog';
import { PLACES, PROJECT_KINDS } from '../../shared/catalog';
import type { Creation, NudgeEvent, Vec2, VisitorWisp, Weather, WorldFeature, WorldSnapshot } from '../../shared/types';
import type { CreationLiveEvent, WorldEntity } from '../../shared/interactive';
import { pondSpeciesForSky } from '../../shared/pond';
import { fishingResult } from '../../shared/activity-result';
import { Sky, computeTimeStyle, type TimeStyle } from './sky';
import { Environment } from './environment';
import { lineOfSightClear, objectInView } from './visibility';
import { Creature } from './creature';
import { buildCreationsGroup, buildNest, buildNotesGroup, buildOfferingsGroup, buildProjectileMesh, buildProjectsGroup } from './props';
import { buildWorldFeaturesGroup } from './world-features';
import { createBlobShadow, disposeObject3D, selectVisibleLights } from './utils';
import { CompanionOverhead, CreatureOverhead, MadeHighlight, OverheadLayer } from './overhead';
import { HOME_CAMERA, HOME_ORIGIN, HOME_TARGET, HomeInterior } from './home';
import { localHourFloat } from '../lib/format';
import { feelingEmoji } from '../lib/feelings';
import { computeSky, lightningAt, legacyWeather, type SkyState, type WeatherContext } from '../../shared/world-clock';

export interface WorldSceneCallbacks {
  onSelectNote: (id: number) => void;
  onSelectOffering: (id: number) => void;
  onSelectCreation: (id: number) => void;
  onSelectBench?: () => void;
  onSelectCreature?: () => void;
  onSelectGuest?: () => void;
  onSelectCompanion?: (id: number) => void;
  onTapHatchPod?: () => void;
  /** Called when a visitor steps into or out of the Hollow. */
  onHomeChange?: (inside: boolean) => void;
  onSelectPond?: () => void;
  onPondSighting?: (key: string) => void;
  onSelectDreamBubble?: () => void;
  onDreamChime?: (count: number) => void;
  onSelectPet?: () => void;
  onMinimapUpdate?: (state: MinimapState) => void;
  onWhistle?: () => void;
  onSpawnPoint?: (point: { x: number; z: number }) => void;
  /** Live aim preview while dragging a launcher's pouch in the clearing. */
  onAimPreview?: (aim: AimPreview | null) => void;
  /** Released pull on a launcher: the app sends the authoritative fire interaction. */
  onAimRelease?: (aim: AimPreview) => void;
  /** Fired once after the scene has rendered its first frame. */
  onReady?: () => void;
}

export interface AimPreview {
  creationId: number;
  pull: number;
  yaw: number;
  pitch: number;
  x: number;
  z: number;
}

export type GazeMode = 'wide' | 'creature';
export type CameraMode = 'orbit' | 'walk';

export interface MinimapState {
  mode: CameraMode;
  playerX: number;
  playerZ: number;
  playerYaw: number;
  creatureX: number;
  creatureZ: number;
  creatureName: string;
  companions: { x: number; z: number; name: string }[];
  landRadius: number;
}

interface PointerDown {
  x: number;
  y: number;
  button: number;
}

const FEATURE_VERBS: Record<WorldFeature['kind'], string> = {
  island: 'raised an island',
  cavern: 'dug a cavern',
  sculpt: 'shaped the land',
  cosmos: 'set something in the sky',
  settlement: 'founded a settlement',
};

function creationPosition(creation: Creation): THREE.Vector3 {
  const place = PLACES[creation.anchor.place];
  const free = creation.anchor.freeCoords;
  return new THREE.Vector3(
    free ? creation.anchor.offsetX : (place?.feature.x ?? 0) + creation.anchor.offsetX,
    creation.anchor.offsetY ?? 0,
    free ? creation.anchor.offsetZ : (place?.feature.z ?? 0) + creation.anchor.offsetZ,
  );
}

function creatureSignature(snapshot: WorldSnapshot): string {
  if (!snapshot.creature) return '';
  const c = snapshot.creature;
  return JSON.stringify([c.name, c.species, c.body, c.palette, c.favoritePlace, c.outfit ?? null, snapshot.abilities ?? []]);
}

export class WorldScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly sky: Sky;
  private readonly waterParts = new WaterParts();
  private readonly patchGrowth = new PatchGrowth();
  private readonly homeDecor = new HomeDecor();
  private env: Environment;
  private envSig = 'meadow:home';
  private readonly hemi: THREE.HemisphereLight;
  private readonly sunLight: THREE.DirectionalLight;
  private readonly fillLight: THREE.DirectionalLight;
  private readonly timer = new THREE.Timer();
  private readySignalled = false;
  private readonly raycaster = new THREE.Raycaster();
  private readonly sightingRaycaster = new THREE.Raycaster();
  private readonly resizeObserver: ResizeObserver;

  private creature: Creature | null = null;
  private creatureSig = '';
  private guestCreature: Creature | null = null;
  private guestSig = '';
  private companionCreatures: { creature: Creature; homeX: number; homeZ: number; targetX: number; targetZ: number; phase: number }[] = [];
  private companionsSig = '';
  private readonly petMesh = new PocketKiteMesh();
  private readonly dreamWorld = new DreamWorldView();
  private readonly wildlife = new ClearingWildlife();
  private readonly pondLanterns = new PondLanternsMesh();
  private readonly echoesMesh = new WorldEchoesMesh();
  private readonly visitorWisps = new VisitorWispsMesh();
  private readonly cloudShadows: { mesh: THREE.Mesh; speed: number; baseZ: number }[] = [];
  private readonly dreamBubble: THREE.Mesh;
  private savedCamForDream: { pos: THREE.Vector3; target: THREE.Vector3; fog: THREE.Fog | THREE.FogExp2 | null } | null = null;
  private earTwitchTimer = 0;
  private readonly bankWorksGroup = new THREE.Group();
  private bankWorksSig = '';
  private readonly answeringStar: THREE.Mesh;
  private nest: THREE.Group | null = null;
  private notesGroup: THREE.Group | null = null;
  private notesSig = '';
  private offeringsGroup: THREE.Group | null = null;
  private offeringsSig = '';
  private projectsGroup: THREE.Group | null = null;
  private projectsSig = '';
  private creationsGroup: THREE.Group | null = null;
  private creationsSig = '';
  private creationAnimate: ((elapsed: number, dt: number) => void) | null = null;
  private worldFeaturesGroup: THREE.Group | null = null;
  private worldFeaturesSig = '';
  private worldFeaturesAnimate: ((elapsed: number, dt: number) => void) | null = null;
  private clickables: THREE.Object3D[] = [];
  private lastArtifactId: number | null | undefined = undefined;
  private cameraFly: { camPos: THREE.Vector3; target: THREE.Vector3; t: number } | null = null;

  private readonly overheadLayer: OverheadLayer;
  private readonly creatureOverhead: CreatureOverhead;
  private readonly companionOverheads = new Map<number, CompanionOverhead>();
  private highlights: MadeHighlight[] = [];
  private readonly fadeEl = document.createElement('div');
  private readonly headPoint = new THREE.Vector3();
  private viewWidth = 1;
  private viewHeight = 1;

  // What already existed, so only new things get a "made" highlight.
  private madeReady = false;
  private readonly seenCreations = new Map<number, number>();
  private readonly seenFeatures = new Set<number>();
  private readonly seenProjects = new Map<number, { stage: number; status: string }>();
  private seenArtifactId = 0;

  private readonly home: HomeInterior;
  private inside = false;
  private outsideView: { camera: THREE.Vector3; target: THREE.Vector3 } | null = null;

  private actType: string | null = null;
  private target: Vec2 | null = null;
  private current: Vec2 = { x: 0, z: 0 };
  private facing = 0;
  private follow = false;
  private gazeMode: GazeMode | null = null;
  private cameraMode: CameraMode = 'orbit';
  private walkPos = new THREE.Vector3(0, 1.55, 8.8);
  private walkYaw = 0;
  private walkPitch = -0.05;
  private walkLandRadius = 14;
  private readonly keysDown = new Set<string>();
  private walkDragLast: { x: number; y: number } | null = null;
  private touchMove: { x: number; y: number } | null = null;

  /** Virtual joystick vector from the touch UI (x: strafe, y: forward/back). */
  setTouchMove(move: { x: number; y: number } | null): void {
    this.touchMove = move;
  }

  private spawnPicking = false;
  private creationPopId: number | null = null;
  private creationPopT = 1;

  // Interactive creations: live projectile entities, reaction bursts, and drag-to-aim launch.
  private readonly creationById = new Map<number, Creation>();
  private readonly entityMeshes = new Map<number, { mesh: THREE.Mesh; target: THREE.Vector3 }>();
  private readonly burstParticles: { mesh: THREE.Mesh; vx: number; vy: number; vz: number; life: number; maxLife: number }[] = [];
  // Creation `light` fx are additive glow sprites, not PointLights (see pulse-fx.ts).
  private readonly liveGlows: { sprite: THREE.Sprite; life: number; maxLife: number; opacity: number; size: number }[] = [];
  private readonly creationReactions = new Map<number, { kind: 'hit' | 'fire'; reaction: string; t: number; duration: number }>();
  private armedCreationId: number | null = null;
  private aimDrag: { creationId: number; startX: number; startY: number; pull: number; yaw: number; pitch: number } | null = null;
  private aimLine: THREE.Line | null = null;
  private aimMarker: THREE.Mesh | null = null;
  private lastAim: AimPreview | null = null;

  /** When active, the next ground click reports a conjure placement point instead of selecting. */
  setSpawnPicking(picking: boolean): void {
    this.spawnPicking = picking;
    this.renderer.domElement.style.cursor = picking ? 'crosshair' : '';
  }

  /** Arm a launcher creation so dragging its pouch in the clearing aims and fires it. */
  setArmedCreation(id: number | null): void {
    if (this.armedCreationId === id) return;
    if (this.aimDrag) this.cancelAimDrag();
    this.armedCreationId = id;
    if (this.gazeMode === null) this.controls.enabled = true;
    this.renderer.domElement.style.cursor = id !== null ? 'crosshair' : '';
  }

  private cancelAimDrag(): void {
    const drag = this.aimDrag;
    this.aimDrag = null;
    this.lastAim = null;
    if (this.aimLine) this.aimLine.visible = false;
    if (this.aimMarker) this.aimMarker.visible = false;
    if (this.gazeMode === null) this.controls.enabled = true;
    if (drag) this.callbacks.onAimPreview?.(null);
  }

  /** Reconcile live projectile meshes with the server's authoritative entity list. */
  setEntities(entities: WorldEntity[]): void {
    const alive = new Set<number>();
    for (const entity of entities) {
      alive.add(entity.id);
      const target = new THREE.Vector3(entity.x, entity.y, entity.z);
      const existing = this.entityMeshes.get(entity.id);
      if (existing) {
        existing.target.copy(target);
        continue;
      }
      const mesh = buildProjectileMesh(entity.visual);
      mesh.position.copy(target);
      if (entity.visual.shape === 'arrow') mesh.lookAt(target.x + entity.vx, target.y + entity.vy, target.z + entity.vz);
      this.scene.add(mesh);
      this.entityMeshes.set(entity.id, { mesh, target });
    }
    for (const [id, entry] of [...this.entityMeshes]) {
      if (alive.has(id)) continue;
      this.scene.remove(entry.mesh);
      entry.mesh.geometry.dispose();
      (entry.mesh.material as THREE.Material).dispose();
      this.entityMeshes.delete(id);
    }
  }

  private spawnBurst(x: number, y: number, z: number, color: string, count = 10, speed = 2.4): void {
    if (this.gentleMotion) count = Math.min(count, 4);
    const total = Math.min(count, 30);
    while (this.burstParticles.length + total > 90) {
      const old = this.burstParticles.shift();
      if (old) {
        this.scene.remove(old.mesh);
        old.mesh.geometry.dispose();
        (old.mesh.material as THREE.Material).dispose();
      }
    }
    for (let i = 0; i < total; i += 1) {
      const geo = new THREE.OctahedronGeometry(0.07 + Math.random() * 0.06, 0);
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95 });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z);
      this.scene.add(mesh);
      const angle = Math.random() * Math.PI * 2;
      const up = 0.8 + Math.random() * 2.2;
      const sp = speed * (0.5 + Math.random() * 0.8);
      this.burstParticles.push({
        mesh,
        vx: Math.cos(angle) * sp,
        vy: up,
        vz: Math.sin(angle) * sp,
        life: 0.55 + Math.random() * 0.45,
        maxLife: 1,
      });
    }
  }

  private spawnLiveLight(x: number, y: number, z: number, color: string, intensity: number): void {
    // Glow sprite instead of a PointLight: changing the light count recompiles every lit shader.
    if (this.lowSpec) return;
    while (this.liveGlows.length >= 4) {
      const old = this.liveGlows.shift();
      if (old) disposeGlowSprite(old.sprite);
    }
    const strength = THREE.MathUtils.clamp(intensity / 1.8, 0.35, 2);
    const sprite = createGlowSprite(color);
    if (!sprite) return;
    const size = 2.6 + strength * 1.6;
    sprite.position.set(x, y, z);
    sprite.scale.setScalar(size);
    this.scene.add(sprite);
    this.liveGlows.push({ sprite, life: 0.9, maxLife: 0.9, opacity: Math.min(1, 0.55 + strength * 0.3), size });
  }

  private reactCreation(id: number, kind: 'hit' | 'fire', reaction = 'wobble'): void {
    this.creationReactions.set(id, {
      kind,
      reaction,
      t: 0,
      duration: kind === 'fire' ? 0.34 : reaction === 'topple' ? 1.1 : reaction === 'ring' ? 0.8 : 0.55,
    });
  }

  /** Play a network-synced creation event: sounds, bursts, hits, toggle flashes. */
  applyLiveEvent(event: CreationLiveEvent): void {
    if (event.kind === 'use') {
      if (event.verb === 'fire') {
        clearingAudio.playLaunchTwang();
        this.reactCreation(event.id, 'fire');
      } else if (event.sound === 'instrument' || event.verb === 'play') {
        const notes = event.notes && event.notes.length > 0 ? event.notes : [440];
        notes.slice(0, 6).forEach((freq, i) => clearingAudio.playCreationNote(event.timbre ?? 'chime', freq, i * 120));
        this.reactCreation(event.id, 'hit', 'ring');
      } else if (event.verb === 'toggle') {
        clearingAudio.playCreationNote(event.sound === 'on' ? 'chime' : 'bell', event.sound === 'on' ? 587.33 : 293.66);
      }
      return;
    }
    if (event.kind === 'hit') {
      this.spawnBurst(event.x, event.y, event.z, event.color, event.reaction === 'burst' ? 20 : 10, event.reaction === 'topple' ? 3.2 : 2.4);
      clearingAudio.playHitThump(event.reaction === 'topple' || event.reaction === 'burst');
      if (event.targetKind === 'pop') {
        this.env.triggerPulseAt(event.x, event.z, event.color);
        this.creature?.triggerWave();
        this.earTwitchTimer = 0.6;
      } else if (event.id !== null) {
        this.reactCreation(event.id, 'hit', event.reaction);
      }
      return;
    }
    if (event.kind === 'fx') {
      if (event.fx === 'burst') this.spawnBurst(event.x, event.y, event.z, event.color ?? '#f1c46b', event.count ?? 10);
      else if (event.fx === 'light') this.spawnLiveLight(event.x, event.y, event.z, event.color ?? '#ffd584', event.intensity ?? 1.8);
      else if (event.fx === 'sound') clearingAudio.playCreationNote(event.timbre ?? 'chime', 392);
    }
  }

  private creationWorldPoint(creation: Creation): THREE.Vector3 {
    const place = PLACES[creation.anchor.place];
    const free = creation.anchor.freeCoords;
    return new THREE.Vector3(
      free ? creation.anchor.offsetX : (place?.feature.x ?? 0) + creation.anchor.offsetX,
      creation.anchor.offsetY ?? 0,
      free ? creation.anchor.offsetZ : (place?.feature.z ?? 0) + creation.anchor.offsetZ,
    );
  }

  private updateAimFromPointer(clientX: number, clientY: number): void {
    const drag = this.aimDrag;
    if (!drag) return;
    const creation = this.creationById.get(drag.creationId);
    if (!creation) {
      this.cancelAimDrag();
      return;
    }
    const origin = this.creationWorldPoint(creation);
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(origin.y + 0.9));
    const hitPt = new THREE.Vector3();
    const hit = this.raycaster.ray.intersectPlane(plane, hitPt);
    const dx = origin.x - (hit ? hitPt.x : origin.x);
    const dz = origin.z - (hit ? hitPt.z : origin.z - 1);
    const yaw = Math.hypot(dx, dz) > 0.05 ? Math.atan2(dx, dz) : 0;
    drag.pull = Math.max(0.1, Math.min(1, Math.hypot(clientX - drag.startX, clientY - drag.startY) / 150));
    drag.yaw = yaw;
    drag.pitch = 0.24 + drag.pull * 0.34;
    this.drawAimPreview(creation, drag.pull, drag.yaw, drag.pitch);
    const aim: AimPreview = {
      creationId: drag.creationId,
      pull: Number(drag.pull.toFixed(2)),
      yaw: Number(drag.yaw.toFixed(3)),
      pitch: Number(drag.pitch.toFixed(3)),
      x: origin.x,
      z: origin.z,
    };
    this.lastAim = aim;
    this.callbacks.onAimPreview?.(aim);
  }

  private drawAimPreview(creation: Creation, pull: number, yaw: number, pitch: number): void {
    const launcher = (creation.traits ?? []).find((trait) => trait.type === 'launcher');
    const minSpeed = launcher && launcher.type === 'launcher' ? launcher.minSpeed : 4.5;
    const maxSpeed = launcher && launcher.type === 'launcher' ? launcher.maxSpeed : 15;
    const gravityScale = launcher && launcher.type === 'launcher' ? launcher.gravityScale : 0.85;
    const origin = this.creationWorldPoint(creation);
    origin.y += 1.25;
    const speed = minSpeed + (maxSpeed - minSpeed) * pull;
    const cp = Math.cos(pitch);
    const dir = new THREE.Vector3(Math.sin(yaw) * cp, Math.sin(pitch), Math.cos(yaw) * cp);
    const gravity = 9.8 * gravityScale;
    const points: THREE.Vector3[] = [];
    for (let i = 0; i < 22; i += 1) {
      const t = i * 0.085;
      points.push(
        new THREE.Vector3(
          origin.x + dir.x * speed * t,
          Math.max(origin.y - 0.4, origin.y + dir.y * speed * t - 0.5 * gravity * t * t),
          origin.z + dir.z * speed * t,
        ),
      );
    }
    if (!this.aimLine) {
      const geometry = new THREE.BufferGeometry().setFromPoints(points);
      const material = new THREE.LineDashedMaterial({ color: '#ffd584', dashSize: 0.16, gapSize: 0.12, transparent: true, opacity: 0.85 });
      this.aimLine = new THREE.Line(geometry, material);
      this.aimLine.frustumCulled = false;
      this.scene.add(this.aimLine);
    } else {
      this.aimLine.geometry.dispose();
      this.aimLine.geometry = new THREE.BufferGeometry().setFromPoints(points);
      this.aimLine.computeLineDistances();
      this.aimLine.visible = true;
    }
    if (!this.aimMarker) {
      this.aimMarker = new THREE.Mesh(
        new THREE.SphereGeometry(0.1, 10, 8),
        new THREE.MeshBasicMaterial({ color: '#ffd584', transparent: true, opacity: 0.85 }),
      );
      this.scene.add(this.aimMarker);
    }
    this.aimMarker.visible = true;
    this.aimMarker.position.copy(points[points.length - 1]);
  }
  private savedOrbitCam: { pos: THREE.Vector3; target: THREE.Vector3 } | null = null;
  private minimapAcc = 0;

  private timezone = 'America/Chicago';
  private weather: Weather = 'clear';
  private landscapeContext: WeatherContext | null = null;
  private landscape: SkyState | null = null;
  private serverClockOffset = 0;
  private lastWorldTime = '';
  private gentleMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  private flashes = false;
  private hour = 12;
  private hourAccumulator = 1;
  private timeStyle: TimeStyle = computeTimeStyle(12, 'clear');
  private readonly tmpWhite = new THREE.Color('#ffffff');
  private readonly tmpGround = new THREE.Color('#6b7e55');
  private readonly tmpFog = new THREE.Color('#dde8e6');
  private readonly tmpVecA = new THREE.Vector3();
  private readonly tmpVecB = new THREE.Vector3();
  private readonly walkForward = new THREE.Vector3();
  private readonly walkRight = new THREE.Vector3();
  private readonly walkMove = new THREE.Vector3();
  private readonly cloudTopTint = new THREE.Color('#697987');
  private readonly cloudBottomTint = new THREE.Color('#9babb1');
  private elapsed = 0;
  private raf = 0;
  private disposed = false;
  /** Phones, few-core machines and very dense screens: smaller buffers, no IBL, fewer point lights. */
  private readonly lowSpec: boolean;
  private readonly basePixelRatio: number;
  private readonly pointLightBudget: number;
  private baseShadowSize = 2048;
  private qualityTier = 0;
  private frameEmaMs = 16;
  private qualityFrames = 0;
  private slowWindows = 0;
  private lastQualityChangeAt = 0;
  private pointerDown: PointerDown | null = null;
  private lastPondSighting = '';
  private hoverQueued = false;

  constructor(
    private readonly container: HTMLElement,
    private readonly callbacks: WorldSceneCallbacks,
  ) {
    const coarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    const lowCores = (navigator.hardwareConcurrency ?? 8) <= 4;
    const dpr = window.devicePixelRatio || 1;
    this.lowSpec = coarsePointer || lowCores || dpr >= 3;
    this.basePixelRatio = this.lowSpec ? Math.min(dpr, 1.5) : Math.min(dpr, 2);
    this.pointLightBudget = this.lowSpec ? 3 : 8;

    // Gaze captures read the canvas back directly (compositor screenshots starve under swiftshader).
    const gazeCapture = new URLSearchParams(window.location.search).has('gaze');
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.lowSpec || gazeCapture,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: gazeCapture,
    });
    this.renderer.setPixelRatio(this.basePixelRatio);
    this.renderer.shadowMap.enabled = true;
    // PCFSoftShadowMap was removed in three r187; PCFShadowMap is the supported smooth-ish default.
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.14;
    this.renderer.domElement.style.touchAction = 'none';
    this.renderer.domElement.classList.add('world-canvas');
    this.container.appendChild(this.renderer.domElement);

    this.scene.fog = new THREE.Fog(0xcfdde0, 52, 240);

    // Soft image-based lighting so water/glass/metal accents have something to reflect.
    // Kept subtle: the flat-shaded toy look goes muddy at full intensity. Skipped on low-spec
    // devices, where the PMREM bake stalls the first frame.
    if (!this.lowSpec) {
      try {
        const pmrem = new THREE.PMREMGenerator(this.renderer);
        this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
        this.scene.environmentIntensity = 0.32;
        pmrem.dispose();
      } catch (error) {
        console.warn('[poppop] environment lighting unavailable:', error);
      }
    }

    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 700);
    this.camera.position.set(2.2, 14.2, 25.4);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(2.2, 1.3, 0.4);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.enablePan = true;
    this.controls.panSpeed = 0.75;
    this.controls.minDistance = 8;
    this.controls.maxDistance = 120;
    this.controls.minPolarAngle = 0.12;
    this.controls.maxPolarAngle = Math.PI * 0.88;
    this.controls.rotateSpeed = 0.7;
    this.controls.zoomSpeed = 0.8;
    this.controls.addEventListener('start', () => {
      this.cameraFly = null;
    });
    this.controls.update();

    this.hemi = new THREE.HemisphereLight(0xdfefff, 0x53603f, 0.8);
    this.scene.add(this.hemi);

    this.sunLight = new THREE.DirectionalLight(0xfff1cf, 2.4);
    this.sunLight.position.set(-12, 21, 14);
    this.sunLight.castShadow = true;
    this.baseShadowSize = coarsePointer || lowCores ? 1024 : 2048;
    this.sunLight.shadow.mapSize.set(this.baseShadowSize, this.baseShadowSize);
    this.sunLight.shadow.camera.left = -17;
    this.sunLight.shadow.camera.right = 17;
    this.sunLight.shadow.camera.top = 17;
    this.sunLight.shadow.camera.bottom = -17;
    this.sunLight.shadow.camera.near = 1;
    this.sunLight.shadow.camera.far = 65;
    this.sunLight.shadow.bias = -0.0006;
    this.sunLight.shadow.normalBias = 0.035;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.fillLight = new THREE.DirectionalLight(0xaec9ff, 0.35);
    this.fillLight.position.set(10, 8, -12);
    this.scene.add(this.fillLight);

    this.sky = new Sky(this.scene);
    this.answeringStar = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.18, 0),
      new THREE.MeshBasicMaterial({ color: '#9ee2ff' }),
    );
    this.answeringStar.position.set(PLACES.waystone.feature.x, 7.5, PLACES.waystone.feature.z - 2.5);
    this.answeringStar.visible = false;
    this.dreamBubble = new THREE.Mesh(
      new THREE.SphereGeometry(0.42, 18, 16),
      new THREE.MeshStandardMaterial({
        color: '#b8e0ff',
        emissive: '#6aa4e8',
        emissiveIntensity: 0.55,
        roughness: 0.12,
        metalness: 0.25,
        transparent: true,
        opacity: 0.72,
      }),
    );
    this.dreamBubble.userData = { kind: 'dream_bubble', id: 1 };
    this.dreamBubble.visible = false;
    this.scene.add(
      this.waterParts.root,
      this.patchGrowth.root,
      this.homeDecor.root,
      this.petMesh.root,
      this.bankWorksGroup,
      this.answeringStar,
      this.dreamWorld.root,
      this.wildlife.root,
      this.pondLanterns.root,
      this.echoesMesh.root,
      this.visitorWisps.root,
      this.dreamBubble,
    );

    // Soft drifting daytime cloud shadows across the meadow
    for (let i = 0; i < 3; i += 1) {
      const cShadow = createBlobShadow(4.5 + i * 1.4);
      cShadow.position.set(-14 + i * 12, 0.04, -6 + i * 6);
      (cShadow.material as THREE.MeshBasicMaterial).opacity = 0.06;
      this.scene.add(cShadow);
      this.cloudShadows.push({ mesh: cShadow, speed: 0.42 + i * 0.16, baseZ: -6 + i * 6 });
    }
    this.env = new Environment(this.scene, { lowPower: this.lowSpec });
    this.home = new HomeInterior(this.scene);
    this.rebuildClickables();

    this.overheadLayer = new OverheadLayer(this.container);
    this.creatureOverhead = new CreatureOverhead(this.overheadLayer);
    this.fadeEl.className = 'world-fade';
    this.container.appendChild(this.fadeEl);

    this.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Chicago';
    this.hour = localHourFloat(new Date(), this.timezone);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.container);
    this.resize();

    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.handlePointerDown);
    dom.addEventListener('pointerup', this.handlePointerUp);
    dom.addEventListener('pointermove', this.handlePointerMove);
    dom.addEventListener('pointerleave', this.handlePointerLeave);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);

    this.applyTimeStyle();
    this.applyLightBudget();
    this.loop();
  }

  // -------------------------------------------------------------------------
  // public API

  applySnapshot(snapshot: WorldSnapshot): void {
    this.landscapeContext = snapshot.landscape?.context ?? null;
    if (snapshot.worldTime !== this.lastWorldTime) {
      this.serverClockOffset = Date.parse(snapshot.worldTime) - Date.now();
      this.lastWorldTime = snapshot.worldTime;
    }
    this.landscape = snapshot.landscape?.sky ?? null;
    this.timezone = snapshot.timezone || 'America/Chicago';
    this.weather = snapshot.weather;
    const visiting = snapshot.activeVisit?.status === 'active';
    this.actType = visiting ? 'idle' : snapshot.act?.type ?? null;
    const fishing = snapshot.act?.type === 'fish' && snapshot.act.activityKey && this.landscapeContext
      ? fishingResult(this.landscapeContext, Date.parse(snapshot.act.endsAt), snapshot.act.activityKey)
      : { caught: false, frozen: this.landscape?.pondFrozen ?? false };

    const ws = snapshot.worldState;
    this.walkLandRadius = ws?.landRadius ?? 14;
    const nextEnvSig = `${snapshot.biome ?? 'meadow'}:${snapshot.slug ?? 'home'}:${ws?.landRadius ?? 14}:${ws?.turfColor ?? ''}:${ws?.earthColor ?? ''}`;
    if (nextEnvSig !== this.envSig) {
      this.envSig = nextEnvSig;
      this.env.dispose();
      this.env = new Environment(this.scene, {
        biome: snapshot.biome ?? 'meadow',
        seedKey: snapshot.slug ?? 'home',
        worldState: ws,
        lowPower: this.lowSpec,
      });
      const shadowHalf = Math.max(17, (ws?.landRadius ?? 14) + 6);
      this.sunLight.shadow.camera.left = -shadowHalf;
      this.sunLight.shadow.camera.right = shadowHalf;
      this.sunLight.shadow.camera.top = shadowHalf;
      this.sunLight.shadow.camera.bottom = -shadowHalf;
      this.sunLight.shadow.camera.far = Math.max(65, 32 + shadowHalf * 1.5);
      this.sunLight.shadow.camera.updateProjectionMatrix();
      this.lastArtifactId = undefined;
      this.rebuildClickables();
    }

    this.sky.setCosmosOptions({
      skyTint: ws?.skyTint ?? null,
      starDensity: ws?.starDensity ?? 1,
    });

    const hadCreature = Boolean(this.creature);

    // Creature + nest.
    const sig = creatureSignature(snapshot);
    if (sig !== this.creatureSig) {
      this.creatureSig = sig;
      if (this.creature) {
        this.scene.remove(this.creature.root);
        disposeObject3D(this.creature.root);
        this.creature = null;
      }
      if (this.nest) {
        this.scene.remove(this.nest);
        disposeObject3D(this.nest);
        this.nest = null;
      }
      if (snapshot.creature) {
        this.creature = new Creature(snapshot.creature, { abilities: snapshot.abilities });
        this.creature.root.userData = { kind: 'creature', id: 1 };
        this.scene.add(this.creature.root);
        this.creature.root.position.set(this.current.x, 0, this.current.z);
        this.creature.setAct(this.actType, snapshot.act, fishing);
        this.nest = buildNest(snapshot.creature.favoritePlace, snapshot.creature.palette);
        this.scene.add(this.nest);
        if (!hadCreature) {
          this.env.triggerPulseAt(this.current.x, this.current.z, snapshot.creature.palette[1] ?? '#f1c46b');
        }
      }
      this.rebuildClickables();
    }
    this.env.setHatching(!snapshot.creature);
    const finds = snapshot.landscapeFinds ?? [];
    this.env.setStormGlass(finds.length > 0, !finds.some(find => find.ownerId === null));
    if (this.landscape) this.env.setPondSpecies(pondSpeciesForSky(this.landscape));
    this.waterParts.set(snapshot.watershed?.parts ?? []);
    this.patchGrowth.set(snapshot.watershed?.cover ?? null);
    this.homeDecor.set(snapshot.home?.items ?? [], snapshot.offerings);
    this.petMesh.setState(snapshot.pet ?? null);
    this.pondLanterns.set(snapshot.pondLanterns ?? []);
    if (snapshot.watershed) {
      const lampsLit = (snapshot.home?.items ?? []).some((i) => i.kind === 'lamp' && i.spot !== null && i.spot !== 'shelf');
      this.wildlife.setEcology({
        visibleByDay: snapshot.watershed.meadowLife.visibleByDay,
        visibleByNight: snapshot.watershed.meadowLife.visibleByNight,
        herons: snapshot.watershed.pondLife.herons,
        lampsLit,
      });
    }
    this.echoesMesh.set(
      snapshot.generations?.echoes ?? [],
      snapshot.landscape?.sky.season.season ?? 'autumn',
    );
    this.dreamBubble.visible = Boolean(
      snapshot.status === 'sleeping' && snapshot.dreams?.active && !this.inside && !this.dreamWorld.isOpen(),
    );
    const hasAnsweringStar = Boolean(
      snapshot.skyAtlas?.contacts.some((c) => !c.quiet && c.stage !== 'odd'),
    );
    this.answeringStar.visible = hasAnsweringStar;
    const prot = snapshot.village?.bankProtection;
    const nextBankSig = prot ? `${prot.bankHeight}:${prot.raisedShelves}:${prot.pathClosed ? 1 : 0}` : '';
    if (nextBankSig !== this.bankWorksSig) {
      this.bankWorksSig = nextBankSig;
      while (this.bankWorksGroup.children.length > 0) {
        const child = this.bankWorksGroup.children[0];
        this.bankWorksGroup.remove(child);
        disposeObject3D(child);
      }
      if (prot && (prot.bankHeight > 0 || prot.pathClosed)) {
        const pond = PLACES.pond.feature;
        const stoneMat = new THREE.MeshStandardMaterial({ color: '#9c9588', roughness: 0.92 });
        for (let tier = 0; tier < prot.bankHeight; tier += 1) {
          const wall = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.18, 0.36), stoneMat);
          wall.position.set(pond.x - 1.9, 0.09 + tier * 0.16, pond.z + 1.55);
          wall.rotation.y = 0.45;
          wall.castShadow = true;
          wall.receiveShadow = true;
          this.bankWorksGroup.add(wall);
        }
        if (prot.pathClosed) {
          const puddle = new THREE.Mesh(
            new THREE.CircleGeometry(1.15, 18),
            new THREE.MeshStandardMaterial({ color: '#5c8aa6', roughness: 0.25, transparent: true, opacity: 0.65 }),
          );
          puddle.rotation.x = -Math.PI / 2;
          puddle.position.set(pond.x - 1.6, 0.03, pond.z + 2.1);
          this.bankWorksGroup.add(puddle);
        }
      }
    }
    this.env.setPondPopulation(snapshot.watershed?.pondLife.visibleMoonfin ?? 5);
    if (this.creature) {
      this.creature.setAct(this.actType, snapshot.act, fishing);
      this.creature.setPaused(snapshot.paused ?? false);
      this.creature.setGrowthStage(snapshot.growth?.stage ?? null);
    }

    // Active neighbor guest beside The Waystone
    const visit = snapshot.activeVisit && snapshot.activeVisit.status === 'active' ? snapshot.activeVisit : null;
    const nextGuestSig = visit
      ? JSON.stringify([visit.sessionId, visit.peerName, visit.peerAppearance, visit.peerStage])
      : '';
    if (nextGuestSig !== this.guestSig) {
      this.guestSig = nextGuestSig;
      if (this.guestCreature) {
        this.scene.remove(this.guestCreature.root);
        disposeObject3D(this.guestCreature.root);
        this.guestCreature = null;
      }
      if (visit) {
        this.guestCreature = new Creature({
          id: -1,
          name: visit.peerName,
          species: 'neighbor',
          body: visit.peerAppearance.body,
          palette: visit.peerAppearance.palette,
          traits: ['curious', 'gentle', 'far'],
          longing: '',
          fear: '',
          favoritePlace: 'waystone',
          birthNote: '',
          createdAt: visit.startedAt,
        });
        this.guestCreature.setGrowthStage(visit.peerStage);
        this.guestCreature.setAct('idle');
        this.guestCreature.root.userData = { kind: 'guest', id: 1 };
        const hostNav = PLACES.waystone.nav;
        const guestX = hostNav.x + 1.05;
        const guestZ = hostNav.z - 0.9;
        this.guestCreature.root.position.set(guestX, 0, guestZ);
        this.guestCreature.root.rotation.y = Math.atan2(hostNav.x - guestX, hostNav.z - guestZ);
        this.scene.add(this.guestCreature.root);
        this.env.setWaystoneActive(visit.peerAppearance.palette[1] ?? visit.peerAppearance.palette[0] ?? '#8ad2dc');
      } else {
        this.env.setWaystoneActive(null);
      }
      this.rebuildClickables();
    }

    // Live position frames own the target once streaming has started. Only use the snapshot
    // position as a first-resort fallback (the snapshot's position field is not updated by
    // position frames, so re-applying it on every act/thought update would yank the creature back).
    if (!this.target && snapshot.position) {
      this.setTargetPosition(snapshot.position);
    }

    // Notes pinned to the board.
    const notesSig = JSON.stringify(
      snapshot.notes.slice(-10).map((n) => [n.id, n.visitorName, n.body, Boolean(n.sketch)]),
    );
    if (notesSig !== this.notesSig) {
      this.notesSig = notesSig;
      if (this.notesGroup) {
        this.scene.remove(this.notesGroup);
        disposeObject3D(this.notesGroup);
      }
      this.notesGroup = buildNotesGroup(snapshot.notes);
      this.scene.add(this.notesGroup);
      this.rebuildClickables();
    }

    // Offerings on the stone.
    const offeringsSig = JSON.stringify(snapshot.offerings.slice(-24).map((o) => [o.id, o.item]));
    if (offeringsSig !== this.offeringsSig) {
      this.offeringsSig = offeringsSig;
      if (this.offeringsGroup) {
        this.scene.remove(this.offeringsGroup);
        disposeObject3D(this.offeringsGroup);
      }
      this.offeringsGroup = buildOfferingsGroup(snapshot.offerings);
      this.scene.add(this.offeringsGroup);
      this.rebuildClickables();
    }

    // Projects in the clearing.
    const palette = snapshot.creature?.palette ?? [];
    const projectsSig = JSON.stringify(
      snapshot.projects.map((p) => [p.id, p.kind, p.currentStage, p.status, p.title, p.intention, p.stages]),
    );
    if (projectsSig !== this.projectsSig) {
      this.projectsSig = projectsSig;
      if (this.projectsGroup) {
        this.scene.remove(this.projectsGroup);
        disposeObject3D(this.projectsGroup);
      }
      this.projectsGroup = buildProjectsGroup(snapshot.projects, palette);
      this.scene.add(this.projectsGroup);
    }

    // Atelier creations: glowing frames for web pieces, primitive sculptures for 3D objects.
    const creationsSig = JSON.stringify(
      snapshot.creations.map((creation) => [
        creation.id,
        creation.version,
        creation.kind,
        creation.title,
        creation.accent,
        creation.anchor,
        // spec is excluded: creation.version bumps on every content change.
      ]),
    );
    if (creationsSig !== this.creationsSig) {
      this.creationsSig = creationsSig;
      if (this.creationsGroup) {
        this.scene.remove(this.creationsGroup);
        disposeObject3D(this.creationsGroup);
        this.creationsGroup = null;
        this.creationAnimate = null;
      }
      const built = buildCreationsGroup(snapshot.creations);
      this.creationsGroup = built.group;
      this.creationAnimate = built.animate;
      this.scene.add(this.creationsGroup);
      this.creationById.clear();
      for (const creation of snapshot.creations) this.creationById.set(creation.id, creation);
      if (this.aimDrag && !this.creationById.has(this.aimDrag.creationId)) this.cancelAimDrag();
      this.rebuildClickables();
    }
    // Keep toggle state fresh even when the geometry did not change.
    for (const creation of snapshot.creations) this.creationById.set(creation.id, creation);
    if (snapshot.entities) this.setEntities(snapshot.entities);

    // Shaped terrain, islands, underground caverns, and cosmos features.
    const wfSig = JSON.stringify([
      snapshot.worldFeatures ?? [],
      ws?.auroraColor ?? null,
      ws?.planetaryRing ?? false,
    ]);
    if (wfSig !== this.worldFeaturesSig) {
      this.worldFeaturesSig = wfSig;
      if (this.worldFeaturesGroup) {
        this.scene.remove(this.worldFeaturesGroup);
        disposeObject3D(this.worldFeaturesGroup);
        this.worldFeaturesGroup = null;
        this.worldFeaturesAnimate = null;
      }
      const built = buildWorldFeaturesGroup(snapshot.worldFeatures ?? [], ws);
      this.worldFeaturesGroup = built.group;
      this.worldFeaturesAnimate = built.animate;
      this.scene.add(this.worldFeaturesGroup);
    }

    // Companion creatures spawned by the PopPop
    const companions = snapshot.companions ?? [];
    const nextCompSig = JSON.stringify(
      companions.map((c) => [c.id, c.name, c.species, c.body, c.palette, c.outfit, c.homeX, c.homeZ]),
    );
    if (nextCompSig !== this.companionsSig) {
      this.companionsSig = nextCompSig;
      for (const entry of this.companionCreatures) {
        this.scene.remove(entry.creature.root);
        disposeObject3D(entry.creature.root);
      }
      this.companionCreatures = [];
      for (const comp of companions) {
        const companion = new Creature({
          id: comp.id,
          name: comp.name,
          species: comp.species,
          body: comp.body,
          palette: comp.palette,
          traits: ['friendly', 'loyal', 'alive'],
          longing: '',
          fear: '',
          favoritePlace: 'hollow',
          birthNote: '',
          outfit: comp.outfit,
          createdAt: comp.createdAt,
        });
        companion.root.userData = { kind: 'companion', id: comp.id };
        const startX = comp.live?.x ?? comp.homeX;
        const startZ = comp.live?.z ?? comp.homeZ;
        companion.root.position.set(startX, 0, startZ);
        this.scene.add(companion.root);
        this.companionCreatures.push({
          creature: companion,
          homeX: comp.homeX,
          homeZ: comp.homeZ,
          targetX: startX,
          targetZ: startZ,
          phase: comp.id * 1.45,
        });
      }
      this.rebuildClickables();
    }
    // Always sync each companion's server-authoritative errand target without rebuilding its mesh.
    for (const comp of companions) {
      const entry = this.companionCreatures.find((c) => c.creature.record.id === comp.id);
      if (entry && comp.live) {
        entry.targetX = comp.live.x;
        entry.targetZ = comp.live.z;
      }
    }

    // The latest painting lives on the easel.
    const latestArtifactId = snapshot.artifacts[0]?.id ?? null;
    if (latestArtifactId !== this.lastArtifactId) {
      this.lastArtifactId = latestArtifactId;
      const artifact = snapshot.artifacts[0];
      this.env.setEaselPainting(artifact ? artifact.imageUrl : null);
    }

    // The floating bubble: the latest thought, how it feels, and Zzz while it sleeps.
    // A thought older than a few minutes is not news, so it is not shown on page load.
    if (snapshot.lastThought) {
      const age = Date.now() - Date.parse(snapshot.lastThought.createdAt);
      this.creatureOverhead.showThought(
        snapshot.lastThought.id,
        snapshot.lastThought.body,
        this.elapsed,
        age < 5 * 60_000 ? 9 : 0,
      );
    }
    this.creatureOverhead.setFeeling(feelingEmoji(snapshot.mood, this.actType), this.actType === 'sleep');
    this.syncCompanionOverheads(companions.map((c) => c.id));
    if (snapshot.creature) this.detectMade(snapshot);

    // Inside the Hollow: shelves and walls that reflect the world, and the creature when it is home.
    if (snapshot.creature) this.home.setPalette(snapshot.creature.palette);
    this.home.setJournalCount(snapshot.journal.length);
    this.home.setKeepsakes(snapshot.offerings, (snapshot.home?.items ?? []).filter(i => i.spot === 'shelf'));
    this.home.setPainting(snapshot.artifacts[0]?.imageUrl ?? null);
    const homePlace = snapshot.act?.place ?? snapshot.place;
    const atHome = this.actType !== 'walk' && homePlace === 'hollow';
    this.home.setResident(atHome ? snapshot.creature : null, {
      abilities: snapshot.abilities,
      stage: snapshot.growth?.stage ?? null,
      act: this.actType,
    });

    // Rebuilt environment, creations and features may have brought new point lights.
    this.applyLightBudget();

    // Force a time recompute on the next frame if the timezone changed.
    this.hourAccumulator = 1;
  }

  /** Lights up whatever the creature just made, started, or finished. Existing things on first load are left alone. */
  private detectMade(snapshot: WorldSnapshot): void {
    const name = snapshot.creature?.name ?? 'It';
    const announce = this.madeReady;
    const accent = snapshot.creature?.palette[1] ?? '#f1c46b';

    for (const creation of snapshot.creations) {
      const previous = this.seenCreations.get(creation.id);
      if (announce && previous === undefined) {
        this.highlight(creationPosition(creation), `${name} made “${creation.title}”`, creation.accent || accent);
      } else if (announce && previous !== undefined && creation.version > previous) {
        this.highlight(creationPosition(creation), `${name} reworked “${creation.title}”`, creation.accent || accent);
      }
      this.seenCreations.set(creation.id, creation.version);
    }

    for (const feature of snapshot.worldFeatures ?? []) {
      if (announce && !this.seenFeatures.has(feature.id)) {
        const verb = FEATURE_VERBS[feature.kind] ?? 'changed the world';
        this.highlight(new THREE.Vector3(feature.x, feature.y, feature.z), `${name} ${verb}: ${feature.name}`, accent);
      }
      this.seenFeatures.add(feature.id);
    }

    for (const project of snapshot.projects) {
      const previous = this.seenProjects.get(project.id);
      const spot = PLACES[PROJECT_KINDS[project.kind]?.place ?? 'garden'].feature;
      const where = new THREE.Vector3(spot.x, 0, spot.z);
      if (announce && !previous && project.status === 'active') {
        this.highlight(where, `${name} started “${project.title}”`, accent);
      } else if (announce && previous && project.status === 'completed' && previous.status !== 'completed') {
        this.highlight(where, `${name} finished “${project.title}”`, accent);
      } else if (announce && previous && project.currentStage > previous.stage) {
        this.highlight(where, `${name} worked on “${project.title}”`, accent);
      }
      this.seenProjects.set(project.id, { stage: project.currentStage, status: project.status });
    }

    const newest = snapshot.artifacts[0];
    if (newest && newest.id > this.seenArtifactId) {
      if (announce) {
        const easel = PLACES.workshop.feature;
        this.highlight(new THREE.Vector3(easel.x, 0, easel.z), `${name} painted “${newest.title}”`, accent);
      }
      this.seenArtifactId = newest.id;
    }

    this.madeReady = true;
  }

  private highlight(position: THREE.Vector3, text: string, color: string): void {
    if (this.gazeMode !== null) return;
    if (Math.abs(position.y) < 4) this.env.triggerPulseAt(position.x, position.z, color);
    this.highlights.push(new MadeHighlight(this.overheadLayer, this.scene, position, text, color));
    // Keep a burst of edits from stacking up a wall of labels.
    while (this.highlights.length > 4) this.highlights.shift()?.dispose();
  }

  private syncCompanionOverheads(ids: number[]): void {
    const keep = new Set(ids);
    for (const [id, overhead] of this.companionOverheads) {
      if (!keep.has(id)) {
        overhead.dispose();
        this.companionOverheads.delete(id);
      }
    }
    for (const id of ids) {
      if (!this.companionOverheads.has(id)) {
        this.companionOverheads.set(id, new CompanionOverhead(this.overheadLayer, id, this.elapsed));
      }
    }
  }

  /** Steps through the Hollow's door into the room inside. */
  enterHome(): void {
    if (this.inside || this.gazeMode !== null) return;
    this.inside = true;
    this.cameraFly = null;
    this.outsideView = { camera: this.camera.position.clone(), target: this.controls.target.clone() };
    this.home.setVisible(true);
    this.applyLightBudget();
    this.camera.position.copy(HOME_ORIGIN).add(HOME_CAMERA);
    this.controls.target.copy(HOME_ORIGIN).add(HOME_TARGET);
    this.setControlLimits(true);
    this.blink();
    this.callbacks.onHomeChange?.(true);
  }

  /** Steps back out into the clearing, where the visitor was standing before. */
  leaveHome(): void {
    if (!this.inside) return;
    this.inside = false;
    this.home.setVisible(false);
    this.applyLightBudget();
    const hollow = PLACES.hollow.feature;
    this.camera.position.copy(this.outsideView?.camera ?? new THREE.Vector3(hollow.x + 6, 6, hollow.z + 9));
    this.controls.target.copy(this.outsideView?.target ?? new THREE.Vector3(hollow.x, 1, hollow.z));
    this.outsideView = null;
    this.setControlLimits(false);
    this.blink();
    this.callbacks.onHomeChange?.(false);
  }

  private setControlLimits(inside: boolean): void {
    this.controls.minDistance = inside ? 1.2 : 8;
    this.controls.maxDistance = inside ? 4.2 : 120;
    this.controls.minPolarAngle = inside ? 0.9 : 0.12;
    this.controls.maxPolarAngle = inside ? 1.65 : Math.PI * 0.88;
    this.controls.enablePan = !inside;
    // A wider lens indoors so the whole little room fits, as a real room photo would.
    this.camera.fov = inside ? 72 : 42;
    this.camera.updateProjectionMatrix();
    this.controls.update();
  }

  /** A quick fade from dark, so stepping through the door reads as a cut rather than a glitch. */
  private blink(): void {
    this.fadeEl.classList.remove('blink');
    void this.fadeEl.offsetWidth;
    this.fadeEl.classList.add('blink');
  }

  setFollow(follow: boolean): void {
    this.follow = follow;
  }

  setCameraMode(mode: CameraMode): void {
    if (this.gazeMode !== null || this.dreamWorld.isOpen() || this.inside) return;
    if (mode === this.cameraMode) return;
    this.cameraMode = mode;
    this.keysDown.clear();
    this.walkDragLast = null;
    if (mode === 'walk') {
      this.savedOrbitCam = {
        pos: this.camera.position.clone(),
        target: this.controls.target.clone(),
      };
      this.controls.enabled = false;
      this.cameraFly = null;
      // Place explorer on the open flat meadow toward the clearing center, facing the resident cleanly
      const cx = this.current.x;
      const cz = this.current.z;
      const toCenterLen = Math.hypot(cx, cz);
      const dirX = toCenterLen > 0.5 ? -cx / toCenterLen : 0;
      const dirZ = toCenterLen > 0.5 ? -cz / toCenterLen : 1;
      let wx = cx + dirX * 4.4;
      let wz = cz + dirZ * 4.4;
      // Nudge clear of the pond if needed
      const pond = PLACES.pond.feature;
      if (Math.hypot(wx - pond.x, wz - pond.z) < 4.0) {
        wx = 0;
        wz = 3.2;
      }
      this.walkPos.set(wx, 1.52, wz);
      this.walkYaw = Math.atan2(-(cx - this.walkPos.x), -(cz - this.walkPos.z));
      this.walkPitch = -0.05;
      this.camera.fov = 58;
      this.camera.updateProjectionMatrix();
      this.applyWalkCamera();
    } else {
      this.controls.enabled = true;
      this.camera.fov = 42;
      this.camera.updateProjectionMatrix();
      if (this.savedOrbitCam) {
        this.camera.position.copy(this.savedOrbitCam.pos);
        this.controls.target.copy(this.savedOrbitCam.target);
        this.savedOrbitCam = null;
      }
      this.controls.update();
    }
    this.emitMinimap();
  }

  whistle(): void {
    if (this.dreamWorld.isOpen()) return;
    clearingAudio.playChime(5, false);
    const px = this.cameraMode === 'walk' ? this.walkPos.x : this.current.x;
    const pz = this.cameraMode === 'walk' ? this.walkPos.z : this.current.z;
    this.env.triggerPulseAt(px, pz, '#f4cf7a');
    if (this.creature) {
      this.creature.triggerWave();
      if (this.cameraMode === 'walk') {
        this.facing = Math.atan2(this.walkPos.x - this.current.x, this.walkPos.z - this.current.z);
      }
    }
    this.callbacks.onWhistle?.();
  }

  private applyWalkCamera(): void {
    const euler = new THREE.Euler(this.walkPitch, this.walkYaw, 0, 'YXZ');
    this.camera.position.copy(this.walkPos);
    this.camera.quaternion.setFromEuler(euler);
  }

  private emitMinimap(): void {
    const orbit = this.cameraMode !== 'walk';
    this.callbacks.onMinimapUpdate?.({
      mode: this.cameraMode,
      playerX: orbit ? this.controls.target.x : this.walkPos.x,
      playerZ: orbit ? this.controls.target.z : this.walkPos.z,
      playerYaw: orbit
        ? Math.atan2(this.camera.position.x - this.controls.target.x, this.camera.position.z - this.controls.target.z)
        : this.walkYaw,
      creatureX: this.current.x,
      creatureZ: this.current.z,
      creatureName: this.creature?.record.name ?? 'PopPop',
      companions: this.companionCreatures.map((c) => ({
        x: c.creature.root.position.x,
        z: c.creature.root.position.z,
        name: c.creature.record.name,
      })),
      landRadius: this.walkLandRadius,
    });
  }
  setVisualOptions(gentleMotion: boolean, flashes: boolean): void {
    this.gentleMotion = gentleMotion;
    this.flashes = flashes;
    this.controls.enableDamping = !gentleMotion;
    this.env.setGentleMotion(gentleMotion);
  }

  setViewPreset(preset: 'clearing' | 'underground' | 'cosmos' | 'wide'): void {
    if (this.gazeMode !== null) return;
    this.leaveHome();
    if (preset === 'clearing') {
      this.cameraFly = {
        camPos: new THREE.Vector3(2.2, 14.2, 25.4),
        target: new THREE.Vector3(2.2, 1.3, 0.4),
        t: 0,
      };
    } else if (preset === 'underground') {
      this.cameraFly = {
        camPos: new THREE.Vector3(14, -7.5, 22),
        target: new THREE.Vector3(0, -6.5, 0),
        t: 0,
      };
    } else if (preset === 'cosmos') {
      this.cameraFly = {
        camPos: new THREE.Vector3(10, 8, 38),
        target: new THREE.Vector3(0, 26, -24),
        t: 0,
      };
    } else {
      this.cameraFly = {
        camPos: new THREE.Vector3(24, 34, 48),
        target: new THREE.Vector3(0, 2, 0),
        t: 0,
      };
    }
  }

  focusPoint(x: number, y: number, z: number): void {
    if (this.gazeMode !== null) return;
    this.leaveHome();
    const target = new THREE.Vector3(x, y, z);
    const camPos =
      y > 12
        ? new THREE.Vector3(x * 0.45, Math.max(4, y * 0.45), z * 0.45 + 22)
        : new THREE.Vector3(x + 12, y + 7.5, z + 15);
    this.cameraFly = { camPos, target, t: 0 };
  }

  triggerNudge(kind: NudgeKind, event?: NudgeEvent): void {
    this.env.triggerNudge(kind);
    if (kind === 'whistle') {
      this.creature?.triggerWave();
      this.env.triggerPulseAt(this.current.x, this.current.z, '#f4cf7a');
    }
    if (kind === 'ripple') this.env.leapPond(event ? Date.parse(event.createdAt) : Date.now() + this.serverClockOffset,
      event ? `nudge:${event.id}` : `local:${Date.now()}`, event?.pondSpecies);
  }

  setVisitors(wisps: VisitorWisp[]): void {
    this.visitorWisps.sync(wisps);
    this.applyLightBudget();
  }

  triggerVisitorWaveAt(x: number, z: number): void {
    this.env.triggerPulseAt(x, z, '#9ee6f5');
  }

  triggerHatchPulse(): void {
    this.env.triggerHatchPulse();
  }

  /** Used by the headless screenshot pipeline. In gaze mode the camera is fixed and the UI is hidden. */
  setGazeMode(mode: GazeMode | null): void {
    if (mode !== null) this.leaveHome();
    this.gazeMode = mode;
    // Headless software-GL captures: shadow-map rendering every frame is the main cost.
    // Drop shadows + pixel ratio while a gaze capture is active; restore on exit.
    this.sunLight.castShadow = mode === null;
    this.renderer.setPixelRatio(mode === null ? this.basePixelRatio : 0.75);
    this.overheadLayer.setHidden(mode !== null);
    this.controls.enabled = mode === null;
    if (mode === 'wide') {
      this.camera.position.set(2.2, 14.2, 25.4);
      this.controls.target.set(2.2, 1.3, 0.4);
      this.controls.update();
    }
  }

  setTargetPosition(position: Vec2 | null): void {
    if (!position) return;
    if (!this.target) {
      this.target = { x: position.x, z: position.z };
      this.current = { x: position.x, z: position.z };
    } else {
      this.target = { x: position.x, z: position.z };
    }
    if (Math.hypot(this.current.x - position.x, this.current.z - position.z) > 16) {
      this.current = { x: position.x, z: position.z };
    }
  }

  // -------------------------------------------------------------------------
  // frame loop

  private applyTimeStyle(): void {
    this.timeStyle = computeTimeStyle(this.landscape?.bodies.solarHour ?? this.hour, this.weather);
    const style = this.timeStyle;
    const sky = this.landscape;
    if (sky) {
      const cloud = sky.weather.cloudCover;
      style.top.lerp(this.cloudTopTint, cloud * 0.3);
      style.bottom.lerp(this.cloudBottomTint, cloud * 0.2);
      const body = sky.bodies.sun.altitude > 0 ? sky.bodies.sun : sky.bodies.moon;
      this.sunLight.position.set(body.dir.x * 32, Math.max(1, body.dir.y * 32), body.dir.z * 32);
      if (sky.bodies.sun.altitude <= 0) style.lightIntensity = sky.bodies.moon.altitude > 0 ? 0.2 + sky.bodies.moonIllumination * 0.55 : 0;
      style.lightIntensity *= 1 - cloud * 0.32;
      this.env.applyLandscape(sky);
    }
    this.hemi.color.copy(style.top).lerp(this.tmpWhite, 0.52);
    this.hemi.groundColor.copy(style.bottom).lerp(this.tmpGround, 0.48);
    this.hemi.intensity = 0.42 + style.ambient * 1.18;
    this.sunLight.color.copy(style.light);
    this.sunLight.intensity = style.lightIntensity * 0.88;
    this.fillLight.intensity = 0.24 + style.ambient * 0.42;
    if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.color.copy(style.bottom).lerp(this.tmpFog, 0.35);
      this.scene.fog.near = 38 - (sky?.mist ?? 0) * 20;
      this.scene.fog.far = 120 - (sky?.mist ?? 0) * 35;
    }
  }

  private loop = (): void => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    this.timer.update();
    const dt = Math.min(0.06, this.timer.getDelta());
    this.elapsed += dt;

    this.hourAccumulator += dt;
    if (this.hourAccumulator >= 1) {
      this.hourAccumulator = 0;
      const now = Date.now() + this.serverClockOffset;
      this.landscape = this.landscapeContext ? computeSky(this.landscapeContext, now) : null;
      this.hour = this.landscape?.localHour ?? localHourFloat(new Date(now), this.timezone);
      if (this.landscape) this.weather = legacyWeather(this.landscape.weather.condition);
      if (this.landscape) this.env.setPondSpecies(pondSpeciesForSky(this.landscape));
      this.applyTimeStyle();
    }
    const style = this.timeStyle;
    const worldNow = Date.now() + this.serverClockOffset;
    const flash = this.flashes && !this.gentleMotion && this.landscape?.weather.condition === 'storm' ? lightningAt(this.landscapeContext?.seed ?? 0, worldNow, this.landscape.weather.intensity) : 0;
    this.fillLight.intensity = 0.24 + style.ambient * 0.42 + flash * 0.7;
    this.renderer.toneMappingExposure = 1.08 + style.night * 0.14;
    for (const cs of this.cloudShadows) {
      cs.mesh.position.x = (((cs.mesh.position.x + dt * cs.speed) + 22) % 44) - 22;
      cs.mesh.position.z = cs.baseZ + Math.sin(this.elapsed * 0.12 + cs.speed) * 1.2;
      (cs.mesh.material as THREE.MeshBasicMaterial).opacity = this.dreamWorld.isOpen() ? 0 : Math.max(0, 0.07 * (1 - style.night));
    }
    this.sky.update(style, this.hour, this.weather, this.elapsed, dt, this.landscape);
    this.env.update(this.elapsed, style.night, this.weather, dt, worldNow);
    this.waterParts.update(worldNow, this.gentleMotion);
    this.homeDecor.update(worldNow, style.night, this.landscape?.weather.windStrength ?? 0.2, this.gentleMotion);
    const sighting = this.env.pondSighting(worldNow);
    if (sighting && sighting.key !== this.lastPondSighting && document.visibilityState === 'visible') {
      const point = objectInView(sighting.fish, this.camera);
      const rect = this.renderer.domElement.getBoundingClientRect();
      if (point && lineOfSightClear(sighting.fish, this.camera, [this.env.root], this.sightingRaycaster) && document.elementFromPoint(rect.left + (point.x + 1) * rect.width / 2, rect.top + (1 - point.y) * rect.height / 2) === this.renderer.domElement) {
        this.lastPondSighting = sighting.key;
        this.callbacks.onPondSighting?.(sighting.key);
      }
    }
    this.creationAnimate?.(this.elapsed, dt);
    this.worldFeaturesAnimate?.(this.elapsed, dt);
    this.home.update(this.elapsed, dt, style.night);

    if (this.target && this.creature) {
      const dx = this.target.x - this.current.x;
      const dz = this.target.z - this.current.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.002) {
        const factor = Math.min(1, dt * 5.5);
        const stepX = dx * factor;
        const stepZ = dz * factor;
        this.current.x += stepX;
        this.current.z += stepZ;
        if (Math.hypot(stepX, stepZ) > 0.0006) {
          const targetFacing = Math.atan2(stepX, stepZ);
          let diff = ((targetFacing - this.facing + Math.PI) % (Math.PI * 2)) - Math.PI;
          if (diff < -Math.PI) diff += Math.PI * 2;
          this.facing += diff * Math.min(1, dt * 7);
        }
      }
      this.creature.root.position.set(this.current.x, 0, this.current.z);
      if (this.actType === 'fish') {
        const pond = PLACES.pond.feature;
        this.facing = Math.atan2(pond.x - this.current.x, pond.z - this.current.z);
      }
      this.creature.root.rotation.y = this.facing;
    }
    if (this.creature) {
      if (this.cameraMode === 'walk') {
        this.creature.setLookTarget(this.walkPos);
      } else if (this.guestCreature) {
        this.creature.setLookTarget(this.guestCreature.root.position);
      } else {
        this.creature.setLookTarget(null);
      }
      this.creature.update(this.elapsed, dt, worldNow);
    }
    if (this.creationPopId !== null && this.creationsGroup) {
      this.creationPopT = Math.min(1, this.creationPopT + dt * 1.8);
      const popScale = 1 + Math.sin(this.creationPopT * Math.PI) * 0.16;
      for (const child of this.creationsGroup.children) {
        if (child.userData?.kind === 'creation' && child.userData?.id === this.creationPopId) {
          child.scale.setScalar(popScale);
        }
      }
      if (this.creationPopT >= 1) this.creationPopId = null;
    }
    // Playable creations: toggle dimming, recoil/hit reactions, projectiles, bursts and flashes.
    if (this.creationsGroup) {
      const childrenById = new Map<number, THREE.Object3D>();
      for (const child of this.creationsGroup.children) {
        if (child.userData?.kind === 'creation' && typeof child.userData.id === 'number') {
          childrenById.set(child.userData.id as number, child);
        }
      }
      for (const creation of this.creationById.values()) {
        const toggle = (creation.traits ?? []).find((trait) => trait.type === 'toggle');
        if (!toggle || toggle.type !== 'toggle') continue;
        const child = childrenById.get(creation.id);
        if (!child) continue;
        const on = creation.state?.on !== false;
        const factor = on ? 1 : 0.04;
        child.traverse((obj) => {
          const light = obj as THREE.PointLight;
          if (light.isPointLight) {
            const base = typeof light.userData?.baseIntensity === 'number' ? light.userData.baseIntensity : light.intensity;
            light.userData.baseIntensity = base;
            light.intensity = base * factor;
          }
          const mesh = obj as THREE.Mesh;
          if (mesh.isMesh) {
            const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            for (const material of materials) {
              const std = material as THREE.MeshStandardMaterial;
              const base = typeof obj.userData?.baseEmissive === 'number' ? obj.userData.baseEmissive : 0;
              if (std.emissive && base > 0) std.emissiveIntensity = base * factor;
            }
          }
        });
      }
      for (const [id, reaction] of [...this.creationReactions]) {
        const child = childrenById.get(id);
        reaction.t += dt;
        const p = Math.min(1, reaction.t / reaction.duration);
        if (!child || p >= 1) {
          if (child) {
            child.rotation.x = 0;
            child.rotation.z = 0;
            if (reaction.kind === 'fire' && this.creationPopId !== id) child.scale.setScalar(1);
          }
          this.creationReactions.delete(id);
          continue;
        }
        if (reaction.kind === 'fire') {
          const squash = Math.sin(p * Math.PI);
          child.scale.set(1 + squash * 0.1, 1 - squash * 0.14, 1 + squash * 0.1);
          child.rotation.x = -squash * 0.12;
        } else if (reaction.reaction === 'topple') {
          child.rotation.x = Math.sin(p * Math.PI) * -0.62;
          child.rotation.z = Math.sin(p * Math.PI * 2) * 0.08;
        } else {
          const decay = 1 - p;
          child.rotation.z = Math.sin(reaction.t * 30) * 0.14 * decay;
          child.rotation.x = Math.cos(reaction.t * 24) * 0.07 * decay;
        }
      }
    }
    for (const [id, entry] of this.entityMeshes) {
      void id;
      entry.mesh.position.lerp(entry.target, Math.min(1, dt * 20));
    }
    for (let i = this.burstParticles.length - 1; i >= 0; i -= 1) {
      const particle = this.burstParticles[i];
      particle.life -= dt;
      if (particle.life <= 0) {
        this.scene.remove(particle.mesh);
        particle.mesh.geometry.dispose();
        (particle.mesh.material as THREE.Material).dispose();
        this.burstParticles.splice(i, 1);
        continue;
      }
      particle.vy -= 6.5 * dt;
      particle.mesh.position.x += particle.vx * dt;
      particle.mesh.position.y += particle.vy * dt;
      particle.mesh.position.z += particle.vz * dt;
      if (particle.mesh.position.y < 0.05) {
        particle.mesh.position.y = 0.05;
        particle.vy = Math.abs(particle.vy) * 0.3;
        particle.vx *= 0.6;
        particle.vz *= 0.6;
      }
      particle.mesh.rotation.x += dt * 5;
      particle.mesh.rotation.y += dt * 3;
      (particle.mesh.material as THREE.MeshBasicMaterial).opacity = Math.min(1, particle.life / particle.maxLife);
    }
    for (let i = this.liveGlows.length - 1; i >= 0; i -= 1) {
      const entry = this.liveGlows[i];
      entry.life -= dt;
      if (entry.life <= 0) {
        disposeGlowSprite(entry.sprite);
        this.liveGlows.splice(i, 1);
        continue;
      }
      const t = entry.life / entry.maxLife;
      entry.sprite.material.opacity = entry.opacity * t;
      entry.sprite.scale.setScalar(entry.size * (1 + (1 - t) * 0.35));
    }
    this.guestCreature?.update(this.elapsed, dt);
    if (this.dreamWorld.isOpen()) {
      this.dreamWorld.update(this.elapsed, dt);
      clearingAudio.updateAtmosphere({ night: true, raining: false, windStrength: 0.1, inDream: true });
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
      this.signalReady();
      return;
    }
    this.petMesh.update(this.elapsed, dt);
    this.pondLanterns.update(this.elapsed);
    this.wildlife.update(this.elapsed, dt, style.night, this.weather === 'rain');
    this.echoesMesh.update(this.elapsed, style.night);
    this.visitorWisps.update(this.elapsed, dt);
    clearingAudio.updateAtmosphere({
      night: style.night > 0.45,
      raining: this.weather === 'rain',
      windStrength: this.landscape?.weather.windStrength ?? 0.2,
      inDream: false,
    });
    if (this.dreamBubble.visible && this.creature) {
      this.dreamBubble.position.set(
        this.current.x + Math.sin(this.elapsed * 0.9) * 0.14,
        1.75 + Math.sin(this.elapsed * 1.8) * 0.12,
        this.current.z,
      );
      this.dreamBubble.rotation.y = this.elapsed * 0.6;
    }
    if (this.earTwitchTimer > 0 && this.creature) {
      this.earTwitchTimer = Math.max(0, this.earTwitchTimer - dt);
      this.creature.root.position.y = Math.sin(this.earTwitchTimer * Math.PI * 6) * 0.04;
    } else if (this.creature) {
      this.creature.root.position.y = 0;
    }
    if (this.answeringStar.visible) {
      const pulse = 0.85 + Math.sin(this.elapsed * 2.8) * 0.25;
      this.answeringStar.scale.setScalar(pulse);
      this.answeringStar.rotation.y += dt * 0.9;
    }
    for (const entry of this.companionCreatures) {
      const pos = entry.creature.root.position;
      const dx = entry.targetX - pos.x;
      const dz = entry.targetZ - pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.05) {
        const step = Math.min(dist, dt * 1.15);
        pos.x += (dx / dist) * step;
        pos.z += (dz / dist) * step;
        entry.creature.root.rotation.y = Math.atan2(dx, dz);
      }
      entry.creature.update(this.elapsed + entry.phase, dt);
    }

    if (this.cameraMode === 'walk' && !this.inside && this.gazeMode === null) {
      const speed = 5.4 * dt;
      const forward = this.walkForward.set(-Math.sin(this.walkYaw), 0, -Math.cos(this.walkYaw));
      const right = this.walkRight.set(Math.cos(this.walkYaw), 0, -Math.sin(this.walkYaw));
      const move = this.walkMove.set(0, 0, 0);
      if (this.keysDown.has('w') || this.keysDown.has('arrowup')) move.add(forward);
      if (this.keysDown.has('s') || this.keysDown.has('arrowdown')) move.sub(forward);
      if (this.keysDown.has('d')) move.add(right);
      if (this.keysDown.has('a')) move.sub(right);
      if (this.keysDown.has('arrowleft')) this.walkYaw += 1.9 * dt;
      if (this.keysDown.has('arrowright')) this.walkYaw -= 1.9 * dt;
      if (this.touchMove) {
        move.addScaledVector(forward, -this.touchMove.y);
        move.addScaledVector(right, this.touchMove.x);
        if (Math.abs(this.touchMove.x) > 0.55) this.walkYaw -= this.touchMove.x * 1.6 * dt;
      }
      if (move.lengthSq() > 0.0001) {
        move.normalize().multiplyScalar(speed);
        const nx = this.walkPos.x + move.x;
        const nz = this.walkPos.z + move.z;
        const maxR = Math.max(8, this.walkLandRadius - 1.15);
        const pond = PLACES.pond.feature;
        const inPond = Math.hypot(nx - pond.x, nz - pond.z) < 3.4;
        if (!inPond) {
          const r = Math.hypot(nx, nz);
          if (r <= maxR) {
            this.walkPos.x = nx;
            this.walkPos.z = nz;
          } else {
            this.walkPos.x = (nx / r) * maxR;
            this.walkPos.z = (nz / r) * maxR;
          }
        }
        // Subtle walking head-bob
        this.walkPos.y = 1.52 + Math.sin(this.elapsed * 9.5) * 0.04;
      } else {
        this.walkPos.y += (1.52 - this.walkPos.y) * Math.min(1, dt * 8);
      }
      this.applyWalkCamera();
    } else if (this.gazeMode === 'creature' && this.creature) {
      this.tmpVecA.set(this.current.x, 1.1, this.current.z);
      this.tmpVecB.set(this.current.x + 1.25, 5.2, this.current.z + 9.7);
      const settle = Math.min(1, dt * 2.6);
      this.controls.target.lerp(this.tmpVecA, settle);
      this.camera.position.lerp(this.tmpVecB, settle);
    } else if (this.gazeMode === null && this.cameraFly) {
      this.cameraFly.t += dt;
      const lerpAmt = Math.min(1, dt * 4.5);
      this.controls.target.lerp(this.cameraFly.target, lerpAmt);
      this.camera.position.lerp(this.cameraFly.camPos, lerpAmt);
      if (
        this.cameraFly.t > 1.35 ||
        (this.camera.position.distanceTo(this.cameraFly.camPos) < 0.25 &&
          this.controls.target.distanceTo(this.cameraFly.target) < 0.2)
      ) {
        this.cameraFly = null;
      }
    } else if (this.gazeMode === null && this.follow && this.creature && !this.inside) {
      this.tmpVecA.set(this.current.x, 1.0, this.current.z);
      this.tmpVecB.copy(this.tmpVecA).sub(this.controls.target).multiplyScalar(Math.min(1, dt * 2.4));
      this.controls.target.add(this.tmpVecB);
      this.camera.position.add(this.tmpVecB);
    }
    if (this.cameraMode !== 'walk') this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this.signalReady();
    this.updateAdaptiveQuality(dt);
    this.updateOverheads(dt);
    this.minimapAcc += dt;
    if (this.minimapAcc >= 0.12) {
      this.minimapAcc = 0;
      this.emitMinimap();
    }
  };

  private signalReady(): void {
    if (this.readySignalled) return;
    this.readySignalled = true;
    this.callbacks.onReady?.();
  }

  /** Steps pixel ratio / shadow resolution down on slow frames, back up when headroom returns. */
  private updateAdaptiveQuality(dt: number): void {
    if (this.gazeMode !== null) return;
    this.frameEmaMs = this.frameEmaMs * 0.95 + dt * 1000 * 0.05;
    this.qualityFrames += 1;
    if (this.qualityFrames < 90) return;
    this.qualityFrames = 0;
    const ratios = [
      this.basePixelRatio,
      Math.min(this.basePixelRatio, 1.5),
      Math.min(this.basePixelRatio, 1.25),
      1,
      0.75,
    ];
    const shadows = [this.baseShadowSize, Math.min(this.baseShadowSize, 1024), 1024, 512, 0];
    const now = performance.now();
    let next = this.qualityTier;
    if (this.frameEmaMs > 26 && next < ratios.length - 1) {
      this.slowWindows += 1;
      if (this.slowWindows >= 2) next += 1;
    } else if (this.frameEmaMs < 12.5 && next > 0) {
      this.slowWindows = 0;
      next -= 1;
    } else {
      this.slowWindows = 0;
    }
    if (next === this.qualityTier) return;
    // Don't oscillate between tiers: at most one change every 8 seconds.
    if (this.lastQualityChangeAt > 0 && now - this.lastQualityChangeAt < 8000) return;
    this.qualityTier = next;
    this.lastQualityChangeAt = now;
    this.slowWindows = 0;
    this.renderer.setPixelRatio(ratios[next]);
    const size = shadows[next];
    const shadowsOn = size > 0;
    if (this.renderer.shadowMap.enabled !== shadowsOn) {
      this.renderer.shadowMap.enabled = shadowsOn;
      this.sunLight.castShadow = shadowsOn;
      this.scene.traverse((object) => {
        const material = (object as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
        if (!material) return;
        for (const m of Array.isArray(material) ? material : [material]) m.needsUpdate = true;
      });
    }
    if (shadowsOn && this.sunLight.shadow.mapSize.x !== size) {
      this.sunLight.shadow.mapSize.set(size, size);
      if (this.sunLight.shadow.map) {
        this.sunLight.shadow.map.dispose();
        this.sunLight.shadow.map = null;
      }
    }
  }

  private updateOverheads(dt: number): void {
    for (let i = this.highlights.length - 1; i >= 0; i -= 1) {
      const highlight = this.highlights[i];
      if (!highlight.update(dt)) {
        highlight.dispose();
        this.highlights.splice(i, 1);
        continue;
      }
      highlight.label.style.display = this.inside ? 'none' : '';
      if (!this.inside) this.overheadLayer.place(highlight.label, highlight.position, this.camera, this.viewWidth, this.viewHeight);
    }
    if (this.gazeMode !== null) return;

    // Outside, the bubble follows the creature; inside, it follows the creature only when it is home.
    const anchored = this.inside
      ? this.home.residentHead(this.headPoint)
      : Boolean(this.creature?.headWorldPosition(this.headPoint));
    this.creatureOverhead.setVisible(anchored);
    if (anchored) {
      this.creatureOverhead.update(this.elapsed, this.actType === 'think');
      this.overheadLayer.place(this.creatureOverhead.element, this.headPoint, this.camera, this.viewWidth, this.viewHeight);
    }

    this.companionCreatures.forEach((entry) => {
      const overhead = this.companionOverheads.get(entry.creature.record.id);
      if (!overhead) return;
      overhead.element.style.display = this.inside ? 'none' : '';
      if (this.inside) return;
      overhead.update(this.elapsed);
      entry.creature.headWorldPosition(this.headPoint);
      this.overheadLayer.place(overhead.element, this.headPoint, this.camera, this.viewWidth, this.viewHeight);
    });
  }

  private resize(): void {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(width, height, false);
    this.viewWidth = width;
    this.viewHeight = height;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.overheadLayer.invalidate();
  }

  // -------------------------------------------------------------------------
  // picking

  /**
   * Caps the point lights three.js will compile into shaders. Only lights that would actually
   * render count (hidden home/dream groups are skipped); lights this budget hid earlier are
   * reconsidered so a rebuild that drops strong lights lets weaker ones back on.
   */
  private applyLightBudget(): void {
    const lights: THREE.PointLight[] = [];
    const visit = (obj: THREE.Object3D): void => {
      const light = obj as THREE.PointLight;
      if (light.isPointLight) {
        if (light.visible || light.userData.lightBudgetHidden === true) lights.push(light);
        return;
      }
      if (!obj.visible) return;
      for (const child of obj.children) visit(child);
    };
    visit(this.scene);
    const kept = new Set(selectVisibleLights(lights, this.pointLightBudget));
    for (const light of lights) light.userData.lightBudgetHidden = !kept.has(light);
  }

  private rebuildClickables(): void {
    const list: THREE.Object3D[] = [
      this.env.benchGroup,
      this.env.hatchPodGroup,
      this.env.hollowGroup,
      this.env.pondGroup,
      this.petMesh.root,
      this.dreamBubble,
    ];
    if (this.creature) list.push(this.creature.root);
    if (this.guestCreature) list.push(this.guestCreature.root);
    for (const entry of this.companionCreatures) list.push(entry.creature.root);
    if (this.notesGroup) list.push(this.notesGroup);
    if (this.offeringsGroup) list.push(this.offeringsGroup);
    if (this.creationsGroup) list.push(this.creationsGroup);
    this.clickables = list;
  }

  private findInteractive(object: THREE.Object3D | null): { kind: string; id: number } | null {
    let cursor: THREE.Object3D | null = object;
    while (cursor) {
      const data = cursor.userData as { kind?: unknown; id?: unknown };
      if (
        (data.kind === 'note' ||
          data.kind === 'offering' ||
          data.kind === 'creation' ||
          data.kind === 'bench' ||
          data.kind === 'pond' ||
          data.kind === 'creature' ||
          data.kind === 'guest' ||
          data.kind === 'companion' ||
          data.kind === 'hatch_pod' ||
          data.kind === 'dream_bubble' ||
          data.kind === 'pet' ||
          data.kind === 'home') &&
        typeof data.id === 'number'
      ) {
        return { kind: data.kind, id: data.id };
      }
      cursor = cursor.parent;
    }
    return null;
  }

  /** Inside the Hollow only the room counts; rays would otherwise reach the clearing far above. */
  private currentClickables(): THREE.Object3D[] {
    return this.inside ? [this.home.group] : this.clickables;
  }

  setActiveDream(dream: DreamScene | null): void {
    if (dream) {
      if (!this.dreamWorld.isOpen()) {
        this.savedCamForDream = {
          pos: this.camera.position.clone(),
          target: this.controls.target.clone(),
          fog: this.scene.fog,
        };
      }
      this.scene.fog = null;
      this.dreamWorld.enter(dream, this.creature?.record ?? null);
      this.dreamBubble.visible = false;
      this.creatureOverhead.setVisible(false);
      this.controls.target.set(0, 61.4, 0);
      this.camera.position.set(0, 64.5, 13.8);
      this.controls.update();
    } else if (this.dreamWorld.isOpen()) {
      this.dreamWorld.exit();
      if (this.savedCamForDream) {
        this.camera.position.copy(this.savedCamForDream.pos);
        this.controls.target.copy(this.savedCamForDream.target);
        this.scene.fog = this.savedCamForDream.fog;
        this.savedCamForDream = null;
      }
      this.controls.update();
    }
    this.applyLightBudget();
  }

  ringDreamChime(): void {
    if (!this.dreamWorld.isOpen()) return;
    const count = this.dreamWorld.triggerDreamChime((Math.random() - 0.5) * 4.4, 0.75, (Math.random() - 0.5) * 4.4);
    clearingAudio.playChime(undefined, true);
    this.callbacks.onDreamChime?.(count);
  }

  triggerSleepEarTwitch(): void {
    this.earTwitchTimer = 0.45;
  }

  private pickAt(clientX: number, clientY: number): void {
    if (this.dreamWorld.isOpen()) {
      const rect = this.renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1,
      );
      this.raycaster.setFromCamera(ndc, this.camera);
      const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -60.2);
      const hitPt = new THREE.Vector3();
      const hit = this.raycaster.ray.intersectPlane(plane, hitPt);
      const lx = hit ? hitPt.x : (Math.random() - 0.5) * 3.2;
      const lz = hit ? hitPt.z : (Math.random() - 0.5) * 3.2;
      const count = this.dreamWorld.triggerDreamChime(lx, 0.65, lz);
      clearingAudio.playChime(undefined, true);
      this.callbacks.onDreamChime?.(count);
      return;
    }
    if (this.spawnPicking) {
      const rect = this.renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1,
      );
      this.raycaster.setFromCamera(ndc, this.camera);
      const hitPt = new THREE.Vector3();
      if (this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hitPt)) {
        this.callbacks.onSpawnPoint?.({ x: hitPt.x, z: hitPt.z });
      }
      return;
    }
    const clickables = this.currentClickables();
    if (clickables.length === 0) return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    const hits = this.raycaster.intersectObjects(clickables, true);
    for (const hit of hits) {
      const interactive = this.findInteractive(hit.object);
      if (!interactive) continue;
      if (interactive.kind === 'note') this.callbacks.onSelectNote(interactive.id);
      else if (interactive.kind === 'offering') this.callbacks.onSelectOffering(interactive.id);
      else if (interactive.kind === 'creation') {
        this.creationPopId = interactive.id;
        this.creationPopT = 0;
        this.callbacks.onSelectCreation(interactive.id);
      }
      else if (interactive.kind === 'bench') this.callbacks.onSelectBench?.();
      else if (interactive.kind === 'home') this.enterHome();
      else if (interactive.kind === 'pond') {
        clearingAudio.playPondPlop();
        this.triggerSleepEarTwitch();
        this.callbacks.onSelectPond?.();
      }
      else if (interactive.kind === 'dream_bubble') {
        clearingAudio.playChime(4, true);
        this.callbacks.onSelectDreamBubble?.();
      }
      else if (interactive.kind === 'pet') {
        this.petMesh.playRibbonReaction();
        clearingAudio.playKiteSqueak();
        this.callbacks.onSelectPet?.();
      }
      else if (interactive.kind === 'creature') {
        if (!this.inside) this.env.triggerPulseAt(this.current.x, this.current.z, '#f1c46b');
        this.callbacks.onSelectCreature?.();
      } else if (interactive.kind === 'guest') this.callbacks.onSelectGuest?.();
      else if (interactive.kind === 'companion') this.callbacks.onSelectCompanion?.(interactive.id);
      else if (interactive.kind === 'hatch_pod') {
        if (this.env.hatchPodGroup.visible) {
          this.env.triggerHatchPulse();
          this.callbacks.onTapHatchPod?.();
        }
      }
      return;
    }
  }

  private isPointerOverInteractive(clientX: number, clientY: number): boolean {
    const clickables = this.currentClickables();
    if (clickables.length === 0) return false;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    const hits = this.raycaster.intersectObjects(clickables, true);
    return hits.some((hit) => this.findInteractive(hit.object) !== null);
  }

  private handlePointerDown = (event: PointerEvent): void => {
    if (
      this.armedCreationId !== null &&
      event.button === 0 &&
      !this.inside &&
      this.creationsGroup &&
      this.gazeMode === null
    ) {
      const rect = this.renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1,
      );
      this.raycaster.setFromCamera(ndc, this.camera);
      const hits = this.raycaster.intersectObjects([this.creationsGroup], true);
      for (const hit of hits) {
        const interactive = this.findInteractive(hit.object);
        if (interactive?.kind === 'creation' && interactive.id === this.armedCreationId) {
          this.aimDrag = {
            creationId: interactive.id,
            startX: event.clientX,
            startY: event.clientY,
            pull: 0.1,
            yaw: 0,
            pitch: 0.28,
          };
          this.controls.enabled = false;
          try {
            this.renderer.domElement.setPointerCapture?.(event.pointerId);
          } catch {
            // ignore capture failures
          }
          this.updateAimFromPointer(event.clientX, event.clientY);
          return;
        }
      }
    }
    this.pointerDown = { x: event.clientX, y: event.clientY, button: event.button };
    if (this.cameraMode === 'walk' && event.button === 0) {
      this.walkDragLast = { x: event.clientX, y: event.clientY };
    }
  };

  private handlePointerUp = (event: PointerEvent): void => {
    if (this.aimDrag) {
      this.updateAimFromPointer(event.clientX, event.clientY);
      this.aimDrag = null;
      if (this.aimLine) this.aimLine.visible = false;
      if (this.aimMarker) this.aimMarker.visible = false;
      if (this.gazeMode === null) this.controls.enabled = true;
      this.pointerDown = null;
      this.walkDragLast = null;
      try {
        this.renderer.domElement.releasePointerCapture?.(event.pointerId);
      } catch {
        // ignore release failures
      }
      const aim = this.lastAim;
      this.lastAim = null;
      this.callbacks.onAimPreview?.(null);
      if (aim) this.callbacks.onAimRelease?.(aim);
      return;
    }
    const down = this.pointerDown;
    this.pointerDown = null;
    this.walkDragLast = null;
    if (!down || down.button !== 0 || event.button !== 0) return;
    if (Math.hypot(event.clientX - down.x, event.clientY - down.y) > 6) return;
    this.pickAt(event.clientX, event.clientY);
  };

  private handlePointerMove = (event: PointerEvent): void => {
    if (this.aimDrag) {
      this.updateAimFromPointer(event.clientX, event.clientY);
      return;
    }
    if (this.cameraMode === 'walk' && this.walkDragLast && event.buttons === 1) {
      const dx = event.clientX - this.walkDragLast.x;
      const dy = event.clientY - this.walkDragLast.y;
      this.walkDragLast = { x: event.clientX, y: event.clientY };
      this.walkYaw -= dx * 0.0045;
      this.walkPitch = Math.max(-0.55, Math.min(0.65, this.walkPitch - dy * 0.0038));
      this.applyWalkCamera();
      this.renderer.domElement.style.cursor = 'grabbing';
      return;
    }
    if (event.buttons !== 0) {
      this.renderer.domElement.style.cursor = 'grabbing';
      return;
    }
    if (this.hoverQueued) return;
    this.hoverQueued = true;
    const { clientX, clientY } = event;
    requestAnimationFrame(() => {
      this.hoverQueued = false;
      if (this.disposed) return;
      this.renderer.domElement.style.cursor = this.isPointerOverInteractive(clientX, clientY) ? 'pointer' : 'grab';
    });
  };

  private handlePointerLeave = (): void => {
    this.walkDragLast = null;
    this.renderer.domElement.style.cursor = 'grab';
  };

  private handleKeyDown = (event: KeyboardEvent): void => {
    const tag = (event.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    const key = event.key.toLowerCase();
    if (this.cameraMode === 'walk' && ['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) {
      this.keysDown.add(key);
    }
    if (key === 'e' && this.cameraMode === 'walk' && !event.repeat) {
      this.whistle();
    }
  };

  private handleKeyUp = (event: KeyboardEvent): void => {
    this.keysDown.delete(event.key.toLowerCase());
  };

  // -------------------------------------------------------------------------

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.timer.dispose();
    this.resizeObserver.disconnect();
    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.handlePointerDown);
    dom.removeEventListener('pointerup', this.handlePointerUp);
    dom.removeEventListener('pointermove', this.handlePointerMove);
    dom.removeEventListener('pointerleave', this.handlePointerLeave);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    this.controls.dispose();
    this.sky.dispose();
    this.waterParts.dispose();
    this.patchGrowth.dispose();
    this.homeDecor.dispose();
    this.env.dispose();
    this.home.dispose();
    for (const highlight of this.highlights) highlight.dispose();
    this.highlights = [];
    for (const entry of this.entityMeshes.values()) {
      this.scene.remove(entry.mesh);
      entry.mesh.geometry.dispose();
      (entry.mesh.material as THREE.Material).dispose();
    }
    this.entityMeshes.clear();
    for (const particle of this.burstParticles) {
      this.scene.remove(particle.mesh);
      particle.mesh.geometry.dispose();
      (particle.mesh.material as THREE.Material).dispose();
    }
    this.burstParticles.length = 0;
    for (const entry of this.liveGlows) disposeGlowSprite(entry.sprite);
    this.liveGlows.length = 0;
    if (this.aimLine) {
      this.scene.remove(this.aimLine);
      this.aimLine.geometry.dispose();
      (this.aimLine.material as THREE.Material).dispose();
    }
    if (this.aimMarker) {
      this.scene.remove(this.aimMarker);
      this.aimMarker.geometry.dispose();
      (this.aimMarker.material as THREE.Material).dispose();
    }
    this.controls.enabled = true;
    this.overheadLayer.dispose();
    this.fadeEl.remove();
    this.scene.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (!material) return;
      const mats = Array.isArray(material) ? material : [material];
      for (const mat of mats) {
        const m = mat as THREE.Material & Record<string, unknown>;
        for (const key of Object.keys(m)) {
          const value = m[key];
          if (value instanceof THREE.Texture) value.dispose();
        }
        mat.dispose();
      }
    });
    this.renderer.dispose();
    dom.remove();
  }
}
