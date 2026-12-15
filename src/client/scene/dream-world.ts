/**
 * Storybook 3D Dream World rendered inside the existing Three.js scene.
 * Features a gradient midnight cosmos, undulating aurora curtains, a sculpted
 * floating sanctuary island with orbiting satellite islets, delicate surreal
 * dioramas, and an animated 3D Dream-PopPop that swoops toward visitor stardust.
 */
import * as THREE from 'three';
import type { DreamScene } from '../../shared/dreams';
import type { CreatureRecord } from '../../shared/types';
import { Creature } from './creature';
import { canvasTexture, flatStandard } from './utils';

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
  private readonly auroraA: THREE.Mesh;
  private readonly auroraB: THREE.Mesh;
  private readonly ripples: DreamRipple[] = [];
  private readonly sparks: SparkParticle[] = [];
  private readonly trailOrbs: { mesh: THREE.Mesh; phase: number }[] = [];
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

    // Gradient twilight cosmos dome (deep midnight zenith -> indigo horizon)
    const skyTex = canvasTexture(16, 256, (ctx) => {
      const grad = ctx.createLinearGradient(0, 0, 0, 256);
      grad.addColorStop(0.0, '#070b1f');
      grad.addColorStop(0.32, '#101a3e');
      grad.addColorStop(0.54, '#223368');
      grad.addColorStop(0.68, '#1a2752');
      grad.addColorStop(1.0, '#080c1e');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 16, 256);
    });
    const cosmosDome = new THREE.Mesh(
      new THREE.SphereGeometry(42, 32, 20),
      new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false }),
    );
    this.root.add(cosmosDome);

    // Rich multicolored twinkling starfield
    const starCount = 520;
    const pos = new Float32Array(starCount * 3);
    const col = new Float32Array(starCount * 3);
    const starPalette = [
      new THREE.Color('#fff0c2'),
      new THREE.Color('#b8e0ff'),
      new THREE.Color('#e8c7ff'),
      new THREE.Color('#ffffff'),
    ];
    for (let i = 0; i < starCount; i += 1) {
      const r = 16 + Math.random() * 20;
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
      new THREE.PointsMaterial({ vertexColors: true, size: 0.24, transparent: true, opacity: 0.92, fog: false }),
    );
    this.root.add(this.starfield);

    // Sweeping silky aurora curtains arched across the background sky
    const makeAuroraTex = (colorA: string, colorB: string) =>
      canvasTexture(512, 128, (ctx) => {
        ctx.clearRect(0, 0, 512, 128);
        // Smooth organic horizontal wave ribbons (no hard vertical bars)
        for (let i = 0; i < 6; i += 1) {
          const cx = (i + 0.5) * (512 / 6);
          const rX = 75 + (i % 2) * 35;
          const grad = ctx.createRadialGradient(cx, 72 + Math.sin(i * 1.4) * 14, 6, cx, 64, rX);
          grad.addColorStop(0.0, i % 2 === 0 ? colorA : colorB);
          grad.addColorStop(0.55, colorB.replace(/[\d.]+\)$/, '0.12)'));
          grad.addColorStop(1.0, 'rgba(0,0,0,0)');
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, 512, 128);
        }
        // Soft vertical fade mask at top & bottom edges
        ctx.globalCompositeOperation = 'destination-in';
        const mask = ctx.createLinearGradient(0, 0, 0, 128);
        mask.addColorStop(0.0, 'rgba(0,0,0,0)');
        mask.addColorStop(0.28, 'rgba(0,0,0,0.85)');
        mask.addColorStop(0.72, 'rgba(0,0,0,0.85)');
        mask.addColorStop(1.0, 'rgba(0,0,0,0)');
        ctx.fillStyle = mask;
        ctx.fillRect(0, 0, 512, 128);
        ctx.globalCompositeOperation = 'source-over';
      });

    const curtainGeo = new THREE.CylinderGeometry(16, 16, 5.2, 40, 1, true, Math.PI * 0.65, Math.PI * 0.7);
    this.auroraA = new THREE.Mesh(
      curtainGeo,
      new THREE.MeshBasicMaterial({
        map: makeAuroraTex('rgba(110, 240, 215, 0.45)', 'rgba(130, 170, 255, 0.22)'),
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      }),
    );
    this.auroraA.position.set(0, 5.6, 2);
    this.root.add(this.auroraA);

    const curtainGeoB = new THREE.CylinderGeometry(19, 19, 4.4, 40, 1, true, Math.PI * 0.58, Math.PI * 0.84);
    this.auroraB = new THREE.Mesh(
      curtainGeoB,
      new THREE.MeshBasicMaterial({
        map: makeAuroraTex('rgba(195, 138, 255, 0.36)', 'rgba(95, 225, 220, 0.18)'),
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      }),
    );
    this.auroraB.position.set(0, 7.0, 2.5);
    this.root.add(this.auroraB);

    // Warm storybook dream lighting
    const hemi = new THREE.HemisphereLight('#c4d4ff', '#2b325c', 1.15);
    const key = new THREE.PointLight('#ffe2a8', 3.4, 38);
    key.position.set(5.5, 8.5, 7);
    const rim = new THREE.PointLight('#a694ff', 2.4, 36);
    rim.position.set(-6.5, 5, -6);
    const under = new THREE.PointLight('#6ce2d8', 1.6, 24);
    under.position.set(0, -2.5, 3);
    this.root.add(hemi, key, rim, under, this.diorama, this.dreamCreatureGroup);

    // Gentle trailing stardust orbs that follow Dream-Mottle
    for (let i = 0; i < 6; i += 1) {
      const orb = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.065 - i * 0.006, 0),
        new THREE.MeshBasicMaterial({
          color: i % 2 === 0 ? '#ffe79e' : '#9eeeff',
          transparent: true,
          opacity: 0.72 - i * 0.08,
        }),
      );
      this.root.add(orb);
      this.trailOrbs.push({ mesh: orb, phase: i * 0.75 });
    }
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
    this.triggerDreamChime(1.6, 0.9, 1.4);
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

  private createGlowHalo(color: string, size: number): THREE.Sprite {
    const tex = canvasTexture(128, 128, (ctx) => {
      const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
      g.addColorStop(0, 'rgba(255,255,255,0.95)');
      g.addColorStop(0.35, 'rgba(255,255,255,0.38)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 128, 128);
    });
    const mat = new THREE.SpriteMaterial({
      map: tex,
      color,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(size, size, 1);
    return sprite;
  }

  private rebuildDreamCreature(record: CreatureRecord | null): void {
    while (this.dreamCreatureGroup.children.length > 0) {
      this.dreamCreatureGroup.remove(this.dreamCreatureGroup.children[0]);
    }
    this.dreamCreature = null;
    if (!record) return;

    const dc = new Creature(record);
    dc.setAct('play');
    dc.root.scale.setScalar(1.08);
    // Soft luminous dream aura ring beneath the dreaming PopPop
    const aura = new THREE.Mesh(
      new THREE.RingGeometry(0.45, 0.66, 28),
      new THREE.MeshBasicMaterial({
        color: '#ffe599',
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    aura.rotation.x = -Math.PI / 2;
    aura.position.y = 0.05;
    dc.root.add(aura);
    const light = new THREE.PointLight('#ffe4a0', 1.4, 6);
    light.position.set(0, 0.9, 0);
    dc.root.add(light);
    this.dreamCreatureGroup.add(dc.root);
    this.dreamCreature = dc;
  }

  /**
   * Spawns a luminous stardust burst + expanding ripple where the visitor clicked,
   * and draws Dream-PopPop curiously toward the starlight!
   */
  triggerDreamChime(localX = 0, localY = 0.6, localZ = 0): number {
    this.chimeCount += 1;
    const x = Math.max(-4.5, Math.min(4.5, localX));
    const z = Math.max(-4.5, Math.min(4.5, localZ));
    this.attractTarget = new THREE.Vector3(x, Math.max(0.65, localY), z);
    this.attractTimer = 4.6;

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.16, 0.3, 32),
      new THREE.MeshBasicMaterial({
        color: this.chimeCount % 2 === 0 ? '#ffe599' : '#9eeeff',
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, 0.24, z);
    this.root.add(ring);
    this.ripples.push({ mesh: ring, age: 0, maxAge: 2.4 });

    // Burst of 16 rising stardust sparkles
    const sparkColors = ['#ffe9a8', '#a8f0ff', '#e7c2ff', '#ffffff'];
    for (let i = 0; i < 16; i += 1) {
      const ang = (i / 16) * Math.PI * 2 + Math.random() * 0.35;
      const spd = 0.7 + Math.random() * 1.4;
      const spark = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.08 + Math.random() * 0.055, 0),
        new THREE.MeshBasicMaterial({
          color: sparkColors[i % sparkColors.length],
          transparent: true,
          opacity: 0.95,
        }),
      );
      spark.position.set(x, Math.max(0.35, localY), z);
      this.root.add(spark);
      this.sparks.push({
        mesh: spark,
        vel: new THREE.Vector3(Math.cos(ang) * spd, 1.2 + Math.random() * 1.6, Math.sin(ang) * spd),
        age: 0,
        maxAge: 1.5 + Math.random() * 0.9,
      });
    }
    return this.chimeCount;
  }

  private buildFloatingSanctuary(): void {
    // Sculpted moonlit floating island (faceted stone underside + twilight moss turf)
    const turfMat = flatStandard('#2e4369', { roughness: 0.85 });
    const stoneMat = flatStandard('#1e2747', { roughness: 0.92 });
    const rimCrystalMat = new THREE.MeshStandardMaterial({
      color: '#88e8e2',
      emissive: '#4ec5c9',
      emissiveIntensity: 0.75,
      roughness: 0.25,
    });

    const topIsland = new THREE.Mesh(new THREE.CylinderGeometry(5.2, 4.2, 0.75, 22), [stoneMat, turfMat, stoneMat]);
    topIsland.position.y = -0.37;
    this.diorama.add(topIsland);

    const underside = new THREE.Mesh(new THREE.ConeGeometry(4.2, 3.8, 12), stoneMat);
    underside.rotation.x = Math.PI;
    underside.position.y = -2.65;
    this.diorama.add(underside);

    // Luminous rim halo ring
    const glowRing = new THREE.Mesh(
      new THREE.TorusGeometry(5.25, 0.055, 8, 56),
      new THREE.MeshBasicMaterial({ color: '#7ee6e8', transparent: true, opacity: 0.45 }),
    );
    glowRing.rotation.x = Math.PI / 2;
    glowRing.position.y = -0.02;
    this.diorama.add(glowRing);

    // Glowing crystal clusters & tiny twilight bushes around the perimeter
    const bushMat = flatStandard('#38577a', { roughness: 0.88 });
    for (let i = 0; i < 10; i += 1) {
      const a = (i / 10) * Math.PI * 2 + 0.2;
      const r = 4.35 + (i % 2) * 0.35;
      if (i % 2 === 0) {
        const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.24 + (i % 3) * 0.06, 0), rimCrystalMat);
        crystal.scale.set(0.65, 1.8, 0.65);
        crystal.position.set(Math.cos(a) * r, 0.2, Math.sin(a) * r);
        crystal.rotation.set((i % 3 - 1) * 0.2, a, 0.18);
        this.diorama.add(crystal);
      } else {
        const bush = new THREE.Mesh(new THREE.DodecahedronGeometry(0.45, 0), bushMat);
        bush.scale.set(1.2, 0.72, 1.1);
        bush.position.set(Math.cos(a) * (r - 0.2), 0.18, Math.sin(a) * (r - 0.2));
        this.diorama.add(bush);
      }
    }

    // 4 orbiting satellite islets with miniature floating lanterns
    const satDefs = [
      { dist: 7.4, y: 0.8, rad: 1.05, speed: 0.14, phase: 0.4 },
      { dist: 8.2, y: 1.9, rad: 0.85, speed: -0.11, phase: 2.2 },
      { dist: 7.0, y: -0.4, rad: 1.15, speed: 0.12, phase: 3.9 },
      { dist: 8.8, y: 1.3, rad: 0.78, speed: -0.09, phase: 5.1 },
    ];
    const lanternMat = new THREE.MeshStandardMaterial({
      color: '#fff1c9',
      emissive: '#ffbd59',
      emissiveIntensity: 1.2,
    });
    for (const sat of satDefs) {
      const g = new THREE.Group();
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(sat.rad, sat.rad * 0.72, 0.38, 10), [stoneMat, turfMat, stoneMat]);
      const tip = new THREE.Mesh(new THREE.ConeGeometry(sat.rad * 0.72, sat.rad * 1.1, 8), stoneMat);
      tip.rotation.x = Math.PI;
      tip.position.y = -0.19 - sat.rad * 0.55;
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), lanternMat);
      orb.position.y = 0.75;
      orb.add(this.createGlowHalo('#ffd68a', 1.2));
      g.add(cap, tip, orb);
      this.diorama.add(g);
      this.animators.push((elapsed) => {
        const a = sat.phase + elapsed * sat.speed;
        g.position.set(Math.cos(a) * sat.dist, sat.y + Math.sin(elapsed * 0.9 + sat.phase) * 0.35, Math.sin(a) * sat.dist);
        g.rotation.y = -a;
      });
    }

    // Soft glowing crescent/halo moon in the upper-right sky
    const moonGroup = new THREE.Group();
    moonGroup.position.set(7.2, 6.2, -9.5);
    const moon = new THREE.Mesh(
      new THREE.SphereGeometry(1.15, 24, 18),
      new THREE.MeshStandardMaterial({
        color: '#fff4d6',
        emissive: '#d8e4ff',
        emissiveIntensity: 0.75,
        roughness: 0.6,
      }),
    );
    moonGroup.add(moon, this.createGlowHalo('#cfe0ff', 7.5));
    this.diorama.add(moonGroup);
  }

  private buildMiniCottage(): THREE.Group {
    const cottage = new THREE.Group();
    const wall = flatStandard('#e8d9be');
    const roof = flatStandard('#b55c4a');
    const wood = flatStandard('#755038');
    const glow = new THREE.MeshStandardMaterial({
      color: '#ffe29a',
      emissive: '#ffaa38',
      emissiveIntensity: 1.4,
    });

    const body = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.56, 0.62), wall);
    body.position.y = 0.28;
    cottage.add(body);

    const roofMesh = new THREE.Mesh(new THREE.ConeGeometry(0.62, 0.44, 4), roof);
    roofMesh.position.y = 0.78;
    roofMesh.rotation.y = Math.PI / 4;
    cottage.add(roofMesh);

    const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.28, 0.12), wood);
    chimney.position.set(0.18, 0.85, -0.1);
    cottage.add(chimney);

    // Warm glowing arched doorway on +Z
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.34, 0.04), glow);
    door.position.set(0, 0.19, 0.31);
    cottage.add(door);

    // Warm glowing side windows
    const winL = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.15, 0.15), glow);
    winL.position.set(-0.34, 0.32, 0);
    const winR = winL.clone();
    winR.position.x = 0.34;
    cottage.add(winL, winR);

    return cottage;
  }

  private rebuildDiorama(dream: DreamScene): void {
    while (this.diorama.children.length > 0) {
      this.diorama.remove(this.diorama.children[0]);
    }
    this.animators = [];

    this.buildFloatingSanctuary();

    if (dream.transformation === 'turn_door') {
      // Delicate porcelain teacup & saucer with shimmering golden tea, upright walking cottage, and starlight lighthouse
      const cupGroup = new THREE.Group();
      cupGroup.position.set(-0.7, 0.04, -0.5);
      this.diorama.add(cupGroup);

      const porcelain = new THREE.MeshStandardMaterial({ color: '#f3ebd8', roughness: 0.28, metalness: 0.06 });
      const goldTrim = new THREE.MeshStandardMaterial({ color: '#e5be6b', roughness: 0.25, metalness: 0.55 });

      // Saucer
      const saucer = new THREE.Mesh(new THREE.CylinderGeometry(2.15, 1.55, 0.16, 36), porcelain);
      saucer.position.y = 0.08;
      const saucerTrim = new THREE.Mesh(new THREE.TorusGeometry(2.14, 0.03, 8, 40), goldTrim);
      saucerTrim.rotation.x = Math.PI / 2;
      saucerTrim.position.y = 0.15;
      cupGroup.add(saucer, saucerTrim);

      // Porcelain cup body (outer + inner rim)
      const cupOuter = new THREE.Mesh(new THREE.CylinderGeometry(1.42, 1.02, 1.15, 36), porcelain);
      cupOuter.position.y = 0.72;
      const rimGold = new THREE.Mesh(new THREE.TorusGeometry(1.42, 0.045, 10, 40), goldTrim);
      rimGold.rotation.x = Math.PI / 2;
      rimGold.position.y = 1.3;
      const handle = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.08, 10, 24, Math.PI * 1.15), porcelain);
      handle.position.set(1.42, 0.78, 0);
      handle.rotation.z = -Math.PI / 2.2;
      cupGroup.add(cupOuter, rimGold, handle);

      // Shimmering amber-gold tea surface + expanding ripple ring
      const tea = new THREE.Mesh(
        new THREE.CircleGeometry(1.34, 36),
        new THREE.MeshStandardMaterial({
          color: '#e8a246',
          emissive: '#a85e16',
          emissiveIntensity: 0.45,
          roughness: 0.12,
          metalness: 0.2,
        }),
      );
      tea.rotation.x = -Math.PI / 2;
      tea.position.y = 1.24;
      const teaRipple = new THREE.Mesh(
        new THREE.RingGeometry(0.42, 0.48, 32),
        new THREE.MeshBasicMaterial({ color: '#fff1c9', transparent: true, opacity: 0.55, side: THREE.DoubleSide }),
      );
      teaRipple.rotation.x = -Math.PI / 2;
      teaRipple.position.y = 1.255;
      cupGroup.add(tea, teaRipple);

      // Rising translucent steam wisps
      const wisps: THREE.Mesh[] = [];
      for (let i = 0; i < 6; i += 1) {
        const wisp = new THREE.Mesh(
          new THREE.SphereGeometry(0.14 + (i % 2) * 0.05, 10, 8),
          new THREE.MeshBasicMaterial({ color: '#fff6e0', transparent: true, opacity: 0.24, depthWrite: false }),
        );
        cupGroup.add(wisp);
        wisps.push(wisp);
      }

      // Miniature upright cottage gliding smoothly along the cup rim
      const cottage = this.buildMiniCottage();
      cupGroup.add(cottage);

      // Distant starlight lighthouse on the opposite side of the island
      const lighthouse = new THREE.Group();
      lighthouse.position.set(3.4, 0, -2.5);
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.42, 2.3, 14), flatStandard('#e8e2d5'));
      tower.position.y = 1.15;
      const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.36, 0.55, 14), flatStandard('#c45b4a'));
      stripe.position.y = 1.35;
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.38, 12), flatStandard('#3c4a6b'));
      cap.position.y = 2.68;
      const beacon = new THREE.Mesh(
        new THREE.SphereGeometry(0.2, 14, 10),
        new THREE.MeshBasicMaterial({ color: '#fff2b8' }),
      );
      beacon.position.y = 2.38;
      beacon.add(this.createGlowHalo('#ffe294', 2.6));
      const beam = new THREE.Mesh(
        new THREE.ConeGeometry(0.95, 5.2, 16, 1, true),
        new THREE.MeshBasicMaterial({
          color: '#ffe9a8',
          transparent: true,
          opacity: 0.14,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      beam.rotation.z = Math.PI / 2;
      beam.position.set(-2.6, 2.38, 0);
      const beamPivot = new THREE.Group();
      beamPivot.position.set(0, 0, 0);
      beamPivot.add(beam);
      lighthouse.add(tower, stripe, cap, beacon, beamPivot);
      this.diorama.add(lighthouse);

      this.animators.push((elapsed) => {
        const angle = elapsed * 0.42;
        const rimR = 1.42;
        const cx = Math.cos(angle) * rimR;
        const cz = Math.sin(angle) * rimR;
        // Keep the cottage upright on the rim, gently bobbing as it walks!
        cottage.position.set(cx, 1.3 + Math.abs(Math.sin(elapsed * 4.2)) * 0.04, cz);
        // Rotate Y ONLY so the doorway turns cleanly toward the distant lighthouse
        const worldCottageX = cupGroup.position.x + cx;
        const worldCottageZ = cupGroup.position.z + cz;
        cottage.rotation.set(0, Math.atan2(lighthouse.position.x - worldCottageX, lighthouse.position.z - worldCottageZ), 0);

        const rCycle = (elapsed * 0.45) % 1;
        teaRipple.scale.setScalar(0.35 + rCycle * 1.85);
        (teaRipple.material as THREE.MeshBasicMaterial).opacity = (1 - rCycle) * 0.5;

        wisps.forEach((w, idx) => {
          const t = (elapsed * 0.34 + idx * 0.17) % 1;
          w.position.set(Math.sin(elapsed + idx * 1.4) * 0.42, 1.35 + t * 2.1, Math.cos(elapsed * 0.8 + idx) * 0.36);
          w.scale.setScalar(0.55 + t * 1.15);
          (w.material as THREE.MeshBasicMaterial).opacity = Math.sin(t * Math.PI) * 0.24;
        });

        beamPivot.rotation.y = Math.sin(elapsed * 0.65) * 0.55 - 0.35;
      });
    } else if (dream.transformation === 'two_moons') {
      const pond = new THREE.Mesh(
        new THREE.CylinderGeometry(2.6, 2.4, 0.14, 36),
        new THREE.MeshStandardMaterial({ color: '#4fa8ba', emissive: '#1e4d66', emissiveIntensity: 0.45, roughness: 0.12, metalness: 0.35 }),
      );
      pond.position.y = 0.12;
      const rim = new THREE.Mesh(new THREE.TorusGeometry(2.62, 0.12, 10, 36), flatStandard('#556a8f'));
      rim.rotation.x = Math.PI / 2;
      rim.position.y = 0.16;
      const pondGroup = new THREE.Group();
      pondGroup.add(pond, rim);
      this.diorama.add(pondGroup);

      const moonA = new THREE.Mesh(new THREE.SphereGeometry(0.75, 22, 16), new THREE.MeshStandardMaterial({ color: '#fff3d1', emissive: '#ffd580', emissiveIntensity: 0.8 }));
      moonA.add(this.createGlowHalo('#ffe19e', 4.0));
      const moonB = new THREE.Mesh(new THREE.SphereGeometry(0.52, 20, 14), new THREE.MeshStandardMaterial({ color: '#cde8ff', emissive: '#7bc6ff', emissiveIntensity: 0.8 }));
      moonB.add(this.createGlowHalo('#9cd6ff', 3.2));
      this.diorama.add(moonA, moonB);

      this.animators.push((elapsed) => {
        moonA.position.set(Math.cos(elapsed * 0.32) * 3.2, 3.8 + Math.sin(elapsed * 0.65) * 0.35, -1.5);
        moonB.position.set(-Math.cos(elapsed * 0.32) * 3.0, 3.1 - Math.sin(elapsed * 0.65) * 0.35, -1.0);
        pondGroup.rotation.z = Math.sin(elapsed * 0.55) * 0.14;
        pondGroup.rotation.x = Math.cos(elapsed * 0.4) * 0.08;
      });
    } else if (dream.transformation === 'water_climb') {
      // Sculpted spiral stone steps with 28 glowing droplets climbing uphill
      const drops: THREE.Mesh[] = [];
      for (let i = 0; i < 16; i += 1) {
        const a = i * 0.42;
        const step = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.12, 0.48), flatStandard('#4a628a'));
        step.position.set(Math.cos(a) * 2.1, 0.2 + i * 0.24, Math.sin(a) * 2.1);
        step.rotation.y = -a;
        this.diorama.add(step);
      }
      const dropMat = new THREE.MeshStandardMaterial({ color: '#9ef2ff', emissive: '#45c8e8', emissiveIntensity: 0.9, roughness: 0.1 });
      for (let i = 0; i < 28; i += 1) {
        const drop = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), dropMat);
        this.diorama.add(drop);
        drops.push(drop);
      }
      this.animators.push((elapsed) => {
        drops.forEach((d, idx) => {
          const t = (elapsed * 0.24 + idx / drops.length) % 1;
          const a = t * Math.PI * 2.4;
          d.position.set(Math.cos(a) * 2.1, 0.35 + t * 3.85, Math.sin(a) * 2.1);
        });
      });
    } else {
      // Storybook ring of glowing golden doorways & floating lanterns (float / mirror_room / long_path)
      const arches: THREE.Group[] = [];
      for (let i = 0; i < 5; i += 1) {
        const arch = new THREE.Group();
        const a = (i / 5) * Math.PI * 2;
        arch.position.set(Math.cos(a) * 3.2, 0.05, Math.sin(a) * 3.2);
        arch.rotation.y = -a + Math.PI / 2;
        const frame = new THREE.Mesh(
          new THREE.TorusGeometry(0.82, 0.09, 10, 24, Math.PI),
          new THREE.MeshStandardMaterial({ color: '#f3d285', emissive: '#c48f32', emissiveIntensity: 0.55 }),
        );
        frame.position.y = 1.25;
        const pillarMat = flatStandard('#596e94');
        const pL = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 1.25, 8), pillarMat);
        pL.position.set(-0.82, 0.62, 0);
        const pR = pL.clone();
        pR.position.x = 0.82;
        const portal = new THREE.Mesh(
          new THREE.CircleGeometry(0.75, 20),
          new THREE.MeshBasicMaterial({ color: '#a2e4ff', transparent: true, opacity: 0.16, side: THREE.DoubleSide }),
        );
        portal.position.y = 1.2;
        arch.add(frame, pL, pR, portal);
        this.diorama.add(arch);
        arches.push(arch);
      }
      this.animators.push((elapsed) => {
        arches.forEach((arch, idx) => {
          arch.position.y = 0.12 + Math.sin(elapsed * 0.9 + idx * 1.2) * 0.22;
        });
      });
    }
  }

  update(elapsed: number, dt: number): void {
    if (!this.isOpen()) return;
    this.dreamElapsed += dt;
    this.starfield.rotation.y = elapsed * 0.014;
    this.auroraA.rotation.y = Math.sin(elapsed * 0.14) * 0.18;
    this.auroraA.position.y = 5.6 + Math.sin(elapsed * 0.32) * 0.35;
    this.auroraB.rotation.y = -Math.sin(elapsed * 0.11) * 0.22;
    this.auroraB.position.y = 7.0 + Math.cos(elapsed * 0.26) * 0.35;

    for (const fn of this.animators) fn(elapsed, dt);

    // Animate Dream-PopPop hovering gracefully in the foreground/midground
    if (this.dreamCreature) {
      const pos = this.dreamCreature.root.position;
      let goalX: number;
      let goalY: number;
      let goalZ: number;

      if (this.attractTarget && this.attractTimer > 0) {
        this.attractTimer = Math.max(0, this.attractTimer - dt);
        goalX = this.attractTarget.x;
        goalY = this.attractTarget.y + 0.55 + Math.sin(elapsed * 5.2) * 0.22;
        goalZ = this.attractTarget.z;
      } else {
        // Gentle figure-eight patrol across the front-right of the sanctuary so Mottle is always clearly visible
        goalX = 1.55 + Math.sin(elapsed * 0.42) * 1.85;
        goalY = 0.72 + Math.sin(elapsed * 1.35) * 0.28;
        goalZ = 1.65 + Math.sin(elapsed * 0.84) * 1.15;
      }

      const dx = goalX - pos.x;
      const dy = goalY - pos.y;
      const dz = goalZ - pos.z;
      const lerp = Math.min(1, dt * (this.attractTimer > 0 ? 3.2 : 1.7));
      pos.x += dx * lerp;
      pos.y += dy * lerp;
      pos.z += dz * lerp;

      if (Math.hypot(dx, dz) > 0.04) {
        const targetYaw = Math.atan2(dx, dz);
        let diff = ((targetYaw - this.dreamCreature.root.rotation.y + Math.PI) % (Math.PI * 2)) - Math.PI;
        if (diff < -Math.PI) diff += Math.PI * 2;
        this.dreamCreature.root.rotation.y += diff * Math.min(1, dt * 5.0);
      }
      this.dreamCreature.update(elapsed, dt);

      // Gently orbit/trail stardust orbs behind Dream-PopPop
      this.trailOrbs.forEach((orb, idx) => {
        const a = elapsed * 1.6 + orb.phase;
        const r = 0.55 + idx * 0.14;
        orb.mesh.position.set(
          pos.x + Math.cos(a) * r,
          pos.y + 0.45 + Math.sin(a * 1.3) * 0.28,
          pos.z + Math.sin(a) * r,
        );
        orb.mesh.rotation.y = elapsed * 2;
      });
    }

    // Update expanding chime ripples
    for (let i = this.ripples.length - 1; i >= 0; i -= 1) {
      const r = this.ripples[i];
      r.age += dt;
      if (r.age >= r.maxAge) {
        this.root.remove(r.mesh);
        r.mesh.geometry.dispose();
        (r.mesh.material as THREE.Material).dispose();
        this.ripples.splice(i, 1);
        continue;
      }
      const p = r.age / r.maxAge;
      r.mesh.scale.setScalar(1 + p * 7.5);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.85;
    }

    // Update rising stardust sparks
    for (let i = this.sparks.length - 1; i >= 0; i -= 1) {
      const s = this.sparks[i];
      s.age += dt;
      if (s.age >= s.maxAge) {
        this.root.remove(s.mesh);
        s.mesh.geometry.dispose();
        (s.mesh.material as THREE.Material).dispose();
        this.sparks.splice(i, 1);
        continue;
      }
      s.mesh.position.addScaledVector(s.vel, dt);
      s.vel.y += 0.35 * dt;
      s.vel.x *= 0.985;
      s.vel.z *= 0.985;
      s.mesh.rotation.y += dt * 3.5;
      const p = s.age / s.maxAge;
      (s.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - p);
      s.mesh.scale.setScalar(Math.max(0.1, 1 - p * 0.65));
    }
  }
}
