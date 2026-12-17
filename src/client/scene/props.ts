import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { Artifact, Creation, Note, ObjectCreationSpec, Offering, Project } from '../../shared/types';
import type { ProjectileSpec } from '../../shared/interactive';
import { OFFERINGS, PLACES, PROJECT_KINDS, type PlaceId } from '../../shared/catalog';
import { canvasTexture, flatStandard, mulberry32, pick, visualSpanScale } from './utils';
import { anchorWorldPosition, creationYaw } from './creation-drag';
import { kioskScreenTexture } from './signs';

const gltfLoader = new GLTFLoader();

/** Loads a generated GLB into `target`, normalized so its longest dimension is ~3.2u and grounded at y=0. */
function loadMeshInto(target: THREE.Group, creation: Creation): void {
  if (!creation.meshUrl) return;
  gltfLoader
    .loadAsync(creation.meshUrl)
    .then((gltf) => {
      const model = gltf.scene;
      const box = new THREE.Box3().setFromObject(model);
      if (box.isEmpty()) return;
      const size = box.getSize(new THREE.Vector3());
      const maxDim = Math.max(size.x, size.y, size.z);
      if (maxDim > 0.001) model.scale.setScalar(3.2 / maxDim);
      const inner = new THREE.Group();
      inner.add(model);
      const fitted = new THREE.Box3().setFromObject(inner);
      if (!fitted.isEmpty()) inner.position.y -= fitted.min.y;
      model.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.castShadow = true;
          mesh.receiveShadow = true;
        }
      });
      target.add(inner);
    })
    .catch(() => {
      // Placeholder stays empty; the creation modal describes the piece.
    });
}

function faceCenterRotation(x: number, z: number): number {
  return Math.atan2(-x, -z);
}

function boxMesh(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  options: { cast?: boolean; rz?: number; rx?: number } = {},
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  if (options.rz) mesh.rotation.z = options.rz;
  if (options.rx) mesh.rotation.x = options.rx;
  mesh.castShadow = options.cast ?? true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function cylinderMesh(
  parent: THREE.Object3D,
  rt: number,
  rb: number,
  h: number,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  options: { cast?: boolean; rx?: number; rz?: number; segments?: number } = {},
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, options.segments ?? 8), material);
  mesh.position.set(x, y, z);
  if (options.rx) mesh.rotation.x = options.rx;
  if (options.rz) mesh.rotation.z = options.rz;
  mesh.castShadow = options.cast ?? true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function safeColor(value: string | undefined, fallback: string): string {
  return value && /^#[0-9a-fA-F]{6}$/.test(value) ? value : fallback;
}

function wrappedLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ');
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth) {
      line = test;
    } else {
      if (line) lines.push(line);
      line = word;
      if (lines.length >= maxLines) break;
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  else if (line && lines.length === maxLines) {
    lines[maxLines - 1] = `${lines[maxLines - 1].replace(/\s+\S*$/, '')}…`;
  }
  if (lines.length > maxLines) lines.length = maxLines;
  return lines;
}

// ---------------------------------------------------------------------------
// NOTES

