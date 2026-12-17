import * as THREE from 'three';
import type { WorldFeature, WorldState } from '../../shared/types';
import { createGlowHalo, flatStandard, mulberry32 } from './utils';

interface FeatureAnim {
  update: (elapsed: number, dt: number) => void;
}

function buildIslandFeature(feature: WorldFeature, anims: FeatureAnim[]): THREE.Group {
  const group = new THREE.Group();
  const radius = Math.max(2, Math.min(14, feature.spec.radius ?? 5));
  const height = Math.max(1.5, Math.min(10, feature.spec.height ?? 3.6));
  const turfColor = feature.spec.turfColor ?? '#7ca25a';
  const rockColor = feature.spec.rockColor ?? '#624b3a';

  const body = new THREE.Group();
  body.position.set(feature.x, feature.y, feature.z);

  const grassMat = flatStandard(turfColor);
  const rockMat = flatStandard(rockColor);
  const darkRockMat = flatStandard('#46362b');

  const topDisc = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius * 0.82, 0.9, 16),
    [rockMat, grassMat, rockMat],
  );
  topDisc.position.y = -0.45;
  topDisc.castShadow = true;
  topDisc.receiveShadow = true;
  body.add(topDisc);

  const taper = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.8, radius * 0.24, height, 10),
    darkRockMat,
  );
  taper.position.y = -0.9 - height * 0.5;
  taper.castShadow = true;
  body.add(taper);

  const rand = mulberry32(feature.id * 97 + 13);
  const treeCount = Math.min(5, Math.max(1, Math.floor(radius / 2)));
  for (let i = 0; i < treeCount; i += 1) {
    const angle = rand() * Math.PI * 2;
    const dist = rand() * radius * 0.58;
    const tx = Math.cos(angle) * dist;
    const tz = Math.sin(angle) * dist;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, 0.9, 6), flatStandard('#6e5138'));
    trunk.position.set(tx, 0.45, tz);
    trunk.castShadow = true;
    body.add(trunk);
    const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(0.58 + rand() * 0.28, 0), grassMat);
    crown.position.set(tx, 1.05, tz);
    crown.castShadow = true;
    body.add(crown);
  }

  group.add(body);

  if (feature.spec.bridgeToCenter) {
    const startX = 0;
    const startZ = 0;
    const endX = feature.x;
    const endZ = feature.z;
    const fullDist = Math.hypot(endX - startX, endZ - startZ);
    if (fullDist > 2) {
      const dirX = (endX - startX) / fullDist;
      const dirZ = (endZ - startZ) / fullDist;
      const anchorStartDist = 11.5;
      const anchorEndDist = Math.max(anchorStartDist + 1.5, fullDist - radius * 0.78);
      const steps = Math.min(28, Math.max(8, Math.floor((anchorEndDist - anchorStartDist) / 1.05)));
      const plankMat = flatStandard('#8d6945');
      const spanLen = anchorEndDist - anchorStartDist;
      for (let i = 0; i <= steps; i += 1) {
        const t = i / steps;
        const distAlong = anchorStartDist + spanLen * t;
        const sag = -Math.sin(t * Math.PI) * 0.85;
        const py = feature.y * t + sag + 0.14;
        const px = dirX * distAlong;
        const pz = dirZ * distAlong;
        const plank = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.11, 0.52), plankMat);
        plank.position.set(px, py, pz);
        plank.rotation.y = Math.atan2(dirX, dirZ);
        plank.castShadow = true;
        plank.receiveShadow = true;
        group.add(plank);
      }
    }
  }

  const baseY = feature.y;
  const phase = (feature.id * 1.3) % (Math.PI * 2);
  anims.push({
    update: (elapsed) => {
      if (baseY > 0.4) {
        body.position.y = baseY + Math.sin(elapsed * 0.65 + phase) * 0.22;
      }
    },
  });

  return group;
}

