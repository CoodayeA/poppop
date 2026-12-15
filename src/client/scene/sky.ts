import * as THREE from 'three';
import type { Weather } from '../../shared/types';
import { PLACES } from '../../shared/catalog';
import { canvasTexture, mulberry32 } from './utils';
import type { SkyState } from '../../shared/world-clock';

export interface TimeStyle {
  top: THREE.Color;
  bottom: THREE.Color;
  light: THREE.Color;
  sun: THREE.Color;
  cloud: THREE.Color;
  lightIntensity: number;
  ambient: number;
  night: number;
}

interface Key {
  h: number;
  top: string;
  bottom: string;
  light: string;
  sun: string;
  cloud: string;
  intensity: number;
  ambient: number;
  night: number;
}

const KEYS: Key[] = [
  { h: 0, top: '#0c152b', bottom: '#273858', light: '#a8bdff', sun: '#e9f0ff', cloud: '#455473', intensity: 0.78, ambient: 0.4, night: 1 },
  { h: 5, top: '#0c152b', bottom: '#273858', light: '#a8bdff', sun: '#e9f0ff', cloud: '#455473', intensity: 0.78, ambient: 0.4, night: 1 },
  { h: 6.5, top: '#6d8cb5', bottom: '#f7bc8c', light: '#ffc58d', sun: '#ffdfb0', cloud: '#f2c2a8', intensity: 1.5, ambient: 0.56, night: 0.35 },
  { h: 9, top: '#78b8e6', bottom: '#f7edd5', light: '#fff3d4', sun: '#fff4ce', cloud: '#fff8ec', intensity: 2.3, ambient: 0.72, night: 0 },
  { h: 13, top: '#66aadf', bottom: '#eaf3e4', light: '#fff7e2', sun: '#fff9e4', cloud: '#fffcf4', intensity: 2.65, ambient: 0.8, night: 0 },
  { h: 17.5, top: '#78b0d9', bottom: '#f7e1bd', light: '#ffdaa2', sun: '#ffd18e', cloud: '#ffecd0', intensity: 2.25, ambient: 0.7, night: 0 },
  { h: 19.5, top: '#4d6096', bottom: '#f4a172', light: '#ffa878', sun: '#ffb689', cloud: '#e3a192', intensity: 1.4, ambient: 0.54, night: 0.55 },
  { h: 21, top: '#0c152b', bottom: '#273858', light: '#a8bdff', sun: '#e9f0ff', cloud: '#455473', intensity: 0.78, ambient: 0.4, night: 1 },
  { h: 24, top: '#0c152b', bottom: '#273858', light: '#a8bdff', sun: '#e9f0ff', cloud: '#455473', intensity: 0.78, ambient: 0.4, night: 1 },
];

export function computeTimeStyle(hour: number, weather: Weather): TimeStyle {
  const h = ((hour % 24) + 24) % 24;
  let a = KEYS[0];
  let b = KEYS[KEYS.length - 1];
  for (let i = 0; i < KEYS.length - 1; i += 1) {
    if (h >= KEYS[i].h && h <= KEYS[i + 1].h) {
      a = KEYS[i];
      b = KEYS[i + 1];
      break;
    }
  }
  const span = Math.max(0.0001, b.h - a.h);
  const t = Math.min(1, Math.max(0, (h - a.h) / span));
  const lerpColor = (ka: string, kb: string) => new THREE.Color(ka).lerp(new THREE.Color(kb), t);
  const style: TimeStyle = {
    top: lerpColor(a.top, b.top),
    bottom: lerpColor(a.bottom, b.bottom),
    light: lerpColor(a.light, b.light),
    sun: lerpColor(a.sun, b.sun),
    cloud: lerpColor(a.cloud, b.cloud),
    lightIntensity: a.intensity + (b.intensity - a.intensity) * t,
    ambient: a.ambient + (b.ambient - a.ambient) * t,
    night: a.night + (b.night - a.night) * t,
  };
  if (weather === 'rain') {
    const grey = new THREE.Color('#6d7a87');
    style.top.lerp(grey, 0.4);
    style.bottom.lerp(grey, 0.25);
    style.cloud.lerp(new THREE.Color('#8f99a6'), 0.45);
    style.light.lerp(new THREE.Color('#9fb2c4'), 0.35);
    style.lightIntensity *= 0.72;
    style.ambient *= 0.95;
  }
  return style;
}