function noteTexture(note: Note): THREE.CanvasTexture {
  return canvasTexture(256, 340, (ctx) => {
    ctx.fillStyle = '#f7eedb';
    ctx.fillRect(0, 0, 256, 340);
    // Slightly darker edge, like paper.
    ctx.strokeStyle = 'rgba(150, 120, 80, 0.28)';
    ctx.lineWidth = 3;
    ctx.strokeRect(1.5, 1.5, 253, 337);
    // Tiny corner fold.
    ctx.fillStyle = '#eadcc2';
    ctx.beginPath();
    ctx.moveTo(256, 0);
    ctx.lineTo(256, 28);
    ctx.lineTo(228, 0);
    ctx.closePath();
    ctx.fill();

    const name = (note.visitorName || 'a visitor').slice(0, 24);
    ctx.fillStyle = '#5c4d3d';
    ctx.font = 'italic 600 24px Georgia, "Times New Roman", serif';
    ctx.textBaseline = 'top';
    ctx.fillText(name, 20, 22);

    ctx.fillStyle = '#3b352c';
    ctx.font = '22px Georgia, "Times New Roman", serif';
    const lines = wrappedLines(ctx, note.body, 216, note.sketch ? 3 : 7);
    lines.forEach((line, i) => ctx.fillText(line, 20, 72 + i * 30));

    if (note.sketch && note.sketch.strokes.length > 0) {
      ctx.save();
      ctx.translate(48, 184);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.48)';
      ctx.fillRect(0, 0, 160, 120);
      ctx.strokeStyle = 'rgba(130, 108, 76, 0.25)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(0, 0, 160, 120);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 3;
      for (const stroke of note.sketch.strokes) {
        if (stroke.points.length < 2) continue;
        ctx.strokeStyle = stroke.color;
        ctx.beginPath();
        ctx.moveTo(stroke.points[0][0], stroke.points[0][1]);
        for (let i = 1; i < stroke.points.length; i += 1) {
          ctx.lineTo(stroke.points[i][0], stroke.points[i][1]);
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.fillStyle = 'rgba(110, 85, 55, 0.35)';
    ctx.fillRect(20, 318, 80, 2);
    ctx.fillStyle = 'rgba(110, 85, 55, 0.28)';
    ctx.font = 'italic 16px Georgia, "Times New Roman", serif';
    ctx.fillText('for ' + (note.visitorName ? 'PopPop' : 'anyone'), 20, 310);
  });
}

export function buildNotesGroup(notes: Note[]): THREE.Group {
  const group = new THREE.Group();
  const { feature } = PLACES.notice_post;
  group.position.set(feature.x, 0, feature.z);
  group.rotation.y = faceCenterRotation(feature.x, feature.z);
  const latest = notes.slice(-10);
  latest.forEach((note, index) => {
    const col = index % 5;
    const row = Math.floor(index / 5);
    const x = (col - 2) * 0.5;
    const y = row === 0 ? 1.98 : 1.37;
    const plane = new THREE.Mesh(
      new THREE.PlaneGeometry(0.44, 0.58),
      new THREE.MeshBasicMaterial({ map: noteTexture(note), side: THREE.DoubleSide }),
    );
    (plane.material as THREE.MeshBasicMaterial).toneMapped = false;
    plane.position.set(x, y, 0.12);
    plane.rotation.z = (((note.id * 37) % 11) - 5) * 0.009;
    plane.userData = { kind: 'note', id: note.id };
    group.add(plane);

    const pin = new THREE.Mesh(new THREE.SphereGeometry(0.028, 6, 5), flatStandard('#b8624f'));
    pin.position.set(x, y + 0.24, 0.135);
    pin.castShadow = false;
    group.add(pin);
  });
  return group;
}

// ---------------------------------------------------------------------------
// OFFERINGS

function buildOfferingProp(item: string): THREE.Group {
  const group = new THREE.Group();
  const def = OFFERINGS[item as keyof typeof OFFERINGS];
  const accent = def?.accent ?? '#d0b48a';
  switch (item) {
    case 'pebble': {
      const pebble = new THREE.Mesh(new THREE.IcosahedronGeometry(0.16, 1), flatStandard('#8d99a6'));
      pebble.scale.set(1.2, 0.65, 0.95);
      pebble.position.y = 0.1;
      group.add(pebble);
      break;
    }
    case 'berry': {
      const mat = flatStandard('#4f518e');
      for (const [x, y, z] of [
        [0, 0.1, 0],
        [0.11, 0.08, 0.05],
        [-0.09, 0.08, 0.06],
        [0.02, 0.18, -0.06],
      ] as [number, number, number][]) {
        const berry = new THREE.Mesh(new THREE.SphereGeometry(0.085, 8, 6), mat);
        berry.position.set(x, y, z);
        group.add(berry);
      }
      const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.14, 4), flatStandard('#6b9656'));
      leaf.position.set(0.03, 0.27, 0);
      leaf.rotation.z = 0.6;
      group.add(leaf);
      break;
    }
    case 'flower': {
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.02, 0.34, 4), flatStandard('#5f8548'));
      stem.position.y = 0.17;
      group.add(stem);
      const petalMat = flatStandard(accent);
      for (let i = 0; i < 6; i += 1) {
        const angle = (i / 6) * Math.PI * 2;
        const petal = new THREE.Mesh(new THREE.SphereGeometry(0.075, 6, 4), petalMat);
        petal.scale.set(1, 0.5, 1.2);
        petal.position.set(Math.cos(angle) * 0.08, 0.36, Math.sin(angle) * 0.08);
        petal.rotation.y = -angle;
        group.add(petal);
      }
      const center = new THREE.Mesh(new THREE.IcosahedronGeometry(0.045, 0), flatStandard('#7e5a2c'));
      center.position.y = 0.38;
      group.add(center);
      break;
    }
    case 'feather': {
      const feather = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 6), flatStandard('#e8d8bd'));
      feather.scale.set(0.22, 0.42, 0.5);
      feather.position.set(0.04, 0.16, 0);
      feather.rotation.x = 1.1;
      feather.rotation.z = 0.35;
      group.add(feather);
      const quill = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.016, 0.4, 4), flatStandard('#cdb38f'));
      quill.position.set(-0.03, 0.14, 0.01);
      quill.rotation.x = 1.1;
      quill.rotation.z = -0.8;
      group.add(quill);
      break;
    }
    case 'shell': {
      const shell = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 6), flatStandard('#f0d2c0'));
      shell.scale.set(1, 0.65, 1.25);
      shell.position.y = 0.09;
      shell.rotation.y = 0.5;
      group.add(shell);
      const spiral = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.025, 5, 10, Math.PI * 1.5), flatStandard('#d99f86'));
      spiral.position.set(0, 0.2, 0);
      spiral.rotation.x = Math.PI / 2;
      group.add(spiral);
      break;
    }
    case 'ribbon': {
      const ribbonMat = flatStandard(accent);
      for (const side of [-1, 1]) {
        const loop = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.038, 5, 10), ribbonMat);
        loop.scale.set(1, 0.65, 0.4);
        loop.position.set(side * 0.11, 0.16, 0);
        loop.rotation.z = side * 0.5;
        group.add(loop);
        const tail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.24, 0.02), ribbonMat);
        tail.position.set(side * 0.07, 0.05, 0.02);
        tail.rotation.z = side * 0.35;
        group.add(tail);
      }
      const knot = new THREE.Mesh(new THREE.SphereGeometry(0.055, 6, 5), flatStandard('#b9636f'));
      knot.position.y = 0.18;
      group.add(knot);
      break;
    }
    case 'honeycake': {
      const cake = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.18, 0.16, 10), flatStandard('#d99a4a'));
      cake.position.y = 0.09;
      group.add(cake);
      const icing = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.05, 10), flatStandard('#f0c274'));
      icing.position.y = 0.185;
      group.add(icing);
      const berry = new THREE.Mesh(new THREE.SphereGeometry(0.045, 6, 5), flatStandard('#a84f4f'));
      berry.position.y = 0.23;
      group.add(berry);
      break;
    }
    case 'acorn': {
      const nut = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6), flatStandard('#a9744f'));
      nut.scale.y = 1.25;
      nut.position.y = 0.16;
      group.add(nut);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.145, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2), flatStandard('#74512f'));
      cap.position.y = 0.24;
      cap.scale.y = 0.65;
      group.add(cap);
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.025, 0.11, 4), flatStandard('#5f4529'));
      stem.position.y = 0.34;
      group.add(stem);
      break;
    }
    case 'wildflower_seed': {
      const packet = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.06, 0.26), flatStandard('#e8dec4'));
      packet.position.y = 0.04;
      packet.rotation.y = 0.3;
      group.add(packet);
      const sprout = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.16, 5), flatStandard('#7fa65a'));
      sprout.position.set(0.04, 0.13, 0);
      group.add(sprout);
      break;
    }
    case 'glow_moss': {
      const mat = new THREE.MeshStandardMaterial({
        color: '#5fa876',
        emissive: '#72c48c',
        emissiveIntensity: 0.75,
        roughness: 0.75,
        flatShading: true,
      });
      for (const [x, y, z, r] of [
        [0, 0.09, 0, 0.13],
        [0.11, 0.07, 0.05, 0.09],
        [-0.09, 0.08, -0.05, 0.1],
      ] as [number, number, number, number][]) {
        const tuft = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), mat);
        tuft.position.set(x, y, z);
        group.add(tuft);
      }
      break;
    }
    case 'colored_ink': {
      const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.22, 8), flatStandard('#384e77'));
      bottle.position.y = 0.11;
      group.add(bottle);
      const cork = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.05, 0.08, 7), flatStandard('#b48a5a'));
      cork.position.y = 0.25;
      group.add(cork);
      break;
    }
    case 'tinker_gear': {
      const gearMat = flatStandard('#c9964c');
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.038, 6, 12), gearMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.06;
      group.add(ring);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.06, 6), gearMat);
      hub.position.y = 0.06;
      group.add(hub);
      break;
    }
    default: {
      const blob = new THREE.Mesh(new THREE.IcosahedronGeometry(0.14, 0), flatStandard(accent));
      blob.position.y = 0.11;
      group.add(blob);
    }
  }
  group.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    }
  });
  return group;
}