function buildCavernFeature(feature: WorldFeature, anims: FeatureAnim[]): THREE.Group {
  const group = new THREE.Group();
  const radius = Math.max(2, Math.min(9, feature.spec.radius ?? 4.2));
  const depth = Math.max(2.5, Math.min(20, Math.abs(feature.spec.depth ?? (Math.abs(feature.y) || 7))));
  const wallColor = feature.spec.wallColor ?? '#4a433d';
  const floorColor = feature.spec.floorColor ?? '#342e2a';
  const glowColor = feature.spec.glowColor ?? '#72d9cc';

  const wallMat = flatStandard(wallColor, { side: THREE.DoubleSide });
  const floorMat = flatStandard(floorColor);
  const rimMat = flatStandard('#756e64');
  const woodMat = flatStandard('#7d5a3b');

  // Surface stone entrance shaft
  const shaftX = feature.x;
  const shaftZ = feature.z;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.22, 7, 14), rimMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.set(shaftX, 0.14, shaftZ);
  rim.castShadow = true;
  group.add(rim);

  const holeDark = new THREE.Mesh(
    new THREE.CircleGeometry(0.84, 14),
    new THREE.MeshBasicMaterial({ color: '#0d0c0b' }),
  );
  holeDark.rotation.x = -Math.PI / 2;
  holeDark.position.set(shaftX, 0.04, shaftZ);
  group.add(holeDark);

  const shaftHeight = Math.max(2, depth - 1.5);
  const shaftTube = new THREE.Mesh(
    new THREE.CylinderGeometry(0.82, 0.9, shaftHeight, 10, 1, true),
    wallMat,
  );
  shaftTube.position.set(shaftX, -shaftHeight * 0.5 - 0.1, shaftZ);
  group.add(shaftTube);

  if (feature.spec.hasStairs !== false) {
    const rungCount = Math.min(18, Math.max(4, Math.floor(depth * 1.4)));
    for (let i = 0; i < rungCount; i += 1) {
      const a = i * 0.55;
      const rung = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.09, 0.24), woodMat);
      rung.position.set(
        shaftX + Math.cos(a) * 0.42,
        -0.4 - (i / rungCount) * (depth - 0.8),
        shaftZ + Math.sin(a) * 0.42,
      );
      rung.rotation.y = -a;
      group.add(rung);
    }
  }

  // Open cutaway subterranean grotto chamber so orbiting down reveals the illuminated interior
  const chamberGroup = new THREE.Group();
  chamberGroup.position.set(shaftX, -depth, shaftZ);

  const floor = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 0.9, 0.6, 16), floorMat);
  floor.position.y = -0.3;
  floor.receiveShadow = true;
  chamberGroup.add(floor);

  const chamberHeight = Math.max(2.6, Math.min(6, radius * 0.85));
  const backShell = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.98, radius * 1.02, chamberHeight, 16, 1, true, Math.PI * 0.55, Math.PI * 1.15),
    wallMat,
  );
  backShell.position.y = chamberHeight * 0.5;
  chamberGroup.add(backShell);

  const capRoof = new THREE.Mesh(
    new THREE.ConeGeometry(radius * 1.06, 1.4, 14),
    wallMat,
  );
  capRoof.position.y = chamberHeight + 0.6;
  chamberGroup.add(capRoof);

  // Interior pillars
  for (const side of [-1, 1]) {
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.36, chamberHeight, 7), rimMat);
    pillar.position.set(side * (radius * 0.65), chamberHeight * 0.5, -radius * 0.28);
    chamberGroup.add(pillar);
  }

  if (feature.spec.hasCrystal !== false) {
    const crystalMat = new THREE.MeshStandardMaterial({
      color: glowColor,
      emissive: new THREE.Color(glowColor),
      emissiveIntensity: 1.1,
      roughness: 0.28,
      metalness: 0.15,
      flatShading: true,
    });
    const cRand = mulberry32(feature.id * 41 + 9);
    const crystals: THREE.Mesh[] = [];
    for (let i = 0; i < 6; i += 1) {
      const ang = (i / 6) * Math.PI * 2 + cRand() * 0.4;
      const dist = radius * (0.28 + cRand() * 0.42);
      const h = 0.7 + cRand() * 1.25;
      const crystal = new THREE.Mesh(new THREE.ConeGeometry(0.26, h, 5), crystalMat);
      crystal.position.set(Math.cos(ang) * dist, h * 0.5, Math.sin(ang) * dist);
      crystal.rotation.set((cRand() - 0.5) * 0.3, cRand() * 2, (cRand() - 0.5) * 0.3);
      chamberGroup.add(crystal);
      crystals.push(crystal);
    }
    const glowLight = new THREE.PointLight(glowColor, 2.8, Math.max(10, radius * 3.5), 1.6);
    glowLight.position.set(0, chamberHeight * 0.65, 0);
    chamberGroup.add(glowLight);

    anims.push({
      update: (elapsed) => {
        glowLight.intensity = 2.4 + Math.sin(elapsed * 1.8 + feature.id) * 0.55;
        crystals.forEach((c, idx) => {
          c.rotation.y += 0.002 * (idx % 2 === 0 ? 1 : -1);
        });
      },
    });
  }

  group.add(chamberGroup);
  return group;
}

