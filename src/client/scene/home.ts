import * as THREE from 'three';
import { OFFERINGS, type GrowthStage } from '../../shared/catalog';
import type { CreatureAbility, CreatureRecord, Offering } from '../../shared/types';
import { Creature } from './creature';
import { keepsakeColor } from './home-decor';
import type { HomeItem } from '../../shared/home';
import { disposeObject3D, flatStandard, mulberry32 } from './utils';

/**
 * Inside the Hollow: a small round burrow room, built far below the clearing and only
 * shown while a visitor has stepped through the door. Its shelves reflect the world:
 * one book per journal entry, gifts from the offering stone, and the latest painting.
 */
export const HOME_ORIGIN = new THREE.Vector3(0, -200, 0);
/** Where the camera stands just inside the door, and what it looks at, relative to HOME_ORIGIN. */
export const HOME_CAMERA = new THREE.Vector3(0.3, 2.2, 3.5);
export const HOME_TARGET = new THREE.Vector3(0, 0.95, -0.7);

const ROOM_RADIUS = 4.4;
const ROOM_HEIGHT_SCALE = 0.78;
const BED = new THREE.Vector3(-1.75, 0, -1.55);
const RESIDENT_AWAKE = new THREE.Vector3(0.55, 0, -0.35);

/** Places an object against the round wall at an angle (0 = the door), facing the room's centre. */
function againstWall(object: THREE.Object3D, angle: number, radius: number, y: number): void {
  object.position.set(Math.sin(angle) * radius, y, Math.cos(angle) * radius);
  object.rotation.y = angle + Math.PI;
}

