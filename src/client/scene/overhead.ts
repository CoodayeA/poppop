import * as THREE from 'three';

/**
 * HTML labels pinned to points in the 3D world: the creature's thought bubble and feelings,
 * companions' little reactions, and "new!" callouts when something is made.
 * HTML keeps the text crisp at any zoom and lets emoji render natively.
 */
interface LabelMetrics {
  w: number;
  h: number;
  visible?: boolean;
  transform?: string;
}

export class OverheadLayer {
  readonly root = document.createElement('div');
  private readonly projected = new THREE.Vector3();
  private metrics = new WeakMap<HTMLElement, LabelMetrics>();
  private readonly onFontsDone = (): void => this.invalidate();

  constructor(container: HTMLElement) {
    this.root.className = 'overhead-layer';
    container.appendChild(this.root);
    document.fonts?.addEventListener?.('loadingdone', this.onFontsDone);
  }

  setHidden(hidden: boolean): void {
    this.root.hidden = hidden;
  }

  /** Measure a label after its content or layout class changes (never read layout per frame). */
  measure(element: HTMLElement): void {
    const prev = this.metrics.get(element);
    this.metrics.set(element, {
      w: element.offsetWidth,
      h: element.offsetHeight,
      visible: prev?.visible,
      transform: prev?.transform,
    });
  }

  /** Drop cached sizes after viewport or font changes; labels re-measure lazily on next place(). */
  invalidate(): void {
    this.metrics = new WeakMap();
  }