function buildSculptFeature(feature: WorldFeature, anims: FeatureAnim[]): THREE.Group {
  const group = new THREE.Group();
  group.position.set(feature.x, feature.y, feature.z);
  const radius = Math.max(1.5, Math.min(10, feature.spec.radius ?? 4));
  const height = Math.max(0.4, Math.min(12, feature.spec.height ?? 3));
  const primary = feature.spec.color ?? '#7ca25a';
  const secondary = feature.spec.secondaryColor ?? '#6d685e';
  const matA = flatStandard(primary);
  const matB = flatStandard(secondary);

  switch (feature.spec.subkind) {
    case 'waterfall':
    case 'stepping_stone_creek': {
      const waterfall = feature.spec.subkind === 'waterfall';
      const waterMat = new THREE.MeshStandardMaterial({ color: '#a4dcd9', transparent: true, opacity: 0.65, roughness: 0.2, side: THREE.DoubleSide });
      const water = new THREE.Mesh(new THREE.PlaneGeometry(radius * 0.6, waterfall ? height : radius * 2, 4, 8), waterMat);
      if (waterfall) water.position.set(0, height * 0.5, 0);
      else { water.rotation.x = -Math.PI / 2; water.position.y = 0.09; }
      group.add(water);
      const rockGeo = new THREE.DodecahedronGeometry(0.4, 1);
      for (let i = 0; i < 8; i++) {
        const rock = new THREE.Mesh(rockGeo, matB);
        rock.position.set(waterfall ? (i % 2 ? -1 : 1) * radius * 0.4 : Math.sin(i) * radius * 0.3,
          waterfall ? Math.floor(i / 2) * height / 4 : 0.16, waterfall ? -0.15 : (i / 7 - 0.5) * radius * 1.6);
        rock.scale.set(1.4, waterfall ? 1.5 : 0.5, 1);
        rock.castShadow = true;
        group.add(rock);
      }
      const foam = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.36, 24), new THREE.MeshBasicMaterial({ color: '#e5f5ee', transparent: true, opacity: 0.6, side: THREE.DoubleSide }));
      foam.rotation.x = -Math.PI / 2;
      foam.position.y = 0.12;
      group.add(foam);
      anims.push({ update: elapsed => {
        foam.scale.setScalar(1 + (elapsed * 0.35 % 1) * radius);
        (foam.material as THREE.MeshBasicMaterial).opacity = (1 - elapsed * 0.35 % 1) * 0.6;
      } });
      break;
    }
    case 'wildflower_bank': {
      const rand = mulberry32(feature.id * 59);
      const stemGeo = new THREE.CylinderGeometry(0.025, 0.03, 0.5, 5);
      const petalGeo = new THREE.SphereGeometry(0.12, 8, 6);
      for (let i = 0; i < 36; i++) {
        const angle = rand() * Math.PI * 2, distance = Math.sqrt(rand()) * radius;
        const x = Math.cos(angle) * distance, z = Math.sin(angle) * distance;
        const stem = new THREE.Mesh(stemGeo, matA);
        stem.position.set(x, 0.25, z);
        group.add(stem);
        const petals = new THREE.Mesh(petalGeo, matB);
        petals.position.set(x, 0.52, z);
        petals.scale.set(1.4, 0.5, 1.4);
        group.add(petals);
      }
      break;
    }
    case 'pond': {
      const rim = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.38, 6, 18), matB);
      rim.rotation.x = Math.PI / 2;
      rim.position.y = 0.08;
      group.add(rim);
      const water = new THREE.Mesh(
        new THREE.CircleGeometry(radius * 0.92, 18),
        flatStandard(primary === '#7ca25a' ? '#498e98' : primary, { roughness: 0.2, metalness: 0.18 }),
      );
      water.rotation.x = -Math.PI / 2;
      water.position.y = 0.06;
      water.receiveShadow = true;
      group.add(water);
      break;
    }
    case 'cliff': {
      for (let i = 0; i < 3; i += 1) {
        const tierR = radius * (1 - i * 0.24);
        const tierH = height * (0.45 - i * 0.08);
        const tier = new THREE.Mesh(
          new THREE.CylinderGeometry(tierR * 0.78, tierR, tierH, 7),
          i === 2 ? matA : matB,
        );
        tier.position.set((i - 1) * 0.35, tierH * 0.5 + i * (height * 0.28), 0);
        tier.castShadow = true;
        tier.receiveShadow = true;
        group.add(tier);
      }
      break;
    }
    case 'terrace': {
      const steps = 4;
      for (let i = 0; i < steps; i += 1) {
        const w = radius * (1 - i * 0.18);
        const h = height / steps;
        const slab = new THREE.Mesh(new THREE.CylinderGeometry(w, w, h, 10), i % 2 === 0 ? matA : matB);
        slab.position.y = h * (i + 0.5);
        slab.castShadow = true;
        slab.receiveShadow = true;
        group.add(slab);
      }
      break;
    }
    case 'arch': {
      const legDist = radius * 0.75;
      for (const side of [-1, 1]) {
        const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.72, height, 7), matB);
        pillar.position.set(side * legDist, height * 0.5, 0);
        pillar.rotation.z = side * 0.16;
        pillar.castShadow = true;
        group.add(pillar);
      }
      const arch = new THREE.Mesh(new THREE.TorusGeometry(legDist, 0.42, 7, 14, Math.PI), matA);
      arch.position.y = height * 0.85;
      arch.castShadow = true;
      group.add(arch);
      break;
    }
    case 'garden_grove': {
      const gRand = mulberry32(feature.id * 59);
      for (let i = 0; i < 5; i += 1) {
        const a = (i / 5) * Math.PI * 2 + gRand() * 0.4;
        const d = i === 0 ? 0 : radius * (0.4 + gRand() * 0.35);
        const h = height * (0.65 + gRand() * 0.45);
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.22, h * 0.5, 6), flatStandard('#6e5138'));
        trunk.position.set(Math.cos(a) * d, h * 0.25, Math.sin(a) * d);
        trunk.castShadow = true;
        group.add(trunk);
        const canopy = new THREE.Mesh(new THREE.IcosahedronGeometry(0.85 + gRand() * 0.45, 0), matA);
        canopy.position.set(Math.cos(a) * d, h * 0.68, Math.sin(a) * d);
        canopy.castShadow = true;
        group.add(canopy);
      }
      break;
    }
    case 'hill':
    default: {
      const mound = new THREE.Mesh(new THREE.ConeGeometry(radius, height * 1.4, 10), matA);
      mound.position.y = height * 0.45;
      mound.scale.set(1, 0.65, 1);
      mound.castShadow = true;
      mound.receiveShadow = true;
      group.add(mound);
      break;
    }
  }

  return group;
}