export function buildOfferingsGroup(offerings: Offering[]): THREE.Group {
  const group = new THREE.Group();
  const { feature } = PLACES.offering_stone;
  group.position.set(feature.x, 1.005, feature.z);
  const latest = offerings.slice(-24);
  latest.forEach((offering, index) => {
    const prop = buildOfferingProp(offering.item);
    if (typeof offering.dropX === 'number' && typeof offering.dropZ === 'number') {
      // Dropped spatially on the grass where the visitor stood!
      prop.position.set(offering.dropX - feature.x, -1.0, offering.dropZ - feature.z);
      const glow = new THREE.Mesh(
        new THREE.RingGeometry(0.24, 0.34, 18),
        new THREE.MeshBasicMaterial({ color: '#f5d27a', transparent: true, opacity: 0.65, side: THREE.DoubleSide }),
      );
      glow.rotation.x = -Math.PI / 2;
      glow.position.y = 0.03;
      prop.add(glow);
      if (offering.hasPhoto || offering.imageData) {
        // Miniature framed polaroid easel beside the parcel
        const frame = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.46, 0.04), flatStandard('#f6efe0'));
        frame.position.set(0.32, 0.25, 0);
        frame.rotation.x = -0.18;
        frame.castShadow = true;
        prop.add(frame);
      }
    } else {
      const radius = 0.22 * Math.sqrt(index + 1);
      const angle = index * 2.39996 + 0.4;
      prop.position.set(Math.cos(angle) * radius, 0, Math.sin(angle) * radius);
    }
    prop.rotation.y = ((offering.id * 53) % 360) * (Math.PI / 180);
    prop.scale.setScalar(0.95);
    prop.userData = { kind: 'offering', id: offering.id };
    group.add(prop);
  });
  return group;
}

// ---------------------------------------------------------------------------
// NEST (home at the creature's favorite place)