function colorKey(color: THREE.Color): string {
  return `${color.getHexString()}:${color.r.toFixed(3)}:${color.g.toFixed(3)}:${color.b.toFixed(3)}`;
}

export class Sky {
  private readonly domeTexture: THREE.CanvasTexture;
  private readonly domeCanvas: HTMLCanvasElement;
  private readonly domeMaterial: THREE.MeshBasicMaterial;
  private readonly starMaterial: THREE.PointsMaterial;
  private readonly sun: THREE.Mesh;
  private readonly sunMaterial: THREE.MeshBasicMaterial;
  private readonly sunHalo: THREE.Sprite;
  private readonly moon: THREE.Mesh;
  private readonly moonMaterial: THREE.ShaderMaterial;
  private readonly moonHalo: THREE.Sprite;
  private readonly clouds: { group: THREE.Group; material: THREE.MeshBasicMaterial; speed: number; baseY: number; phase: number }[] = [];
  private readonly cloudRoot = new THREE.Group();
  private readonly rainbow = new THREE.Group();
  private readonly fireflies: THREE.Points;
  private readonly fireflyMaterial: THREE.PointsMaterial;
  private readonly fireflyBase: Float32Array;
  private readonly fireflyPhase: Float32Array;
  private readonly rain: THREE.Points;
  private readonly rainMaterial: THREE.PointsMaterial;
  private readonly rainPositions: Float32Array;
  private readonly rainSpeeds: Float32Array;
  private lastDomeKey = '';
  private skyTint: THREE.Color | null = null;
  private starDensity = 1;
  private readonly tempColor = new THREE.Color();