function buildCosmosFeature(feature: WorldFeature, anims: FeatureAnim[]): THREE.Group {
  const group = new THREE.Group();
  const orbitR = Math.max(26, Math.min(90, feature.spec.orbitRadius ?? (Math.hypot(feature.x, feature.z) || 46)));
  const elevation = Math.max(8, Math.min(68, feature.spec.elevation ?? (feature.y || 26)));
  const startAngle = feature.spec.angle ?? (feature.id * 1.25) % (Math.PI * 2);
  const speed = feature.spec.speed ?? 0.05;
  const size = Math.max(1, Math.min(12, feature.spec.size ?? 4));
  const color = feature.spec.color ?? '#f2d399';
  const secondary = feature.spec.secondaryColor ?? '#8fd0dc';
  const kind = feature.spec.bodyKind ?? 'moon';

  const body = new THREE.Group();
  body.position.set(Math.cos(startAngle) * orbitR, elevation, Math.sin(startAngle) * orbitR);

  const glowMat = new THREE.MeshBasicMaterial({ color, fog: false });
  glowMat.toneMapped = false;
  const secondaryMat = new THREE.MeshBasicMaterial({
    color: secondary,
    transparent: true,
    opacity: 0.7,
    side: THREE.DoubleSide,
    fog: false,
  });
  secondaryMat.toneMapped = false;

  switch (kind) {
    case 'ringed_planet': {
      const sphere = new THREE.Mesh(new THREE.IcosahedronGeometry(size * 0.6, 2), glowMat);
      body.add(sphere);
      const ring = new THREE.Mesh(new THREE.RingGeometry(size * 0.85, size * 1.45, 28), secondaryMat);
      ring.rotation.x = Math.PI / 2.4;
      ring.rotation.y = 0.35;
      body.add(ring);
      break;
    }
    case 'nebula': {
      const rand = mulberry32(feature.id * 71);
      for (let i = 0; i < 6; i += 1) {
        const cloud = new THREE.Mesh(
          new THREE.IcosahedronGeometry(size * (0.45 + rand() * 0.55), 1),
          new THREE.MeshBasicMaterial({
            color: i % 2 === 0 ? color : secondary,
            transparent: true,
            opacity: 0.24,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            fog: false,
          }),
        );
        cloud.position.set((rand() - 0.5) * size * 1.8, (rand() - 0.5) * size * 0.9, (rand() - 0.5) * size * 1.2);
        body.add(cloud);
      }
      break;
    }
    case 'comet': {
      const head = new THREE.Mesh(new THREE.IcosahedronGeometry(size * 0.35, 1), glowMat);
      body.add(head);
      const tail = new THREE.Mesh(
        new THREE.ConeGeometry(size * 0.28, size * 2.4, 8),
        new THREE.MeshBasicMaterial({
          color: secondary,
          transparent: true,
          opacity: 0.45,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          fog: false,
        }),
      );
      tail.position.set(-size * 1.15, size * 0.35, 0);
      tail.rotation.z = -Math.PI / 2.3;
      body.add(tail);
      break;
    }
    case 'constellation': {
      const cRand = mulberry32(feature.id * 37);
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i < 6; i += 1) {
        const p = new THREE.Vector3(
          (cRand() - 0.5) * size * 2.5,
          (cRand() - 0.5) * size * 2,
          (cRand() - 0.5) * size * 1.4,
        );
        pts.push(p);
        const star = new THREE.Mesh(new THREE.OctahedronGeometry(size * 0.16, 0), glowMat);
        star.position.copy(p);
        body.add(star);
      }
      const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
      const line = new THREE.Line(lineGeo, secondaryMat);
      body.add(line);
      break;
    }
    case 'station': {
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(size * 0.16, size * 0.16, size * 1.1, 8), glowMat);
      body.add(hub);
      const wheel = new THREE.Mesh(new THREE.TorusGeometry(size * 0.58, size * 0.08, 6, 18), secondaryMat);
      wheel.rotation.x = Math.PI / 2;
      body.add(wheel);
      break;
    }
    case 'sun_twin':
    case 'moon':
    default: {
      const orb = new THREE.Mesh(new THREE.SphereGeometry(size * 0.58, 16, 12), glowMat);
      body.add(orb);
      const halo = new THREE.Mesh(
        new THREE.SphereGeometry(size * 0.88, 14, 10),
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.18,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          fog: false,
        }),
      );
      body.add(halo);
      break;
    }
  }

  group.add(body);
  anims.push({
    update: (elapsed) => {
      const a = startAngle + elapsed * speed * 0.25;
      body.position.set(Math.cos(a) * orbitR, elevation + Math.sin(elapsed * 0.35 + startAngle) * 0.6, Math.sin(a) * orbitR);
      body.rotation.y += 0.004;
    },
  });
  return group;
}