export function buildNest(placeId: PlaceId, palette: string[]): THREE.Group {
  const group = new THREE.Group();
  const { feature } = PLACES[placeId] ?? PLACES.hollow;
  const len = Math.max(0.001, Math.hypot(feature.x, feature.z));
  const dirX = -feature.x / len;
  const dirZ = -feature.z / len;
  const sideX = -dirZ;
  const sideZ = dirX;
  group.position.set(feature.x + dirX * 1.6 + sideX * 1.4, 0, feature.z + dirZ * 1.6 + sideZ * 1.4);
  group.rotation.y = faceCenterRotation(feature.x, feature.z) + 0.4;

  const twigMat = flatStandard('#8a6642');
  const darkTwig = flatStandard('#6f5136');
  const cushion = flatStandard(safeColor(palette[1], '#f1c46b'));
  const rand = mulberry32(feature.x * 17 + feature.z * 31);

  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.42, 0.26, 10, 1, true), twigMat);
  bowl.position.y = 0.16;
  bowl.castShadow = true;
  bowl.material.side = THREE.DoubleSide;
  group.add(bowl);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.09, 6, 14), darkTwig);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.29;
  rim.castShadow = true;
  group.add(rim);
  const pillow = new THREE.Mesh(new THREE.SphereGeometry(0.5, 10, 6), cushion);
  pillow.scale.set(1, 0.22, 1);
  pillow.position.y = 0.2;
  pillow.castShadow = true;
  group.add(pillow);
  // stray twigs around the rim
  for (let i = 0; i < 10; i += 1) {
    const angle = (i / 10) * Math.PI * 2 + rand() * 0.4;
    const twig = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.03, 0.55, 4), i % 2 ? twigMat : darkTwig);
    twig.position.set(Math.cos(angle) * 0.72, 0.3 + rand() * 0.04, Math.sin(angle) * 0.72);
    twig.rotation.z = Math.cos(angle) * 1.15;
    twig.rotation.x = -Math.sin(angle) * 1.15;
    twig.castShadow = true;
    group.add(twig);
  }
  // a small leaf tucked in
  const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.3, 5), flatStandard('#6f9a5a'));
  leaf.position.set(0.4, 0.42, 0.3);
  leaf.rotation.z = 1.0;
  group.add(leaf);
  return group;
}

// ---------------------------------------------------------------------------
// PROJECTS

function titleTexture(title: string, palette: string[], subtitle?: string): THREE.CanvasTexture {
  return canvasTexture(512, 160, (ctx) => {
    ctx.fillStyle = '#ead9b9';
    ctx.fillRect(0, 0, 512, 160);
    ctx.strokeStyle = '#8a6743';
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, 502, 150);
    ctx.fillStyle = '#3a2e22';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (subtitle) {
      // One bold title line and a small "at <place>" line, both large enough to read on a phone.
      ctx.font = '700 46px Georgia, "Times New Roman", serif';
      const [line] = wrappedLines(ctx, title, 420, 1);
      ctx.fillText(line ?? title, 256, 64);
      ctx.fillStyle = '#6b5538';
      ctx.font = 'italic 600 28px Georgia, "Times New Roman", serif';
      ctx.fillText(subtitle, 256, 118);
    } else {
      ctx.font = '600 40px Georgia, "Times New Roman", serif';
      const lines = wrappedLines(ctx, title, 430, 2);
      lines.forEach((line, i) => ctx.fillText(line, 256, lines.length === 1 ? 84 : 58 + i * 46));
    }
    ctx.fillStyle = safeColor(palette[1], '#f1c46b');
    ctx.beginPath();
    ctx.arc(36, 80, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(476, 80, 8, 0, Math.PI * 2);
    ctx.fill();
  });
}

function projectPalette(palette: string[]): [string, string, string] {
  return [
    safeColor(palette[0], '#9bbf7a'),
    safeColor(palette[1], '#f1c46b'),
    safeColor(palette[2], '#3f4a3a'),
  ];
}