  constructor(private readonly scene: THREE.Scene) {
    // --- gradient skydome -------------------------------------------------
    const canvas = document.createElement('canvas');
    canvas.width = 8;
    canvas.height = 256;
    this.domeCanvas = canvas;
    this.domeTexture = new THREE.CanvasTexture(canvas);
    this.domeTexture.colorSpace = THREE.SRGBColorSpace;
    this.domeMaterial = new THREE.MeshBasicMaterial({
      map: this.domeTexture,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.domeMaterial.toneMapped = false;
    const dome = new THREE.Mesh(new THREE.SphereGeometry(220, 32, 24), this.domeMaterial);
    dome.renderOrder = -20;
    dome.frustumCulled = false;
    scene.add(dome);

    // --- stars ------------------------------------------------------------
    const starCount = 1200;
    const starPositions = new Float32Array(starCount * 3);
    const rand = mulberry32(42);
    for (let i = 0; i < starCount; i += 1) {
      const y = 5 + rand() * 140;
      const radius = Math.sqrt(Math.max(0, 175 * 175 - y * y));
      const theta = rand() * Math.PI * 2;
      starPositions[i * 3] = Math.cos(theta) * radius;
      starPositions[i * 3 + 1] = y;
      starPositions[i * 3 + 2] = Math.sin(theta) * radius * 0.9 - 20;
    }
    const starGeometry = new THREE.BufferGeometry();
    starGeometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    this.starMaterial = new THREE.PointsMaterial({
      color: 0xfff5dd,
      size: 0.5,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      fog: false,
    });
    this.starMaterial.toneMapped = false;
    const stars = new THREE.Points(starGeometry, this.starMaterial);
    stars.renderOrder = -15;
    stars.frustumCulled = false;
    scene.add(stars);

    // --- sun & moon -------------------------------------------------------
    const haloTexture = canvasTexture(128, 128, (ctx) => {
      const gradient = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
      gradient.addColorStop(0, 'rgba(255, 250, 230, 0.95)');
      gradient.addColorStop(0.25, 'rgba(255, 240, 200, 0.5)');
      gradient.addColorStop(1, 'rgba(255, 230, 180, 0)');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, 128, 128);
    });

    const sunGeo = new THREE.SphereGeometry(2.3, 20, 14);
    this.sunMaterial = new THREE.MeshBasicMaterial({ color: 0xfff2c9, fog: false });
    this.sunMaterial.toneMapped = false;
    this.sun = new THREE.Mesh(sunGeo, this.sunMaterial);
    this.sun.renderOrder = -10;
    const sunHaloMaterial = new THREE.SpriteMaterial({
      map: haloTexture,
      color: 0xffe8ae,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    sunHaloMaterial.toneMapped = false;
    this.sunHalo = new THREE.Sprite(sunHaloMaterial);
    this.sunHalo.scale.set(24, 24, 1);
    this.sun.add(this.sunHalo);
    scene.add(this.sun);

    const moonGeo = new THREE.SphereGeometry(1.6, 18, 12);
    const moonMaterial = new THREE.ShaderMaterial({
      uniforms: { phase: { value: 0.5 } },
      vertexShader: `varying vec3 n;
        void main() { n = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform float phase; varying vec3 n;
        void main() {
          float a = phase * 6.2831853;
          float lit = smoothstep(-0.08, 0.08, dot(normalize(n), vec3(sin(a), 0.0, -cos(a))));
          gl_FragColor = vec4(mix(vec3(0.12, 0.16, 0.24), vec3(0.91, 0.94, 1.0), lit), 1.0);
        }`,
    });
    this.moonMaterial = moonMaterial;
    moonMaterial.toneMapped = false;
    this.moon = new THREE.Mesh(moonGeo, moonMaterial);
    this.moon.renderOrder = -10;
    const moonHaloMaterial = new THREE.SpriteMaterial({
      map: haloTexture,
      color: 0xaec4ff,
      transparent: true,
      opacity: 0.35,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    moonHaloMaterial.toneMapped = false;
    this.moonHalo = new THREE.Sprite(moonHaloMaterial);
    this.moonHalo.scale.set(14, 14, 1);
    this.moon.add(this.moonHalo);
    scene.add(this.moon);

    // --- clouds -----------------------------------------------------------
    const cloudMatTemplate = new THREE.MeshBasicMaterial({
      color: 0xfff5e6,
      transparent: true,
      opacity: 0.55,
      fog: false,
    });
    cloudMatTemplate.toneMapped = false;
    const cloudRand = mulberry32(7);
    for (let i = 0; i < 6; i += 1) {
      const material = cloudMatTemplate.clone();
      const group = new THREE.Group();
      const blobs = 3 + Math.floor(cloudRand() * 3);
      for (let j = 0; j < blobs; j += 1) {
        const geometry = new THREE.IcosahedronGeometry(1 + cloudRand() * 0.8, 1);
        const blob = new THREE.Mesh(geometry, material);
        blob.position.set((j - blobs / 2) * 1.5, cloudRand() * 0.5, cloudRand() * 0.7);
        blob.scale.set(1.4, 0.55, 0.8);
        group.add(blob);
      }
      const angle = (i / 6) * Math.PI * 2 + cloudRand() * 0.4;
      const radius = 30 + cloudRand() * 16;
      const baseY = 13 + cloudRand() * 8;
      group.position.set(Math.cos(angle) * radius, baseY, Math.sin(angle) * radius);
      group.scale.setScalar(0.8 + cloudRand() * 0.7);
      this.cloudRoot.add(group);
      this.clouds.push({ group, material, speed: 0.4 + cloudRand() * 0.5, baseY, phase: cloudRand() * 6 });
    }
    scene.add(this.cloudRoot);

    // --- fireflies --------------------------------------------------------
    const fireflyCount = 72;
    const ffPositions = new Float32Array(fireflyCount * 3);
    const ffBase = new Float32Array(fireflyCount * 3);
    const ffPhase = new Float32Array(fireflyCount);
    const centers = [
      { x: PLACES.garden.feature.x, z: PLACES.garden.feature.z },
      { x: PLACES.old_tree.feature.x + 1.5, z: PLACES.old_tree.feature.z - 1 },
      { x: PLACES.pond.feature.x - 1, z: PLACES.pond.feature.z + 1 },
    ];
    const ffRand = mulberry32(99);
    for (let i = 0; i < fireflyCount; i += 1) {
      const center = centers[i % centers.length];
      const angle = ffRand() * Math.PI * 2;
      const radius = 1.2 + ffRand() * 4;
      const x = center.x + Math.cos(angle) * radius;
      const z = center.z + Math.sin(angle) * radius;
      const y = 0.7 + ffRand() * 2.8;
      ffBase[i * 3] = x;
      ffBase[i * 3 + 1] = y;
      ffBase[i * 3 + 2] = z;
      ffPositions[i * 3] = x;
      ffPositions[i * 3 + 1] = y;
      ffPositions[i * 3 + 2] = z;
      ffPhase[i] = ffRand() * Math.PI * 2;
    }
    const ffGeometry = new THREE.BufferGeometry();
    ffGeometry.setAttribute('position', new THREE.BufferAttribute(ffPositions, 3));
    this.fireflyMaterial = new THREE.PointsMaterial({
      color: 0xffe08a,
      size: 0.17,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    this.fireflyMaterial.toneMapped = false;
    this.fireflies = new THREE.Points(ffGeometry, this.fireflyMaterial);
    this.fireflies.frustumCulled = false;
    scene.add(this.fireflies);
    this.fireflyBase = ffBase;
    this.fireflyPhase = ffPhase;

    // --- rain -------------------------------------------------------------
    const rainCount = 800;
    const rainPositions = new Float32Array(rainCount * 3);
    const rainSpeeds = new Float32Array(rainCount);
    const rainRand = mulberry32(2026);
    for (let i = 0; i < rainCount; i += 1) {
      const angle = rainRand() * Math.PI * 2;
      const radius = Math.sqrt(rainRand()) * 18;
      rainPositions[i * 3] = Math.cos(angle) * radius;
      rainPositions[i * 3 + 1] = rainRand() * 20;
      rainPositions[i * 3 + 2] = Math.sin(angle) * radius;
      rainSpeeds[i] = 8 + rainRand() * 8;
    }
    const rainGeometry = new THREE.BufferGeometry();
    rainGeometry.setAttribute('position', new THREE.BufferAttribute(rainPositions, 3));
    this.rainMaterial = new THREE.PointsMaterial({
      color: 0xb8d3e8,
      size: 0.075,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    this.rainMaterial.toneMapped = false;
    this.rain = new THREE.Points(rainGeometry, this.rainMaterial);
    this.rain.frustumCulled = false;
    this.rain.visible = false;
    scene.add(this.rain);
    this.rainPositions = rainPositions;
    this.rainSpeeds = rainSpeeds;
    ['#efaaa0', '#f2c18b', '#f3dfa2', '#b4d6b1', '#9dc7db', '#aeb2d8'].forEach((color, i) => {
      const band = new THREE.Mesh(new THREE.TorusGeometry(9 - i * 0.2, 0.11, 6, 64, Math.PI), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, fog: false }));
      this.rainbow.add(band);
    });
    this.rainbow.position.set(-6, 1, -23);
    this.rainbow.visible = false;
    scene.add(this.rainbow);
  }

  setCosmosOptions(opts: { skyTint?: string | null; starDensity?: number }): void {
    const nextTint = opts.skyTint ? new THREE.Color(opts.skyTint) : null;
    const tintChanged =
      (nextTint === null) !== (this.skyTint === null) ||
      (nextTint && this.skyTint && nextTint.getHex() !== this.skyTint.getHex());
    if (tintChanged) {
      this.skyTint = nextTint;
      this.lastDomeKey = '';
    }
    this.starDensity = Math.max(0.2, Math.min(3, opts.starDensity ?? 1));
  }

  private redrawDome(style: TimeStyle): void {
    const topColor = this.skyTint ? style.top.clone().lerp(this.skyTint, 0.35) : style.top;
    const bottomColor = this.skyTint ? style.bottom.clone().lerp(this.skyTint, 0.18) : style.bottom;
    const key = `${colorKey(topColor)}|${colorKey(bottomColor)}`;
    if (key === this.lastDomeKey) return;
    this.lastDomeKey = key;
    const ctx = this.domeCanvas.getContext('2d');
    if (!ctx) return;
    const gradient = ctx.createLinearGradient(0, 0, 0, this.domeCanvas.height);
    gradient.addColorStop(0, topColor.getStyle());
    gradient.addColorStop(1, bottomColor.getStyle());
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, this.domeCanvas.width, this.domeCanvas.height);
    this.domeTexture.needsUpdate = true;
  }

  update(style: TimeStyle, hour: number, weather: Weather, elapsed: number, dt: number, sky: SkyState | null = null): void {
    this.redrawDome(style);
    this.rainbow.visible = (sky?.rainbow ?? 0) > 0.02;
    for (const band of this.rainbow.children) ((band as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = (sky?.rainbow ?? 0) * 0.28;

    const starBoost = Math.max(0, (this.starDensity - 1) * 0.28);
    this.starMaterial.opacity = Math.min(1, style.night * Math.min(1, 0.85 * this.starDensity) + starBoost);
    this.starMaterial.size = 0.55 + Math.max(0, this.starDensity - 1) * 0.25;
    this.fireflyMaterial.opacity = Math.min(0.95, style.night * 0.95);

    // Sun by day, moon by night.
    const isDay = hour >= 6 && hour < 18;
    const progress = isDay ? (hour - 6) / 12 : ((hour - 18 + 24) % 24) / 12;
    const x = -Math.cos(progress * Math.PI) * 42;
    const y = Math.sin(progress * Math.PI) * 31 + 5;
    const z = -62;
    const body = isDay ? this.sun : this.moon;
    body.visible = true;
    (isDay ? this.moon : this.sun).visible = false;
    body.position.set(x, y, z);
    if (sky) {
      this.sun.visible = sky.bodies.sun.altitude > -0.02;
      this.moon.visible = sky.bodies.moon.altitude > -0.02;
      const sun = sky.bodies.sun.dir;
      const moon = sky.bodies.moon.dir;
      this.sun.position.set(sun.x * 80, sun.y * 80, sun.z * 80);
      this.moon.position.set(moon.x * 80, moon.y * 80, moon.z * 80);
      this.moonMaterial.uniforms.phase.value = sky.bodies.moonPhase;
      (this.moonHalo.material as THREE.SpriteMaterial).opacity = 0.12 + sky.bodies.moonIllumination * 0.23;
      this.starMaterial.opacity *= 1 - sky.weather.cloudCover * 0.85;
    }
    this.sunMaterial.color.copy(style.sun);
    (this.sunHalo.material as THREE.SpriteMaterial).color.copy(style.sun);

    // Clouds drift slowly and bob.
    this.cloudRoot.rotation.y += dt * (0.003 + (sky?.weather.windStrength ?? 0.3) * 0.012);
    for (const cloud of this.clouds) {
      cloud.material.color.copy(style.cloud);
      cloud.material.opacity = sky ? 0.15 + sky.weather.cloudCover * 0.65 : weather === 'rain' ? 0.28 : 0.5;
      cloud.group.position.y = cloud.baseY + Math.sin(elapsed * 0.12 * cloud.speed + cloud.phase) * 0.35;
    }

    // Fireflies wander gently; visibility is driven by the night factor.
    const ffAttr = this.fireflies.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < this.fireflyPhase.length; i += 1) {
      const phase = this.fireflyPhase[i];
      ffAttr.array[i * 3] = this.fireflyBase[i * 3] + Math.sin(elapsed * 0.45 + phase) * 0.55;
      ffAttr.array[i * 3 + 1] = this.fireflyBase[i * 3 + 1] + Math.sin(elapsed * 0.8 + phase * 1.7) * 0.35;
      ffAttr.array[i * 3 + 2] = this.fireflyBase[i * 3 + 2] + Math.cos(elapsed * 0.38 + phase) * 0.55;
    }
    ffAttr.needsUpdate = true;

    // Rain.
    const snowy = sky?.weather.condition === 'snow';
    const rainy = weather === 'rain' || snowy;
    this.rain.visible = rainy;
    this.rainMaterial.color.set(snowy ? '#ffffff' : '#b8d3e8');
    this.rainMaterial.size = snowy ? 0.17 : 0.075;
    this.rainMaterial.opacity = sky ? 0.2 + sky.weather.intensity * 0.45 : 0.55;
    if (rainy) {
      const rainAttr = this.rain.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < this.rainSpeeds.length; i += 1) {
        let yy = rainAttr.array[i * 3 + 1] - this.rainSpeeds[i] * dt * (snowy ? 0.12 : 1);
        if (yy < 0) yy += 20;
        rainAttr.array[i * 3 + 1] = yy;
      }
      rainAttr.needsUpdate = true;
    }
  }

  dispose(): void {
    // The scene disposal in WorldScene handles most objects; textures created here are owned here.
    this.domeTexture.dispose();
  }
}