function buildSettlementFeature(feature: WorldFeature, anims: FeatureAnim[]): THREE.Group {
  const group = new THREE.Group();
  group.position.set(feature.x, feature.y, feature.z);
  const style = feature.spec.settlementStyle ?? 'village';
  const radius = Math.max(3, Math.min(16, feature.spec.radius ?? 7));
  const density = Math.max(3, Math.min(20, feature.spec.density ?? 8));
  const primary = feature.spec.color ?? '#e8dcc4';
  const accent = feature.spec.secondaryColor ?? '#c98a3c';
  const wallMat = flatStandard(primary);
  const roofMat = flatStandard(accent);
  const stoneMat = flatStandard('#756f64');
  const glassMat = new THREE.MeshStandardMaterial({
    color: '#c4edf5',
    transparent: true,
    opacity: 0.42,
    roughness: 0.18,
    metalness: 0.25,
  });
  const rand = mulberry32(feature.id * 131 + 7);

  if (style === 'sky_city') {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius * 0.65, 1.2, 16), wallMat);
    base.position.y = -0.6;
    base.castShadow = true;
    group.add(base);
    anims.push({
      update: (elapsed) => {
        group.position.y = feature.y + Math.sin(elapsed * 0.55 + feature.id) * 0.35;
      },
    });
  } else {
    const plaza = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.95, radius, 0.22, 16), stoneMat);
    plaza.position.y = 0.11;
    plaza.receiveShadow = true;
    group.add(plaza);
  }

  for (let i = 0; i < density; i += 1) {
    const ang = (i / density) * Math.PI * 2 + rand() * 0.35;
    const dist = i === 0 ? 0 : radius * (0.3 + rand() * 0.52);
    const bx = Math.cos(ang) * dist;
    const bz = Math.sin(ang) * dist;

    if (style === 'colony_dome') {
      const r = i === 0 ? radius * 0.36 : 0.85 + rand() * 0.75;
      const dome = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), glassMat);
      dome.position.set(bx, 0.2, bz);
      group.add(dome);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.08, 6, 16), roofMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(bx, 0.22, bz);
      group.add(ring);
      const plant = new THREE.Mesh(new THREE.IcosahedronGeometry(r * 0.38, 0), flatStandard('#6e9d59'));
      plant.position.set(bx, r * 0.32, bz);
      group.add(plant);
    } else if (style === 'crystal_spire') {
      const h = i === 0 ? radius * 1.15 : 1.8 + rand() * 3.8;
      const w = i === 0 ? 0.95 : 0.45 + rand() * 0.4;
      const cMat = new THREE.MeshStandardMaterial({
        color: primary,
        emissive: new THREE.Color(accent),
        emissiveIntensity: 0.45,
        roughness: 0.2,
        flatShading: true,
      });
      const spire = new THREE.Mesh(new THREE.ConeGeometry(w, h, 6), cMat);
      spire.position.set(bx, h * 0.5 + 0.15, bz);
      spire.castShadow = true;
      group.add(spire);
    } else if (style === 'citadel' || style === 'sky_city') {
      const h = i === 0 ? 3.8 : 1.4 + rand() * 2.2;
      const w = i === 0 ? 1.8 : 0.75 + rand() * 0.5;
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(w * 0.85, w, h, 8), wallMat);
      tower.position.set(bx, h * 0.5 + 0.18, bz);
      tower.castShadow = true;
      tower.receiveShadow = true;
      group.add(tower);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(w * 1.08, 1.1, 8), roofMat);
      cap.position.set(bx, h + 0.7, bz);
      cap.castShadow = true;
      group.add(cap);
    } else {
      // village / harbor_town cottages
      const w = 0.8 + rand() * 0.65;
      const h = 0.75 + rand() * 0.65;
      const d = 0.8 + rand() * 0.65;
      const house = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
      house.position.set(bx, h * 0.5 + 0.2, bz);
      house.rotation.y = rand() * Math.PI;
      house.castShadow = true;
      house.receiveShadow = true;
      group.add(house);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(w, d) * 0.85, 0.75, 4), roofMat);
      roof.position.set(bx, h + 0.55, bz);
      roof.rotation.y = house.rotation.y + Math.PI / 4;
      roof.castShadow = true;
      group.add(roof);
    }
  }

  const cityGlow = new THREE.PointLight(accent, 1.8, Math.max(10, radius * 2.5), 1.8);
  cityGlow.position.set(0, 2.2, 0);
  group.add(cityGlow);
  return group;
}