function mesh(parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

export class HomeInterior {
  readonly group = new THREE.Group();
  private readonly lantern: THREE.PointLight;
  private readonly candle: THREE.PointLight;
  private readonly flame: THREE.Mesh;
  private readonly windowMat: THREE.MeshStandardMaterial;
  private readonly rugMat: THREE.MeshStandardMaterial;
  private readonly blanketMat: THREE.MeshStandardMaterial;
  private readonly paintingMat: THREE.MeshStandardMaterial;
  private paintingTexture: THREE.Texture | null = null;
  private paintingUrl: string | null = null;
  private readonly books = new THREE.Group();
  private booksCount = -1;
  private readonly keepsakes = new THREE.Group();
  private keepsakesSig = '';
  private resident: Creature | null = null;
  private residentSig = '';
  private residentSleeping = false;
  private readonly loader = new THREE.TextureLoader();

  constructor(private readonly scene: THREE.Scene) {
    this.group.position.copy(HOME_ORIGIN);
    this.group.visible = false;
    scene.add(this.group);

    const plaster = flatStandard('#d9c29a', { side: THREE.BackSide });
    const wood = flatStandard('#8b6542');
    const woodDark = flatStandard('#5f4330');
    const brass = flatStandard('#d4b06b', { metalness: 0.3, roughness: 0.5 });

    // The round room: a plastered dome over a plank floor, with root beams curving overhead.
    const dome = mesh(this.group, new THREE.SphereGeometry(ROOM_RADIUS, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), plaster);
    dome.scale.y = ROOM_HEIGHT_SCALE;
    dome.receiveShadow = true;
    const floor = mesh(this.group, new THREE.CircleGeometry(ROOM_RADIUS, 28), flatStandard('#9a7350'));
    floor.rotation.x = -Math.PI / 2;
    for (let i = 0; i < 6; i += 1) {
      const plank = mesh(this.group, new THREE.BoxGeometry(0.03, 0.005, ROOM_RADIUS * 2), woodDark, -3.75 + i * 1.5, 0.003, 0);
      plank.scale.z = Math.sqrt(Math.max(0.05, 1 - ((-3.75 + i * 1.5) / ROOM_RADIUS) ** 2));
    }
    const rootMat = flatStandard('#6d4c34');
    for (let i = 0; i < 4; i += 1) {
      const beam = mesh(
        this.group,
        new THREE.TorusGeometry(ROOM_RADIUS - 0.08, 0.08, 5, 28, Math.PI),
        rootMat,
      );
      beam.rotation.y = (i / 4) * Math.PI;
      beam.scale.y = ROOM_HEIGHT_SCALE;
    }

    // The door you came in by, and a round window that follows the time of day.
    const door = new THREE.Group();
    againstWall(door, 0, ROOM_RADIUS - 0.05, 0);
    door.rotation.y = 0;
    mesh(door, new THREE.CircleGeometry(0.72, 22), wood, 0, 0.82, 0).rotation.y = Math.PI;
    const frame = mesh(door, new THREE.TorusGeometry(0.74, 0.08, 6, 22), woodDark, 0, 0.82, -0.02);
    frame.rotation.y = Math.PI;
    mesh(door, new THREE.IcosahedronGeometry(0.05, 0), brass, -0.42, 0.78, -0.06);
    this.group.add(door);

    this.windowMat = new THREE.MeshStandardMaterial({ color: '#cfe6f0', emissive: '#bfe0f2', emissiveIntensity: 0.9 });
    const windowGroup = new THREE.Group();
    againstWall(windowGroup, 1.0, 3.55, 1.6);
    mesh(windowGroup, new THREE.CircleGeometry(0.42, 20), this.windowMat);
    mesh(windowGroup, new THREE.TorusGeometry(0.44, 0.06, 5, 20), wood, 0, 0, 0.01);
    mesh(windowGroup, new THREE.BoxGeometry(0.05, 0.86, 0.03), wood, 0, 0, 0.02);
    mesh(windowGroup, new THREE.BoxGeometry(0.86, 0.05, 0.03), wood, 0, 0, 0.02);
    this.group.add(windowGroup);

    // A rug in the creature's colours.
    this.rugMat = flatStandard('#c98a3c');
    const rug = mesh(this.group, new THREE.CircleGeometry(1.35, 20), this.rugMat, 0, 0.01, 0.2);
    rug.rotation.x = -Math.PI / 2;
    rug.scale.y = 0.8;
    const rugRing = mesh(this.group, new THREE.RingGeometry(1.05, 1.15, 20), flatStandard('#f8f2e6'), 0, 0.012, 0.2);
    rugRing.rotation.x = -Math.PI / 2;
    rugRing.scale.y = 0.8;

    // A mossy nest bed with a blanket.
    const bed = new THREE.Group();
    bed.position.copy(BED);
    const moss = mesh(bed, new THREE.TorusGeometry(0.85, 0.3, 7, 16), flatStandard('#6f8f4e'), 0, 0.22, 0);
    moss.rotation.x = -Math.PI / 2;
    moss.scale.z = 0.8;
    this.blanketMat = flatStandard('#9bbf7a');
    const blanket = mesh(bed, new THREE.CylinderGeometry(0.82, 0.82, 0.16, 16), this.blanketMat, 0, 0.14, 0);
    blanket.scale.z = 0.9;
    mesh(bed, new THREE.SphereGeometry(0.28, 10, 6), flatStandard('#f4ead6'), -0.35, 0.33, -0.45).scale.set(1.3, 0.55, 0.8);
    this.group.add(bed);

    // A little table with a teacup and a candle.
    const table = new THREE.Group();
    table.position.set(1.85, 0, -1.25);
    mesh(table, new THREE.CylinderGeometry(0.58, 0.58, 0.08, 12), wood, 0, 0.72, 0);
    mesh(table, new THREE.CylinderGeometry(0.09, 0.14, 0.7, 6), woodDark, 0, 0.35, 0);
    mesh(table, new THREE.CylinderGeometry(0.09, 0.07, 0.13, 10), flatStandard('#f2ead8'), 0.22, 0.83, 0.12);
    mesh(table, new THREE.CylinderGeometry(0.05, 0.05, 0.22, 8), flatStandard('#efe3c4'), -0.18, 0.87, -0.1);
    this.flame = mesh(
      table,
      new THREE.ConeGeometry(0.035, 0.1, 6),
      new THREE.MeshBasicMaterial({ color: '#ffd27a' }),
      -0.18,
      1.03,
      -0.1,
    );
    this.candle = new THREE.PointLight('#ffb15c', 1.6, 5, 2);
    this.candle.position.set(-0.18, 1.15, -0.1);
    table.add(this.candle);
    this.group.add(table);

    // A bookshelf: one book for each journal entry.
    const shelf = new THREE.Group();
    againstWall(shelf, 2.45, 3.25, 0);
    mesh(shelf, new THREE.BoxGeometry(1.8, 0.08, 0.36), wood, 0, 0.05, 0);
    for (const y of [0.62, 1.2, 1.78]) mesh(shelf, new THREE.BoxGeometry(1.8, 0.06, 0.36), wood, 0, y, 0);
    for (const x of [-0.92, 0.92]) mesh(shelf, new THREE.BoxGeometry(0.07, 1.9, 0.38), woodDark, x, 0.95, 0);
    mesh(shelf, new THREE.BoxGeometry(1.86, 1.9, 0.04), woodDark, 0, 0.95, -0.19);
    shelf.add(this.books);
    this.group.add(shelf);

    // The latest painting, framed on the back wall.
    const painting = new THREE.Group();
    againstWall(painting, Math.PI + 0.6, 3.55, 1.7);
    mesh(painting, new THREE.BoxGeometry(1.5, 1.16, 0.06), woodDark, 0, 0, -0.03);
    this.paintingMat = new THREE.MeshStandardMaterial({ color: '#efe3cd', roughness: 0.9 });
    mesh(painting, new THREE.PlaneGeometry(1.34, 1.0), this.paintingMat, 0, 0, 0.005);
    this.group.add(painting);

    // A keepsake shelf for gifts left on the offering stone.
    const keep = new THREE.Group();
    againstWall(keep, -1.25, 3.6, 1.25);
    mesh(keep, new THREE.BoxGeometry(1.7, 0.07, 0.34), wood);
    mesh(keep, new THREE.BoxGeometry(0.06, 0.3, 0.28), woodDark, -0.7, -0.17, -0.02);
    mesh(keep, new THREE.BoxGeometry(0.06, 0.3, 0.28), woodDark, 0.7, -0.17, -0.02);
    keep.add(this.keepsakes);
    this.group.add(keep);

    // A hanging lantern gives the room its warm light.
    mesh(this.group, new THREE.CylinderGeometry(0.012, 0.012, 0.6, 4), woodDark, 0, 3.05, 0);
    mesh(this.group, new THREE.IcosahedronGeometry(0.2, 0), new THREE.MeshBasicMaterial({ color: '#ffd48a' }), 0, 2.65, 0);
    this.lantern = new THREE.PointLight('#ffc27a', 9, 11, 1.6);
    this.lantern.position.set(0, 2.5, 0);
    this.group.add(this.lantern);
    const fill = new THREE.PointLight('#fff0d6', 2.5, 9, 1.8);
    fill.position.set(0, 1.6, 2.6);
    this.group.add(fill);
  }

  setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  setPalette(palette: string[]): void {
    this.rugMat.color.set(palette[1] ?? '#c98a3c');
    this.blanketMat.color.set(palette[0] ?? '#9bbf7a');
  }

  setJournalCount(count: number): void {
    const n = Math.max(0, Math.min(42, count));
    if (n === this.booksCount) return;
    this.booksCount = n;
    disposeObject3D(this.books);
    this.books.clear();
    const colors = ['#b4613e', '#273a2c', '#c98a3c', '#5d7c8a', '#7e5a3c', '#8f6b8e', '#a8b37a'];
    const rand = mulberry32(17);
    for (let i = 0; i < n; i += 1) {
      const row = Math.floor(i / 14);
      const col = i % 14;
      const h = 0.36 + rand() * 0.16;
      const book = mesh(
        this.books,
        new THREE.BoxGeometry(0.1, h, 0.26),
        flatStandard(colors[i % colors.length]),
        -0.78 + col * 0.12,
        0.09 + row * 0.58 + h / 2,
        0.02,
      );
      book.rotation.z = col === 13 ? -0.18 : (rand() - 0.5) * 0.04;
    }
  }

  /** Shows what the resident chose for the shelf; until it chooses anything, the most recent gifts. */
  setKeepsakes(offerings: Offering[], shelf: HomeItem[] = []): void {
    if (shelf.length) {
      const sig = `chosen:${shelf.map(i => `${i.id}:${i.kind}`).join(',')}`;
      if (sig === this.keepsakesSig) return;
      this.keepsakesSig = sig;
      disposeObject3D(this.keepsakes);
      this.keepsakes.clear();
      shelf.forEach((item, i) => {
        const color = item.kind === 'keepsake' ? keepsakeColor(item, offerings) : item.kind === 'lamp' ? '#ffd48a' : '#b08a5c';
        const trinket = mesh(this.keepsakes, item.kind === 'keepsake' ? new THREE.OctahedronGeometry(0.1, 0) : new THREE.CylinderGeometry(0.06, 0.08, 0.16, 7),
          flatStandard(color, { emissive: color, emissiveIntensity: item.kind === 'lamp' ? 0.8 : 0.2 }), -0.55 + i * 0.36, 0.12, 0.02);
        trinket.rotation.y = item.id;
      });
      return;
    }
    const recent = offerings.slice(-10);
    const sig = recent.map((o) => `${o.id}:${o.item}`).join(',');
    if (sig === this.keepsakesSig) return;
    this.keepsakesSig = sig;
    disposeObject3D(this.keepsakes);
    this.keepsakes.clear();
    recent.forEach((offering, i) => {
      const color = OFFERINGS[offering.item]?.accent ?? '#c98a3c';
      const trinket = mesh(
        this.keepsakes,
        new THREE.IcosahedronGeometry(0.07 + (offering.id % 3) * 0.015, 0),
        flatStandard(color, { emissive: color, emissiveIntensity: 0.12 }),
        -0.68 + i * 0.15,
        0.12,
        0.02,
      );
      trinket.rotation.set(offering.id, offering.id * 0.7, 0);
    });
  }

  setPainting(url: string | null): void {
    if (url === this.paintingUrl) return;
    this.paintingUrl = url;
    if (!url) {
      this.paintingMat.map = null;
      this.paintingMat.color.set('#efe3cd');
      this.paintingMat.needsUpdate = true;
      return;
    }
    this.loader.load(
      url,
      (texture) => {
        if (this.paintingUrl !== url) {
          texture.dispose();
          return;
        }
        texture.colorSpace = THREE.SRGBColorSpace;
        this.paintingTexture?.dispose();
        this.paintingTexture = texture;
        this.paintingMat.map = texture;
        this.paintingMat.color.set('#ffffff');
        this.paintingMat.needsUpdate = true;
      },
      undefined,
      () => undefined,
    );
  }

  /** Shows the creature at home when it is at the Hollow: tucked into bed when it sleeps. */
  setResident(
    record: CreatureRecord | null,
    options: { abilities?: CreatureAbility[]; stage: GrowthStage | null; act: string | null },
  ): void {
    const sig = record ? JSON.stringify([record.name, record.body, record.palette, record.outfit ?? null, options.abilities ?? []]) : '';
    if (sig !== this.residentSig) {
      this.residentSig = sig;
      if (this.resident) {
        this.group.remove(this.resident.root);
        disposeObject3D(this.resident.root);
        this.resident = null;
      }
      if (record) {
        this.resident = new Creature(record, { abilities: options.abilities });
        this.resident.root.userData = { kind: 'creature', id: 1 };
        this.group.add(this.resident.root);
      }
    }
    if (!this.resident) return;
    this.resident.setGrowthStage(options.stage);
    this.resident.setAct(options.act);
    this.residentSleeping = options.act === 'sleep';
    const spot = this.residentSleeping ? BED : RESIDENT_AWAKE;
    this.resident.root.position.set(spot.x, this.residentSleeping ? 0.12 : 0, spot.z);
    this.resident.root.rotation.y = this.residentSleeping ? 0.9 : 0.35;
  }

  hasResident(): boolean {
    return this.resident !== null;
  }

  residentHead(target: THREE.Vector3): boolean {
    if (!this.resident || !this.group.visible) return false;
    this.resident.headWorldPosition(target);
    return true;
  }

  update(elapsed: number, dt: number, night: number): void {
    if (!this.group.visible) return;
    const flicker = 0.85 + Math.sin(elapsed * 13.1) * 0.08 + Math.sin(elapsed * 7.3) * 0.07;
    this.candle.intensity = 1.6 * flicker;
    this.flame.scale.y = flicker;
    this.lantern.intensity = 7 + night * 3;
    // Daylight through the window by day, deep blue at night.
    this.windowMat.emissive.setRGB(0.75 - night * 0.6, 0.88 - night * 0.65, 0.95 - night * 0.5);
    this.resident?.update(elapsed, dt);
  }

  dispose(): void {
    this.scene.remove(this.group);
    disposeObject3D(this.group);
    this.paintingTexture?.dispose();
  }
}
