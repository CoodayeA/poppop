/**
 * 3D translucent twilight Echoes: soft moonlit silhouettes replaying a departed
 * resident's recorded gesture under familiar seasonal conditions. Strictly read-only.
 */
import * as THREE from 'three';
import { PLACES } from '../../shared/catalog';
import { isEchoActiveInSeason, type WorldEcho } from '../../shared/lifecycle';

export class WorldEchoesMesh {
  readonly root = new THREE.Group();
  private figures: Array<{ group: THREE.Group; phase: number }> = [];
  private sig = '';

  constructor() {
    this.root.name = 'world_echoes';
  }

  set(echoes: WorldEcho[], season: string): void {
    const active = echoes.filter((e) => isEchoActiveInSeason(e, season));
    const nextSig = active.map((e) => `${e.echoKey}:${e.place}`).join('|');
    if (nextSig === this.sig) return;
    this.sig = nextSig;

    for (const f of this.figures) this.root.remove(f.group);
    this.figures = [];

    const ghostMat = new THREE.MeshBasicMaterial({
      color: '#cfe7ff',
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    for (const echo of active.slice(0, 4)) {
      const group = new THREE.Group();
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 12), ghostMat);
      body.scale.set(0.9, 1.15, 0.9);
      body.position.y = 0.35;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 10), ghostMat);
      head.position.y = 0.72;
      group.add(body, head);
      const anchor = PLACES[echo.place]?.nav ?? PLACES.hollow.nav;
      group.position.set(anchor.x + 0.65, 0, anchor.z - 0.55);
      this.root.add(group);
      this.figures.push({ group, phase: echo.id * 1.1 });
    }
  }

  update(elapsed: number, nightFactor: number): void {
    // Echoes shimmer most clearly at dusk and night
    this.root.visible = this.figures.length > 0 && nightFactor > 0.2;
    if (!this.root.visible) return;
    for (const f of this.figures) {
      f.group.position.y = Math.sin(elapsed * 1.1 + f.phase) * 0.08;
      f.group.rotation.y = Math.sin(elapsed * 0.5 + f.phase) * 0.35;
    }
  }
}