/**
 * A road's centreline in the feature's local frame (origin = the endpoints' midpoint), as a gentle
 * quadratic curve bowed sideways by an amount seeded from the feature id so it never looks ruled.
 * Returns [] for a road without usable endpoints.
 */
export function roadCenterline(feature: Pick<WorldFeature, 'id' | 'spec'>): { x: number; z: number }[] {
  const { fromX, fromZ, toX, toZ } = feature.spec;
  if (![fromX, fromZ, toX, toZ].every((v) => typeof v === 'number' && Number.isFinite(v))) return [];
  const hx = (toX! - fromX!) / 2;
  const hz = (toZ! - fromZ!) / 2;
  const length = Math.hypot(hx, hz) * 2;
  if (length < 0.5) return [];
  const rand = mulberry32(feature.id * 173 + 29);
  // Perpendicular to the road, scaled to a gentle bow (at most ~4 units, less for short roads).
  const bow = (rand() - 0.5) * 2 * Math.min(4, length * 0.16);
  const cx = (-hz / (length / 2)) * bow;
  const cz = (hx / (length / 2)) * bow;
  const steps = Math.max(8, Math.min(80, Math.ceil(length / 1.2)));
  const points: { x: number; z: number }[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const a = (1 - t) * (1 - t);
    const b = 2 * (1 - t) * t;
    const c = t * t;
    points.push({ x: a * -hx + b * cx + c * hx, z: a * -hz + b * cz + c * hz });
  }
  return points;
}