function projectGroup(kind: string, stage: number, totalStages: number, project: Project, palette: string[], dup: number): THREE.Group | null {
  const [p0, p1, p2] = projectPalette(palette);
  const pct = totalStages > 0 ? Math.min(1, Math.max(0, stage / totalStages)) : 0;
  const group = new THREE.Group();
  const wood = flatStandard('#8b6745');
  const woodDark = flatStandard('#6c5036');
  const stone = flatStandard('#8c8a80');
  const stoneDark = flatStandard('#77756c');

  const offsetDup = (baseX: number, baseZ: number, spacing = 1.9): [number, number] => {
    if (dup === 0) return [baseX, baseZ];
    const angle = dup * 2.1;
    return [baseX + Math.cos(angle) * spacing * dup * 0.7, baseZ + Math.sin(angle) * spacing * dup * 0.7];
  };

  switch (kind) {
    case 'garden_bed': {
      const [x, z] = offsetDup(PLACES.garden.feature.x + 3.9, PLACES.garden.feature.z - 0.3, 2.0);
      group.position.set(x, 0, z);
      boxMesh(group, 2.2, 0.24, 1.35, flatStandard('#5f4737'), 0, 0.18, 0, { cast: false });
      boxMesh(group, 2.2, 0.14, 0.14, wood, 0, 0.38, 0.68);
      boxMesh(group, 2.2, 0.14, 0.14, wood, 0, 0.38, -0.68);
      boxMesh(group, 0.14, 0.14, 1.35, wood, 1.1, 0.38, 0);
      boxMesh(group, 0.14, 0.14, 1.35, wood, -1.1, 0.38, 0);
      const rand = mulberry32(project.id * 13 + 5);
      const plantCount = Math.min(16, Math.round(3 + pct * 12));
      for (let i = 0; i < plantCount; i += 1) {
        const px = -0.85 + (i % 6) * 0.34;
        const pz = -0.38 + Math.floor(i / 6) * 0.38;
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.02, 0.32, 4), flatStandard('#5f8548'));
        stem.position.set(px, 0.48, pz);
        group.add(stem);
        if (i % 3 === 0) {
          const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.09, 0), flatStandard(i % 2 ? p0 : p1));
          head.position.set(px, 0.65, pz);
          head.castShadow = false;
          group.add(head);
        } else {
          const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.26, 5), flatStandard('#6f9a5a'));
          leaf.position.set(px, 0.6, pz);
          leaf.rotation.z = (rand() - 0.5) * 0.4;
          leaf.castShadow = false;
          group.add(leaf);
        }
      }
      break;
    }
    case 'cairn': {
      const [x, z] = offsetDup(PLACES.old_tree.feature.x + 2.9, PLACES.old_tree.feature.z - 0.8, 1.8);
      group.position.set(x, 0, z);
      group.rotation.y = faceCenterRotation(x, z);
      const stones = Math.max(0, Math.min(5, Math.ceil(pct * Math.max(3, totalStages))));
      let y = 0.18;
      const rand = mulberry32(project.id * 7 + 9);
      for (let i = 0; i < stones; i += 1) {
        const r = 0.5 - i * 0.07;
        const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), i % 2 === 0 ? stone : stoneDark);
        mesh.scale.set(1.15, 0.52, 1.0);
        mesh.position.set((rand() - 0.5) * 0.1, y, (rand() - 0.5) * 0.08);
        mesh.rotation.y = rand() * 3;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        group.add(mesh);
        y += 0.32;
      }
      if (stage >= totalStages) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.018, 0.5, 4), woodDark);
        pole.position.set(0, y + 0.22, 0);
        group.add(pole);
        const flag = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.28, 4), flatStandard(p1));
        flag.position.set(0.14, y + 0.4, 0);
        flag.rotation.z = -Math.PI / 2;
        flag.rotation.x = 0.4;
        group.add(flag);
      }
      break;
    }
    case 'bridge': {
      const { feature } = PLACES.pond;
      group.position.set(feature.x, 0.26, feature.z);
      const planks = Math.max(0, Math.round(pct * 5));
      for (let i = 0; i < planks; i += 1) {
        const plank = boxMesh(group, 0.62, 0.09, 1.25, i % 2 ? wood : flatStandard('#9b7750'), -2.8 + i * 1.4, 0, 0);
        plank.rotation.y = 0.04 * (i - 2);
      }
      if (stage >= totalStages) {
        for (const sideX of [-2.9, 2.9]) {
          for (const sideZ of [-0.6, 0.6]) {
            cylinderMesh(group, 0.05, 0.06, 0.8, woodDark, sideX, 0.36, sideZ, { segments: 5 });
          }
        }
      }
      break;
    }
    case 'lantern_post': {
      const [x, z] = offsetDup(PLACES.notice_post.feature.x + 2.1, PLACES.notice_post.feature.z + 0.7, 1.4);
      group.position.set(x, 0, z);
      cylinderMesh(group, 0.06, 0.09, 2.2, woodDark, 0, 1.1, 0, { segments: 6 });
      boxMesh(group, 0.6, 0.06, 0.06, woodDark, 0.2, 2.12, 0);
      if (stage >= 1) {
        const glowMat = new THREE.MeshStandardMaterial({
          color: p1,
          emissive: '#ffb45b',
          emissiveIntensity: 1.1,
          roughness: 0.5,
        });
        const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), glowMat);
        lantern.scale.y = 1.25;
        lantern.position.set(0.46, 1.92, 0);
        group.add(lantern);
        const light = new THREE.PointLight('#ffb45b', 2.0, 5, 2);
        light.position.set(0.46, 1.9, 0);
        group.add(light);
      }
      break;
    }
    case 'signpost': {
      const { feature } = PLACES.workshop;
      group.position.set(feature.x, 0, feature.z);
      group.rotation.y = faceCenterRotation(feature.x, feature.z);
      const localX = -2.75;
      const localZ = 1.1;
      cylinderMesh(group, 0.06, 0.09, 1.75, woodDark, localX, 0.875, localZ, { segments: 6 });
      if (stage >= 1) {
        const boardMat = new THREE.MeshStandardMaterial({
          map: titleTexture(project.title, palette),
          roughness: 0.9,
        });
        const board = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 0.36), boardMat);
        board.position.set(localX, 1.48, localZ + 0.04);
        board.castShadow = true;
        board.userData = { kind: 'project', id: project.id };
        group.add(board);
        const back = new THREE.Mesh(new THREE.BoxGeometry(1.21, 0.42, 0.07), wood);
        back.position.set(localX, 1.48, localZ);
        group.add(back);
      }
      break;
    }
    case 'wind_chime': {
      const [x, z] = offsetDup(PLACES.old_tree.feature.x + 3.2, PLACES.old_tree.feature.z + 0.8, 1.8);
      group.position.set(x, 0, z);
      group.rotation.y = faceCenterRotation(x, z);
      cylinderMesh(group, 0.055, 0.075, 2.3, woodDark, -0.42, 1.15, 0, { segments: 6 });
      cylinderMesh(group, 0.055, 0.075, 2.3, woodDark, 0.42, 1.15, 0, { segments: 6 });
      boxMesh(group, 1.0, 0.07, 0.07, woodDark, 0, 2.28, 0);
      const chimeCount = Math.max(1, stage);
      for (let i = 0; i < chimeCount; i += 1) {
        const cx = -0.3 + i * (0.6 / Math.max(1, chimeCount - 1));
        const string = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.4, 4), flatStandard('#d8c7a2'));
        string.position.set(chimeCount === 1 ? 0 : cx, 2.02, 0);
        group.add(string);
        const chimeMat = flatStandard(i % 3 === 0 ? p1 : i % 3 === 1 ? p0 : '#d8c7a2');
        const chime = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.24, 5), chimeMat);
        chime.position.set(chimeCount === 1 ? 0 : cx, 1.68, 0);
        group.add(chime);
      }
      break;
    }
    case 'mural': {
      const { feature } = PLACES.workshop;
      group.position.set(feature.x, 0, feature.z);
      group.rotation.y = faceCenterRotation(feature.x, feature.z);
      const texture = canvasTexture(512, 288, (ctx) => {
        ctx.fillStyle = '#f0e2c7';
        ctx.fillRect(0, 0, 512, 288);
        const revealed = Math.max(0, Math.floor(512 * pct));
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, revealed, 288);
        ctx.clip();
        const rand = mulberry32(project.id * 11 + 3);
        for (let i = 0; i < 14; i += 1) {
          ctx.fillStyle = [p0, p1, p2, '#e8d4b2', '#c26b58'][i % 5];
          ctx.globalAlpha = 0.5 + rand() * 0.4;
          ctx.beginPath();
          const cx = rand() * 512;
          const cy = rand() * 288;
          const r = 25 + rand() * 75;
          if (i % 3 === 0) {
            ctx.arc(cx, cy, r, 0, Math.PI * 2);
          } else if (i % 3 === 1) {
            ctx.ellipse(cx, cy, r * 1.4, r * 0.6, rand() * 3, 0, Math.PI * 2);
          } else {
            ctx.rect(cx - r, cy - r * 0.4, r * 2, r * 0.8);
          }
          ctx.fill();
        }
        ctx.globalAlpha = 1;
        // a horizon-ish band
        ctx.fillStyle = 'rgba(60, 50, 38, 0.12)';
        ctx.fillRect(0, 200, 512, 88);
        ctx.restore();
        if (pct < 1) {
          ctx.fillStyle = 'rgba(240, 226, 199, 0.75)';
          ctx.fillRect(revealed, 0, 512 - revealed, 288);
        }
      });
      texture.colorSpace = THREE.SRGBColorSpace;
      const mural = new THREE.Mesh(
        new THREE.PlaneGeometry(2.55, 1.43),
        new THREE.MeshStandardMaterial({ map: texture, roughness: 0.9 }),
      );
      mural.position.set(0, 1.42, -1.44);
      mural.castShadow = false;
      group.add(mural);
      boxMesh(group, 2.72, 0.1, 0.08, wood, 0, 2.16, -1.49);
      boxMesh(group, 2.72, 0.1, 0.08, wood, 0, 0.68, -1.49);
      boxMesh(group, 0.1, 1.56, 0.08, wood, -1.32, 1.42, -1.49);
      boxMesh(group, 0.1, 1.56, 0.08, wood, 1.32, 1.42, -1.49);
      break;
    }
    default:
      return null;
  }
  return group;
}

