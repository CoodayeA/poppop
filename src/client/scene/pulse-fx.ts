/**
 * Click/event-time glow effects (nudge pulses, highlight pulses, creation `light` fx).
 *
 * INVARIANT: nothing in this module creates a THREE.Light. Adding or removing a light changes the
 * scene's light count, which makes three.js recompile every lit material's shader program — a
 * multi-hundred-ms hitch per click. These effects fake the glow with unlit additive geometry and
 * sprites instead, so they can be spawned and dropped freely mid-play. Guarded by
 * tests/pulse-fx.test.ts.
 */
import * as THREE from 'three';
import { canvasTexture } from './utils';

let cachedGlowTex: THREE.CanvasTexture | null = null;

/** One soft radial-gradient texture shared by every glow sprite (never disposed per effect). */
export function glowTexture(): THREE.CanvasTexture | null {
  if (!cachedGlowTex && typeof document !== 'undefined') {
    cachedGlowTex = canvasTexture(128, 128, (ctx) => {
      const grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
      grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
      grad.addColorStop(0.25, 'rgba(255, 255, 255, 0.55)');
      grad.addColorStop(0.6, 'rgba(255, 255, 255, 0.14)');
      grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 128, 128);
    });
  }
  return cachedGlowTex;
}

/**
 * Additive halo sprite tinted `color`. Returns null when no glow texture is available (no DOM),
 * since an untextured sprite would render as a hard square.
 */
export function createGlowSprite(color: THREE.ColorRepresentation, opacity = 1): THREE.Sprite | null {
  const map = glowTexture();
  if (!map) return null;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map,
      color,
      transparent: true,
      opacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  sprite.renderOrder = 2;
  return sprite;
}

/** Disposes a glow sprite's own material; the shared glow texture is left alone. */
export function disposeGlowSprite(sprite: THREE.Sprite): void {
  sprite.removeFromParent();
  sprite.material.dispose();
}

const RING_OPACITY = 0.95;
const HALO_OPACITY = 0.9;

export interface PulseFx {
  ring: THREE.Mesh;
  halo: THREE.Sprite | null;
  /** 1 → 0 over the pulse's lifetime. */
  life: number;
}

/** Expanding ground ring plus (unless `halo` is false) a soft additive halo above it. No lights. */
export function createPulseFx(x: number, z: number, color: string, options: { halo?: boolean } = {}): PulseFx {
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.35, 0.52, 24),
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: RING_OPACITY,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(x, 0.18, z);
  const halo = options.halo === false ? null : createGlowSprite(color, HALO_OPACITY);
  if (halo) {
    halo.position.set(x, 1.1, z);
    halo.scale.setScalar(2.4);
  }
  return { ring, halo, life: 1 };
}

/** Advances visuals for the pulse's current `life`. */
export function updatePulseFx(pulse: PulseFx): void {
  const life = Math.max(0, pulse.life);
  const progress = 1 - life;
  const scale = 1 + progress * 4.5;
  pulse.ring.scale.set(scale, scale, 1);
  (pulse.ring.material as THREE.MeshBasicMaterial).opacity = life * RING_OPACITY;
  if (pulse.halo) {
    // Swell quickly, then fade out — reads like the old point-light bloom without touching lights.
    pulse.halo.scale.setScalar(2.4 + Math.min(1, progress * 2.5) * 3.2);
    pulse.halo.material.opacity = life * life * HALO_OPACITY;
  }
}

export function disposePulseFx(pulse: PulseFx): void {
  pulse.ring.removeFromParent();
  pulse.ring.geometry.dispose();
  (pulse.ring.material as THREE.Material).dispose();
  if (pulse.halo) disposeGlowSprite(pulse.halo);
}