/** A flat ribbon following `points`, lying just above the grass. */
function roadRibbonGeometry(points: { x: number; z: number }[], width: number, y: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  const half = width / 2;
  for (let i = 0; i < points.length; i += 1) {
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(points.length - 1, i + 1)];
    const tx = next.x - prev.x;
    const tz = next.z - prev.z;
    const len = Math.hypot(tx, tz) || 1;
    const nx = -tz / len;
    const nz = tx / len;
    const p = points[i];
    positions.push(p.x + nx * half, y, p.z + nz * half, p.x - nx * half, y, p.z - nz * half);
    if (i > 0) {
      const base = (i - 1) * 2;
      indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** Evenly spaced stations (position + heading) every `spacing` units of arc length along the path. */
function stationsAlong(points: { x: number; z: number }[], spacing: number, offset: number): { x: number; z: number; nx: number; nz: number }[] {
  const out: { x: number; z: number; nx: number; nz: number }[] = [];
  let carried = spacing - offset;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    const seg = Math.hypot(b.x - a.x, b.z - a.z);
    if (seg <= 0) continue;
    const nx = -(b.z - a.z) / seg;
    const nz = (b.x - a.x) / seg;
    while (carried + seg >= spacing) {
      const t = (spacing - carried) / seg;
      out.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, nx, nz });
      carried -= spacing;
    }
    carried += seg;
  }
  return out;
}