export function buildProjectsGroup(projects: Project[], palette: string[]): THREE.Group {
  const container = new THREE.Group();
  const counts = new Map<string, number>();
  for (const project of projects) {
    if (project.status === 'abandoned' && project.currentStage === 0) continue;
    if (project.currentStage === 0 && project.status !== 'active') continue;
    const dup = counts.get(project.kind) ?? 0;
    counts.set(project.kind, dup + 1);
    const group = projectGroup(project.kind, project.currentStage, project.stages.length, project, palette, dup);
    if (group) container.add(group);
  }
  return container;
}

// A few exported helpers for hover/labels in the future.
export { PROJECT_KINDS };
export type { Artifact };


// ---------------------------------------------------------------------------
// atelier creations

interface CreationAnimationEntry {
  mesh: THREE.Mesh;
  type: 'spin' | 'bob' | 'pulse' | 'orbit' | 'sway' | 'float' | 'none';
  speed: number;
  phase: number;
  basePosition: THREE.Vector3;
  baseRotation: THREE.Euler;
  baseScale: THREE.Vector3;
}

function createWedgeGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.5, -0.5);
  s.lineTo(0.5, -0.5);
  s.lineTo(0, 0.5);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false });
  geo.translate(0, 0, -0.5);
  geo.computeVertexNormals();
  return geo;
}

function unitGeometry(type: string): THREE.BufferGeometry {
  switch (type) {
    case 'box':
      return new THREE.BoxGeometry(1, 1, 1);
    case 'sphere':
      return new THREE.SphereGeometry(0.5, 18, 12);
    case 'cone':
      return new THREE.ConeGeometry(0.5, 1, 12);
    case 'cylinder':
      return new THREE.CylinderGeometry(0.5, 0.5, 1, 14);
    case 'torus':
      return new THREE.TorusGeometry(0.5, 0.16, 8, 18);
    case 'octa':
      return new THREE.OctahedronGeometry(0.5, 0);
    case 'dodeca':
      return new THREE.DodecahedronGeometry(0.5, 0);
    case 'ring': {
      const geo = new THREE.TorusGeometry(0.5, 0.08, 6, 20);
      geo.rotateX(Math.PI / 2);
      return geo;
    }
    case 'capsule':
      return new THREE.CapsuleGeometry(0.28, 0.44, 6, 10);
    case 'plane':
      return new THREE.BoxGeometry(1, 0.04, 1);
    case 'wedge':
      return createWedgeGeometry();
    case 'icosa':
    default:
      return new THREE.IcosahedronGeometry(0.5, 1);
  }
}

