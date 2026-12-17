import * as THREE from 'three';

/** Largest span (units) an object creation is drawn at; bigger works are scaled down to fit the clearing. */
export const VISUAL_MAX_SPAN = 12;

/** Uniform scale that brings a creation's largest dimension within VISUAL_MAX_SPAN (1 when it already fits). */
export function visualSpanScale(maxDim: number): number {
  return Number.isFinite(maxDim) && maxDim > VISUAL_MAX_SPAN ? VISUAL_MAX_SPAN / maxDim : 1;
}

export function mulberry32(seed: number): () => number {
  let a = (Math.abs(Math.floor(seed)) % 0xffffffff) || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pick<T>(rand: () => number, items: readonly T[]): T {
  return items[Math.floor(rand() * items.length) % items.length];
}

export function flatStandard(color: THREE.ColorRepresentation, overrides: Partial<THREE.MeshStandardMaterialParameters> = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness: 0.88,
    metalness: 0.02,
    flatShading: true,
    ...overrides,
  });
}

export function canvasTexture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement) => void,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) draw(ctx, canvas);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (!material) return;
    const materials = Array.isArray(material) ? material : [material];
    for (const mat of materials) {
      const m = mat as THREE.Material & Record<string, unknown>;
      for (const key of Object.keys(m)) {
        const value = m[key];
        if (value instanceof THREE.Texture) value.dispose();
      }
      mat.dispose();
    }
  });
}

/**
 * Near-white luminance noise used as a tiling detail map under theme colors,
 * so flat-shaded ground gains texture without losing biome/override tinting.
 */
export function luminanceNoiseTexture(seed = 1234, repeat = 7): THREE.CanvasTexture {
  const tex = canvasTexture(256, 256, (ctx) => {
    const rand = mulberry32(seed);
    ctx.fillStyle = '#f2f2f2';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 9000; i += 1) {
      const v = 198 + Math.floor(rand() * 57);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(rand() * 256, rand() * 256, 1 + rand() * 2, 1 + rand() * 3);
    }
    for (let i = 0; i < 700; i += 1) {
      const v = 150 + Math.floor(rand() * 40);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(rand() * 256, rand() * 256, 1, 2 + rand() * 4);
    }
  });
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  return tex;
}

export function wrappedLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length >= maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  if (lines.length === maxLines) {
    const last = lines[maxLines - 1];
    const joined = words.join(' ');
    if (joined.length > last.length + 4) {
      lines[maxLines - 1] = last.replace(/\s+\S*$/, '') + '…';
    }
  }
  return lines;
}

export function clamp(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value));
}

export function smoothAngle(current: number, target: number, factor: number): number {
  let delta = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return current + delta * factor;
}

/**
 * Every visible point light is compiled into every lit material's shader, so keep only the
 * strongest `max` on and hide the rest. Ranks by `userData.baseIntensity` when set (toggles and
 * night fades scale `intensity` at runtime) so the chosen set stays stable. Returns the kept lights.
 */
export function selectVisibleLights<T extends Pick<THREE.PointLight, 'intensity' | 'visible' | 'userData'>>(
  lights: readonly T[],
  max: number,
): T[] {
  const strength = (light: T): number =>
    typeof light.userData.baseIntensity === 'number' ? light.userData.baseIntensity : light.intensity;
  const ranked = [...lights].sort((a, b) => strength(b) - strength(a));
  const keep = ranked.slice(0, Math.max(0, max));
  for (const light of keep) light.visible = true;
  for (const light of ranked.slice(keep.length)) light.visible = false;
  return keep;
}

let cachedBlobShadowTex: THREE.CanvasTexture | null = null;

/** Soft radial contact shadow disc that grounds creatures even at night. */
export function createBlobShadow(radius = 0.78): THREE.Mesh {
  if (!cachedBlobShadowTex && typeof document !== 'undefined') {
    cachedBlobShadowTex = canvasTexture(128, 128, (ctx) => {
      const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 60);
      grad.addColorStop(0, 'rgba(18, 24, 16, 0.44)');
      grad.addColorStop(0.55, 'rgba(18, 24, 16, 0.18)');
      grad.addColorStop(1, 'rgba(18, 24, 16, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 128, 128);
    });
  }
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(radius * 2, radius * 2),
    new THREE.MeshBasicMaterial({
      ...(cachedBlobShadowTex ? { map: cachedBlobShadowTex } : { color: '#141a12' }),
      transparent: true,
      opacity: cachedBlobShadowTex ? 0.85 : 0.25,
      depthWrite: false,
    }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.025;
  mesh.renderOrder = 1;
  return mesh;
}

let cachedHaloTex: THREE.CanvasTexture | null = null;

/** Cheap additive glow halo sprite that reads as soft bloom on lanterns and pods. */
export function createGlowHalo(color: string, size = 1.2, opacity = 0.68): THREE.Sprite {
  if (!cachedHaloTex && typeof document !== 'undefined') {
    cachedHaloTex = canvasTexture(128, 128, (ctx) => {
      const grad = ctx.createRadialGradient(64, 64, 3, 64, 64, 64);
      grad.addColorStop(0, 'rgba(255,255,255,0.95)');
      grad.addColorStop(0.35, 'rgba(255,255,255,0.38)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 128, 128);
    });
  }
  const mat = new THREE.SpriteMaterial({
    ...(cachedHaloTex ? { map: cachedHaloTex } : {}),
    color,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(size, size, 1);
  return sprite;
}