function buildRoadFeature(feature: WorldFeature, anims: FeatureAnim[]): THREE.Group {
  const group = new THREE.Group();
  group.position.set(feature.x, feature.y, feature.z);
  const points = roadCenterline(feature);
  if (points.length < 2) return group;
  const style = feature.spec.roadStyle ?? 'lantern_road';
  const width = Math.max(1, Math.min(3, feature.spec.width ?? 1.8));
  const rand = mulberry32(feature.id * 59 + 3);
  // Lifted off the ground plane and pulled forward in depth so it never z-fights the grass.
  const groundMat = (color: string, layer = 1) =>
    flatStandard(color, { polygonOffset: true, polygonOffsetFactor: -2 * layer, polygonOffsetUnits: -2 * layer });

  if (style === 'stepping_stones') {
    const stoneGeo = new THREE.CylinderGeometry(1, 1.08, 0.1, 7);
    const stoneMat = flatStandard(feature.spec.color ?? '#9a948a');
    for (const s of stationsAlong(points, 1.15, 0.5)) {
      const r = width * (0.26 + rand() * 0.1);
      const side = (rand() - 0.5) * width * 0.3;
      const stone = new THREE.Mesh(stoneGeo, stoneMat);
      stone.position.set(s.x + s.nx * side, 0.05, s.z + s.nz * side);
      stone.scale.set(r, 1, r * (0.8 + rand() * 0.25));
      stone.rotation.y = rand() * Math.PI;
      stone.receiveShadow = true;
      group.add(stone);
    }
    return group;
  }

  const ribbonColor = feature.spec.color ?? (style === 'gravel_path' ? '#cdbb98' : '#a08c72');
  const ribbon = new THREE.Mesh(roadRibbonGeometry(points, width, 0.05), groundMat(ribbonColor));
  ribbon.receiveShadow = true;
  group.add(ribbon);

  if (style === 'lantern_road') {
    // A darker cobble band down the middle so it reads as a paved road, not a dirt track.
    const band = new THREE.Mesh(roadRibbonGeometry(points, width * 0.55, 0.06), groundMat('#8a7560', 2));
    band.receiveShadow = true;
    group.add(band);

    // Lanterns on alternating sides every ~6 units: emissive glass + a glow sprite, no dynamic lights.
    const glowColor = feature.spec.secondaryColor ?? '#ffcf7a';
    const postGeo = new THREE.CylinderGeometry(0.05, 0.07, 1.1, 5);
    const postMat = flatStandard('#4a3a2c');
    const lampGeo = new THREE.BoxGeometry(0.22, 0.26, 0.22);
    const lampMat = new THREE.MeshStandardMaterial({ color: glowColor, emissive: glowColor, emissiveIntensity: 1.6, roughness: 0.4 });
    const halos: THREE.Sprite[] = [];
    stationsAlong(points, 6, 3).forEach((s, i) => {
      const side = (i % 2 === 0 ? 1 : -1) * (width / 2 + 0.25);
      const px = s.x + s.nx * side;
      const pz = s.z + s.nz * side;
      const post = new THREE.Mesh(postGeo, postMat);
      post.position.set(px, 0.55, pz);
      group.add(post);
      const lamp = new THREE.Mesh(lampGeo, lampMat);
      lamp.position.set(px, 1.2, pz);
      group.add(lamp);
      const halo = createGlowHalo(glowColor, 1.1, 0.5);
      halo.position.set(px, 1.2, pz);
      group.add(halo);
      halos.push(halo);
    });
    if (halos.length > 0) {
      anims.push({
        update: (elapsed) => {
          halos.forEach((halo, i) => {
            (halo.material as THREE.SpriteMaterial).opacity = 0.42 + Math.sin(elapsed * 1.7 + i * 1.3 + feature.id) * 0.1;
          });
        },
      });
    }
  }
  return group;
}

export function buildWorldFeaturesGroup(
  features: WorldFeature[],
  worldState?: WorldState,
): {
  group: THREE.Group;
  animate: (elapsed: number, dt: number) => void;
} {
  const group = new THREE.Group();
  const anims: FeatureAnim[] = [];

  for (const feature of features) {
    if (feature.kind === 'island') group.add(buildIslandFeature(feature, anims));
    else if (feature.kind === 'cavern') group.add(buildCavernFeature(feature, anims));
    else if (feature.kind === 'sculpt') group.add(buildSculptFeature(feature, anims));
    else if (feature.kind === 'cosmos') group.add(buildCosmosFeature(feature, anims));
    else if (feature.kind === 'settlement') group.add(buildSettlementFeature(feature, anims));
    else if (feature.kind === 'road') group.add(buildRoadFeature(feature, anims));
  }

  if (worldState?.auroraColor) {
    const auroraMat = new THREE.MeshBasicMaterial({
      color: worldState.auroraColor,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    auroraMat.toneMapped = false;
    const ribbon = new THREE.Mesh(new THREE.CylinderGeometry(44, 48, 13, 36, 1, true, 0, Math.PI * 1.15), auroraMat);
    ribbon.position.set(0, 34, -10);
    ribbon.rotation.z = 0.14;
    group.add(ribbon);
    anims.push({
      update: (elapsed) => {
        ribbon.rotation.y = Math.sin(elapsed * 0.12) * 0.22;
        auroraMat.opacity = 0.2 + Math.sin(elapsed * 0.7) * 0.07;
      },
    });
  }

  if (worldState?.planetaryRing) {
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#e6d8bd',
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
      fog: false,
    });
    ringMat.toneMapped = false;
    const skyRing = new THREE.Mesh(new THREE.RingGeometry(58, 66, 48), ringMat);
    skyRing.position.set(0, 4, 0);
    skyRing.rotation.x = Math.PI / 2.85;
    skyRing.rotation.y = 0.3;
    group.add(skyRing);
  }

  return {
    group,
    animate: (elapsed, dt) => {
      for (const anim of anims) anim.update(elapsed, dt);
    },
  };
}