  /** Moves an element so its bottom centre sits on a world point. Returns false when off screen. */
  place(element: HTMLElement, world: THREE.Vector3, camera: THREE.Camera, width: number, height: number): boolean {
    this.projected.copy(world).project(camera);
    const onScreen =
      this.projected.z < 1 &&
      this.projected.x > -1.2 &&
      this.projected.x < 1.2 &&
      this.projected.y > -1.2 &&
      this.projected.y < 1.3;
    let entry = this.metrics.get(element);
    if (!entry) {
      this.measure(element);
      entry = this.metrics.get(element)!;
    }
    if (entry.visible !== onScreen) {
      entry.visible = onScreen;
      element.style.visibility = onScreen ? '' : 'hidden';
    }
    if (!onScreen) return false;
    // Keep the whole label on screen; a bubble over a creature near the edge slides inward.
    const half = entry.w / 2;
    const rawX = (this.projected.x * 0.5 + 0.5) * width;
    const x = half * 2 + 16 > width ? width / 2 : Math.min(width - half - 8, Math.max(half + 8, rawX));
    const y = Math.max(entry.h + 8, (-this.projected.y * 0.5 + 0.5) * height);
    const transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -100%)`;
    if (entry.transform !== transform) {
      entry.transform = transform;
      element.style.transform = transform;
    }
    return true;
  }

  dispose(): void {
    document.fonts?.removeEventListener?.('loadingdone', this.onFontsDone);
    this.root.remove();
  }
}

/** The creature's floating bubble: a thought, how it feels, and Zzz while it sleeps. */
export class CreatureOverhead {
  readonly element = document.createElement('div');
  private readonly thought = document.createElement('div');
  private readonly thoughtText = document.createElement('span');
  private readonly badge = document.createElement('div');
  private readonly zzz = document.createElement('div');
  private thoughtId: number | null = null;
  private thoughtUntil = 0;
  private sleeping = false;
  private emoji = '';

  constructor(private readonly layer: OverheadLayer) {
    this.element.className = 'overhead creature-overhead';
    this.thought.className = 'oh-thought';
    this.thought.append(this.thoughtText);
    this.badge.className = 'oh-badge';
    this.zzz.className = 'oh-zzz';
    for (const letter of ['z', 'z', 'Z']) {
      const span = document.createElement('span');
      span.textContent = letter;
      this.zzz.append(span);
    }
    this.element.append(this.thought, this.badge, this.zzz);
    layer.root.append(this.element);
  }

  /** Shows a new thought for a while. The same thought arriving again does not restart it. */
  showThought(id: number, body: string, now: number, seconds = 9): void {
    if (id === this.thoughtId) return;
    this.thoughtId = id;
    const text = body.trim();
    this.thoughtText.textContent = text.length > 120 ? `${text.slice(0, 117).trimEnd()}…` : text;
    this.thoughtUntil = text && seconds > 0 ? now + seconds : 0;
    this.layer.measure(this.element);
  }

  setFeeling(emoji: string, sleeping: boolean): void {
    if (emoji !== this.emoji) {
      this.emoji = emoji;
      this.badge.textContent = emoji;
      this.badge.classList.remove('pop');
      // Restart the pop animation when the feeling changes.
      void this.badge.offsetWidth;
      this.badge.classList.add('pop');
      this.layer.measure(this.element);
    }
    if (this.sleeping !== sleeping) {
      this.sleeping = sleeping;
      this.layer.measure(this.element);
    }
  }

  update(now: number, keepThought: boolean): void {
    if (keepThought && this.thoughtUntil > 0) this.thoughtUntil = Math.max(this.thoughtUntil, now + 1);
    this.thought.classList.toggle('show', now < this.thoughtUntil);
    this.badge.classList.toggle('show', !this.sleeping);
    this.zzz.classList.toggle('show', this.sleeping);
  }

  setVisible(visible: boolean): void {
    this.element.style.display = visible ? '' : 'none';
  }

  dispose(): void {
    this.element.remove();
  }
}

const COMPANION_EMOJI = ['💚', '🎵', '✨', '🌼', '💬', '🍃'];

/** A companion's occasional little reaction, popping up every few seconds. */
export class CompanionOverhead {
  readonly element = document.createElement('div');
  private nextAt: number;
  private until = 0;
  private index: number;

  constructor(private readonly layer: OverheadLayer, private readonly seed: number, now: number) {
    this.element.className = 'overhead companion-overhead';
    layer.root.append(this.element);
    this.index = seed % COMPANION_EMOJI.length;
    this.nextAt = now + 3 + (seed % 7);
  }

  update(now: number): void {
    if (now >= this.nextAt) {
      this.index = (this.index + 1 + (this.seed % 3)) % COMPANION_EMOJI.length;
      this.element.textContent = COMPANION_EMOJI[this.index];
      this.layer.measure(this.element);
      this.until = now + 3;
      this.nextAt = now + 9 + ((this.seed * 7 + Math.floor(now)) % 8);
    }
    this.element.classList.toggle('show', now < this.until);
  }

  dispose(): void {
    this.element.remove();
  }
}

/** A short-lived beam of light and a label where something new was made. */
export class MadeHighlight {
  readonly label = document.createElement('div');
  readonly position: THREE.Vector3;
  private readonly beam: THREE.Mesh;
  private readonly material: THREE.MeshBasicMaterial;
  private age = 0;
  static readonly LIFETIME = 8;

  constructor(
    layer: OverheadLayer,
    private readonly scene: THREE.Scene,
    position: THREE.Vector3,
    text: string,
    color: string,
  ) {
    this.position = position.clone().add(new THREE.Vector3(0, 2.6, 0));
    this.label.className = 'overhead made-highlight';
    this.label.style.setProperty('--made-color', color);
    const spark = document.createElement('span');
    spark.className = 'made-spark';
    spark.textContent = '✨';
    const words = document.createElement('span');
    words.textContent = text;
    this.label.append(spark, words);
    layer.root.append(this.label);
    layer.measure(this.label);

    this.material = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 1.1, 12, 20, 1, true), this.material);
    this.beam.position.copy(position).add(new THREE.Vector3(0, 6, 0));
    this.beam.renderOrder = 5;
    scene.add(this.beam);
  }

  /** Returns false once the highlight has faded and should be removed. */
  update(dt: number): boolean {
    this.age += dt;
    const t = this.age / MadeHighlight.LIFETIME;
    const fadeIn = Math.min(1, this.age / 0.6);
    const fadeOut = Math.min(1, (1 - t) / 0.35);
    const fade = Math.max(0, Math.min(fadeIn, fadeOut));
    this.material.opacity = 0.32 * fade;
    // The label fades on the same clock as the beam, so a slow device never shows one without the other.
    this.label.style.opacity = fade.toFixed(3);
    this.beam.rotation.y += dt * 0.6;
    return t < 1;
  }

  dispose(): void {
    this.scene.remove(this.beam);
    this.beam.geometry.dispose();
    this.material.dispose();
    this.label.remove();
  }
}