function buildObjectCreation(spec: ObjectCreationSpec, creation: Creation, animations: CreationAnimationEntry[]): THREE.Group {
  const group = new THREE.Group();
  const inner = new THREE.Group();
  group.add(inner);
  spec.shapes.forEach((shape, index) => {
    const material = flatStandard(shape.color, {
      emissive: shape.emissive ? new THREE.Color(shape.emissive) : new THREE.Color('#000000'),
      emissiveIntensity: shape.emissiveIntensity ?? (shape.emissive ? 0.7 : 0),
      transparent: (shape.opacity ?? 1) < 1,
      opacity: shape.opacity ?? 1,
      roughness: 0.82,
      metalness: 0.03,
    });
    const mesh = new THREE.Mesh(unitGeometry(shape.type), material);
    mesh.position.set(shape.position[0], shape.position[1], shape.position[2]);
    const rotation = shape.rotation ?? [0, 0, 0];
    mesh.rotation.set(rotation[0], rotation[1], rotation[2]);
    mesh.scale.set(shape.scale[0], shape.scale[1], shape.scale[2]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = { ...(shape.part ? { part: shape.part } : {}), baseEmissive: material.emissiveIntensity };
    inner.add(mesh);
    if ((shape.animation && shape.animation !== 'none') || shape.emissive) {
      animations.push({
        mesh,
        type: shape.animation && shape.animation !== 'none' ? shape.animation : 'none',
        speed: shape.speed ?? 0.8,
        phase: index * 1.37,
        basePosition: mesh.position.clone(),
        baseRotation: mesh.rotation.clone(),
        baseScale: mesh.scale.clone(),
      });
    }
  });
  const allLights = [...(spec.light ? [spec.light] : []), ...(spec.lights ?? [])].slice(0, 4);
  for (const l of allLights) {
    const light = new THREE.PointLight(l.color, l.intensity, l.distance ?? 12, 2);
    light.position.set(l.position[0], l.position[1], l.position[2]);
    light.userData = { baseIntensity: l.intensity };
    inner.add(light);
  }
  // Grounding + sanity scale: authors work center-origin, so pieces often sink slightly or hover.
  // Shift (never resculpt) into contact unless the piece is deliberately floating/orbiting or
  // deliberately underground (bottom far below zero). Oversized spans are scaled down whole.
  const box = new THREE.Box3().setFromObject(inner);
  if (!box.isEmpty()) {
    const size = box.getSize(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z);
    const spanScale = visualSpanScale(maxDim);
    if (spanScale < 1) inner.scale.setScalar(spanScale);
    const fitted = new THREE.Box3().setFromObject(inner);
    const hasFloaty = spec.shapes.some((s) => s.animation === 'float' || s.animation === 'orbit');
    if (!hasFloaty) {
      if (fitted.min.y < -0.02 && fitted.min.y > -2.5) inner.position.y -= fitted.min.y;
      else if (fitted.min.y > 0.35 && fitted.min.y < 4) inner.position.y -= fitted.min.y;
    }
  }
  group.userData = { kind: 'creation', id: creation.id };
  return group;
}

function buildWebInstallation(creation: Creation): THREE.Group {
  const group = new THREE.Group();
  const wood = flatStandard('#7e5c3d');
  const woodDark = flatStandard('#5f462f');
  const accent = flatStandard(creation.accent);
  // A painted lantern face that glows softly, rather than a flat panel of accent colour.
  const screenTex = kioskScreenTexture(safeColor(creation.accent, '#f1c46b'));
  const screenMat = new THREE.MeshStandardMaterial({
    map: screenTex,
    emissive: new THREE.Color('#ffffff'),
    emissiveMap: screenTex,
    emissiveIntensity: 0.55,
    roughness: 0.5,
    metalness: 0.1,
  });
  const base = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.22, 1.1), woodDark);
  base.position.y = 0.12;
  base.castShadow = true;
  base.receiveShadow = true;
  group.add(base);
  for (const x of [-1.05, 1.05]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.17, 2.35, 0.2), wood);
    post.position.set(x, 1.25, 0);
    post.castShadow = true;
    group.add(post);
  }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(2.45, 0.14, 0.25), woodDark);
  beam.position.set(0, 2.48, 0);
  beam.castShadow = true;
  group.add(beam);
  // A little gathered roof, like a shrine to the thing inside.
  const roofMat = flatStandard(creation.accent, { roughness: 0.7 });
  for (const side of [-1, 1]) {
    const roofSide = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.1, 0.85), roofMat);
    roofSide.position.set(side * 0.6, 2.72, 0);
    roofSide.rotation.z = side * -0.38;
    roofSide.castShadow = true;
    group.add(roofSide);
  }
  const frame = new THREE.Mesh(new THREE.BoxGeometry(2.0, 1.66, 0.14), woodDark);
  frame.position.set(0, 1.42, 0.02);
  frame.castShadow = true;
  group.add(frame);
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.82, 1.48), screenMat);
  screen.position.set(0, 1.42, 0.1);
  group.add(screen);
  // glowing corner studs
  for (const x of [-0.91, 0.91]) {
    for (const y of [0.72, 2.12]) {
      const stud = new THREE.Mesh(new THREE.IcosahedronGeometry(0.055, 0), accent);
      stud.position.set(x, y, 0.115);
      group.add(stud);
    }
  }
  // Title plaque.
  const plaqueMat = new THREE.MeshStandardMaterial({
    map: titleTexture(
      creation.title,
      [creation.accent, creation.accent, '#2a2338'],
      `at ${PLACES[creation.anchor.place]?.name ?? 'the clearing'}`,
    ),
    roughness: 0.9,
  });
  const plaque = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.53), plaqueMat);
  plaque.position.set(0, 0.42, 0.12);
  group.add(plaque);
  // A small warm light inside the frame.
  const glow = new THREE.PointLight(creation.accent, 1.2, 4.5, 2);
  glow.position.set(0, 1.45, 0.5);
  group.add(glow);
  group.userData = { kind: 'creation', id: creation.id };
  return group;
}

export function buildCreationsGroup(
  creations: Creation[],
  /** Yaw the scene kept through a drag, by creation id (see `creationYaw`). */
  keptYaw?: ReadonlyMap<number, number>,
): {
  group: THREE.Group;
  animate: (elapsed: number, dt: number) => void;
} {
  const group = new THREE.Group();
  const animations: CreationAnimationEntry[] = [];
  for (const creation of creations) {
    const { x, y, z } = anchorWorldPosition(creation.anchor);
    let entry: THREE.Group;
    if (creation.kind === 'web') {
      entry = buildWebInstallation(creation);
    } else if (creation.kind === 'mesh') {
      entry = new THREE.Group();
      entry.userData = { kind: 'creation', id: creation.id };
      loadMeshInto(entry, creation);
    } else {
      entry = creation.spec ? buildObjectCreation(creation.spec, creation, animations) : new THREE.Group();
    }
    entry.position.set(x, y, z);
    // Web frames and place-anchored pieces face the clearing; free-coord builds keep authored axes.
    entry.rotation.y = creationYaw(creation, keptYaw?.get(creation.id));
    group.add(entry);
  }
  return {
    group,
    animate: (elapsed: number, dt: number) => {
      for (const anim of animations) {
        if (anim.type === 'spin') anim.mesh.rotation.y += dt * anim.speed * 0.8;
        else if (anim.type === 'bob') anim.mesh.position.y = anim.basePosition.y + Math.sin(elapsed * anim.speed + anim.phase) * 0.15;
        else if (anim.type === 'float') anim.mesh.position.y = anim.basePosition.y + Math.sin(elapsed * anim.speed * 0.7 + anim.phase) * 0.35;
        else if (anim.type === 'sway') {
          anim.mesh.rotation.z = anim.baseRotation.z + Math.sin(elapsed * anim.speed + anim.phase) * 0.12;
          anim.mesh.rotation.x = anim.baseRotation.x + Math.cos(elapsed * anim.speed * 0.8 + anim.phase) * 0.06;
        } else if (anim.type === 'orbit') {
          const r = Math.hypot(anim.basePosition.x, anim.basePosition.z);
          const baseA = Math.atan2(anim.basePosition.z, anim.basePosition.x);
          const a = baseA + elapsed * anim.speed * 0.6;
          anim.mesh.position.x = Math.cos(a) * r;
          anim.mesh.position.z = Math.sin(a) * r;
        } else if (anim.type === 'pulse') {
          const factor = 1 + Math.sin(elapsed * anim.speed * 1.6 + anim.phase) * 0.06;
          anim.mesh.scale.copy(anim.baseScale).multiplyScalar(factor);
        }
      }
      // Subtle emissive shimmer for anything glowing, even if it has no explicit animation.
      for (const anim of animations) {
        if (anim.type === 'none') {
          const material = anim.mesh.material as THREE.MeshStandardMaterial;
          const base = typeof anim.mesh.userData?.baseEmissive === 'number' ? anim.mesh.userData.baseEmissive : 0;
          if (material.emissive && base > 0) {
            material.emissiveIntensity = base * (0.8 + Math.sin(elapsed * 1.2 + anim.phase) * 0.2);
          }
        }
      }
    },
  };
}

/** A small, pooled-style projectile mesh for server-simulated launched entities. */
export function buildProjectileMesh(visual: ProjectileSpec): THREE.Mesh {
  const shape = visual.shape;
  let geometry: THREE.BufferGeometry;
  if (shape === 'box') geometry = new THREE.BoxGeometry(0.26, 0.26, 0.26);
  else if (shape === 'cone') geometry = new THREE.ConeGeometry(0.16, 0.36, 10);
  else if (shape === 'star') geometry = new THREE.OctahedronGeometry(0.22, 0);
  else if (shape === 'gem') geometry = new THREE.OctahedronGeometry(0.2, 0);
  else if (shape === 'acorn') geometry = new THREE.SphereGeometry(0.16, 10, 8);
  else if (shape === 'arrow') geometry = new THREE.ConeGeometry(0.06, 0.44, 6).rotateX(Math.PI / 2);
  else if (shape === 'pebble') geometry = new THREE.IcosahedronGeometry(0.17, 0);
  else geometry = new THREE.SphereGeometry(0.17, 14, 10);
  const material = new THREE.MeshStandardMaterial({
    color: visual.color,
    emissive: new THREE.Color(visual.emissive ?? '#000000'),
    emissiveIntensity: visual.emissive ? 1.1 : 0,
    roughness: 0.7,
    metalness: 0.05,
  });
  const mesh = new THREE.Mesh(geometry, material);
  const scale = Math.max(0.5, Math.min(2.4, visual.size / 0.22));
  mesh.scale.setScalar(scale);
  mesh.castShadow = true;
  return mesh;
}
