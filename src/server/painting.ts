import type { PaintingMotif, PaintingStyle } from '../shared/catalog';
import type { PaintingSpec } from '../shared/types';
import { normalizePalette } from './brain/schema';

const WIDTH = 800;
const HEIGHT = 600;

function mulberry32(seed: number): () => number {
  let a = (Math.abs(Math.floor(seed)) % 0xffffffff) || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function n(value: number, digits = 1): string {
  return Number(value.toFixed(digits)).toString();
}

function parseHex(hex: string): [number, number, number] {
  const h = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#808080';
  return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
}

function toHex(rgb: [number, number, number]): string {
  return `#${rgb
    .map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0'))
    .join('')}`;
}

function mix(a: string, b: string, t: number): string {
  const [ar, ag, ab] = parseHex(a);
  const [br, bg, bb] = parseHex(b);
  return toHex([ar + (br - ar) * t, ag + (bg - ag) * t, ab + (bb - ab) * t]);
}

function alpha(hex: string, a: number): string {
  const [r, g, b] = parseHex(hex);
  return `rgba(${r},${g},${b},${n(clamp(a, 0, 1), 3)})`;
}

function luminance(hex: string): number {
  const [r, g, b] = parseHex(hex);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

interface Ctx {
  rand: () => number;
  style: PaintingStyle;
  motif: PaintingMotif;
  p: [string, string, string];
  dark: boolean;
  defs: string[];
  parts: string[];
}

function hill(ctx: Ctx, y: number, amp: number, fill: string, opacity: number): void {
  const { rand } = ctx;
  const y0 = y + (rand() - 0.5) * amp * 0.4;
  const x1 = 140 + rand() * 120;
  const y1 = y - amp * (0.4 + rand() * 0.5);
  const x2 = 520 + rand() * 150;
  const y2 = y - amp * (0.4 + rand() * 0.5);
  ctx.parts.push(
    `<path d="M -20 ${n(HEIGHT)} L -20 ${n(y0)} C ${n(x1)} ${n(y1)}, ${n(x2)} ${n(y2)}, ${WIDTH + 20} ${n(y0 - amp * 0.2)} L ${WIDTH + 20} ${HEIGHT} Z" fill="${fill}" opacity="${n(opacity, 2)}"/>`,
  );
}

function stars(ctx: Ctx, count: number, yMax = HEIGHT * 0.7): void {
  const { rand } = ctx;
  for (let i = 0; i < count; i += 1) {
    const x = rand() * WIDTH;
    const y = rand() * yMax;
    const r = 0.6 + rand() * 1.8;
    ctx.parts.push(
      `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r, 2)}" fill="#f7f0de" opacity="${n(0.3 + rand() * 0.6, 2)}"/>`,
    );
  }
}

function cloud(ctx: Ctx, x: number, y: number, scale: number, fill: string, opacity: number): void {
  const circles = [
    [0, 0, 45],
    [45, -18, 38],
    [95, -4, 46],
    [140, 8, 32],
  ];
  ctx.parts.push(
    `<g transform="translate(${n(x)} ${n(y)}) scale(${n(scale, 2)})" fill="${fill}" opacity="${n(opacity, 2)}">${circles
      .map(([cx, cy, r]) => `<ellipse cx="${cx}" cy="${cy}" rx="${r * 1.35}" ry="${r * 0.72}"/>`)
      .join('')}</g>`,
  );
}

function background(ctx: Ctx): void {
  const { p, dark, style } = ctx;
  switch (style) {
    case 'meadow': {
      const skyTop = mix(p[0], '#cfe4ea', 0.55);
      const skyBottom = '#f6ecd6';
      ctx.defs.push(
        `<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${skyTop}"/><stop offset="0.72" stop-color="${skyBottom}"/></linearGradient>`,
      );
      ctx.parts.push(`<rect width="${WIDTH}" height="${HEIGHT}" fill="url(#sky)"/>`);
      ctx.parts.push(
        `<circle cx="${n(560 + ctx.rand() * 90)}" cy="${n(120 + ctx.rand() * 50)}" r="${n(48 + ctx.rand() * 16)}" fill="${mix(p[1], '#fff6dc', 0.35)}" opacity="0.9"/>`,
      );
      for (let i = 0; i < 3; i += 1) cloud(ctx, ctx.rand() * 620, 90 + i * 38, 0.6 + ctx.rand() * 0.5, '#fff6e6', 0.35);
      hill(ctx, 360, 90, mix(p[2], p[0], 0.45), 0.9);
      hill(ctx, 420, 70, mix(p[0], p[2], 0.35), 0.95);
      hill(ctx, 490, 55, mix(p[0], '#6e8f54', 0.25), 1);
      ctx.parts.push(`<rect x="0" y="520" width="${WIDTH}" height="80" fill="${mix(p[0], '#425c38', 0.35)}"/>`);
      break;
    }
    case 'night': {
      const top = mix(p[2], '#0b1220', 0.72);
      const bottom = mix(p[2], '#2b3852', 0.45);
      ctx.defs.push(
        `<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient>`,
      );
      ctx.parts.push(`<rect width="${WIDTH}" height="${HEIGHT}" fill="url(#sky)"/>`);
      stars(ctx, 130, HEIGHT * 0.68);
      const mx = 540 + ctx.rand() * 80;
      const my = 120 + ctx.rand() * 50;
      ctx.parts.push(`<circle cx="${n(mx)}" cy="${n(my)}" r="118" fill="${mix(p[1], '#fff4d8', 0.65)}" opacity="0.08"/>`);
      ctx.parts.push(`<circle cx="${n(mx)}" cy="${n(my)}" r="${n(54 + ctx.rand() * 10)}" fill="${mix(p[1], '#fff6e2', 0.55)}"/>`);
      ctx.parts.push(`<circle cx="${n(mx - 20)}" cy="${n(my - 12)}" r="9" fill="${mix(p[1], '#c8bda2', 0.5)}" opacity="0.25"/>`);
      hill(ctx, 400, 80, mix(p[2], '#0e1a16', 0.55), 0.95);
      hill(ctx, 460, 60, mix(p[2], '#16231b', 0.4), 0.95);
      ctx.parts.push(`<rect x="0" y="515" width="${WIDTH}" height="85" fill="${mix(p[2], '#0a120e', 0.7)}"/>`);
      break;
    }
    case 'sea': {
      const skyTop = mix(p[2], '#b9d7e0', 0.72);
      const horizon = mix(p[1], '#f4e4c8', 0.65);
      ctx.defs.push(
        `<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${skyTop}"/><stop offset="0.62" stop-color="${horizon}"/><stop offset="0.63" stop-color="${mix(p[2], '#3d6e78', 0.45)}"/><stop offset="1" stop-color="${mix(p[2], '#153a45', 0.6)}"/></linearGradient>`,
      );
      ctx.parts.push(`<rect width="${WIDTH}" height="${HEIGHT}" fill="url(#sky)"/>`);
      const sy = 120 + ctx.rand() * 40;
      ctx.parts.push(`<circle cx="${n(560 + ctx.rand() * 90)}" cy="${n(sy)}" r="${n(40 + ctx.rand() * 12)}" fill="${mix(p[1], '#fff2d5', 0.45)}"/>`);
      for (let i = 0; i < 4; i += 1) cloud(ctx, ctx.rand() * 600, 100 + i * 32, 0.55 + ctx.rand() * 0.35, '#fbf3e4', 0.28);
      for (let i = 0; i < 6; i += 1) {
        const y = 410 + i * 26;
        const color = i % 2 === 0 ? mix(p[2], '#9fc9cd', 0.35) : mix(p[2], '#173c46', 0.55);
        ctx.parts.push(`<path d="M 0 ${y} Q 200 ${y - 10 - ctx.rand() * 10} 400 ${y} T 800 ${y - 4}" fill="none" stroke="${color}" stroke-width="${n(2 + ctx.rand() * 3, 1)}" opacity="0.5"/>`);
      }
      break;
    }
    case 'sky': {
      const top = mix(p[2], '#a8c8e6', 0.62);
      const lower = mix(p[1], '#f8e7d0', 0.62);
      ctx.defs.push(
        `<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${lower}"/></linearGradient>`,
      );
      ctx.parts.push(`<rect width="${WIDTH}" height="${HEIGHT}" fill="url(#sky)"/>`);
      stars(ctx, 25, HEIGHT * 0.35);
      for (let i = 0; i < 5; i += 1) cloud(ctx, ctx.rand() * 640, 120 + i * 62, 0.75 + ctx.rand() * 0.7, '#fff8ec', 0.42);
      hill(ctx, 520, 50, mix(p[2], '#7b9485', 0.4), 0.6);
      break;
    }
    case 'abstract': {
      const base = mix(p[2], '#f1e6d0', dark ? 0.12 : 0.55);
      ctx.defs.push(
        `<linearGradient id="sky" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${mix(base, p[0], 0.35)}"/><stop offset="1" stop-color="${mix(base, p[1], 0.35)}"/></linearGradient>`,
      );
      ctx.parts.push(`<rect width="${WIDTH}" height="${HEIGHT}" fill="url(#sky)"/>`);
      for (let i = 0; i < 6; i += 1) {
        const cx = 100 + ctx.rand() * 600;
        const cy = 100 + ctx.rand() * 400;
        const r = 60 + ctx.rand() * 180;
        ctx.parts.push(`<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}" fill="${i % 2 === 0 ? p[0] : p[1]}" opacity="${n(0.12 + ctx.rand() * 0.18, 2)}"/>`);
      }
      for (let i = 0; i < 3; i += 1) {
        const y = 240 + i * 80;
        const d = `M -20 ${y} C 180 ${y - 120 - ctx.rand() * 40}, 420 ${y + 130}, 820 ${y - 30 - ctx.rand() * 60}`;
        ctx.parts.push(`<path d="${d}" fill="none" stroke="${mix(p[2], dark ? '#f3e8d2' : '#1f2a24', 0.25)}" stroke-width="${n(16 + ctx.rand() * 34, 1)}" opacity="0.4" stroke-linecap="round"/>`);
      }
      break;
    }
  }
}

function motif(ctx: Ctx): void {
  const { p, rand, dark } = ctx;
  const light = (color: string, t = 0.25) => (dark ? mix(color, '#f6efdf', 0.35) : mix(color, '#f6efdf', t));
  const accentA = light(p[0], 0.15);
  const accentB = light(p[1], 0.1);
  const accentC = light(p[2], 0.2);
  switch (ctx.motif) {
    case 'bloom': {
      const count = 3 + Math.floor(rand() * 3);
      for (let i = 0; i < count; i += 1) {
        const bx = 110 + (i + 0.5) * (WIDTH - 220) / count + (rand() - 0.5) * 60;
        const by = 520 - rand() * 30;
        const topY = 320 + rand() * 90;
        const tilt = (rand() - 0.5) * 70;
        ctx.parts.push(`<path d="M ${n(bx)} ${n(by)} Q ${n(bx + tilt * 0.4)} ${n((by + topY) / 2)} ${n(bx + tilt)} ${n(topY)}" fill="none" stroke="${mix(p[2], dark ? '#dbe5c3' : '#3a5a33', 0.35)}" stroke-width="5" stroke-linecap="round"/>`);
        const petals = 5 + (i % 2);
        for (let k = 0; k < petals; k += 1) {
          const angle = (k / petals) * Math.PI * 2 + rand() * 0.2;
          const px = bx + tilt + Math.cos(angle) * 28;
          const py = topY + Math.sin(angle) * 28;
          ctx.parts.push(`<ellipse cx="${n(px)}" cy="${n(py)}" rx="24" ry="13" transform="rotate(${n((angle * 180) / Math.PI)} ${n(px)} ${n(py)})" fill="${i % 2 ? accentA : accentB}" opacity="0.9"/>`);
        }
        ctx.parts.push(`<circle cx="${n(bx + tilt)}" cy="${n(topY)}" r="12" fill="${accentC}"/>`);
      }
      break;
    }
    case 'orbit': {
      const cx = 400 + (rand() - 0.5) * 80;
      const cy = 285 + (rand() - 0.5) * 40;
      for (let i = 1; i <= 4; i += 1) {
        const rx = 95 + i * 52;
        const ry = 34 + i * 25;
        ctx.parts.push(`<ellipse cx="${n(cx)}" cy="${n(cy)}" rx="${n(rx)}" ry="${n(ry)}" fill="none" stroke="${i % 2 ? accentA : accentB}" stroke-width="${n(1.6 + rand(), 1)}" opacity="0.55" transform="rotate(${n(-18 + rand() * 10)} ${n(cx)} ${n(cy)})"/>`);
        const angle = rand() * Math.PI * 2;
        const px = cx + Math.cos(angle) * rx;
        const py = cy + Math.sin(angle) * ry;
        ctx.parts.push(`<circle cx="${n(px)}" cy="${n(py)}" r="${n(8 + rand() * 10)}" fill="${i % 2 ? accentB : accentA}" opacity="0.92"/>`);
      }
      ctx.parts.push(`<circle cx="${n(cx)}" cy="${n(cy)}" r="46" fill="${accentC}"/>`);
      ctx.parts.push(`<circle cx="${n(cx)}" cy="${n(cy)}" r="72" fill="none" stroke="${accentC}" stroke-width="2" opacity="0.4"/>`);
      break;
    }
    case 'feather': {
      const count = 2 + Math.floor(rand() * 2);
      for (let i = 0; i < count; i += 1) {
        const x = 160 + i * 170 + (rand() - 0.5) * 50;
        const y = 190 + (rand() - 0.5) * 60;
        const scale = 0.8 + rand() * 0.7;
        const rotate = -18 + (rand() - 0.5) * 30;
        ctx.parts.push(
          `<g transform="translate(${n(x)} ${n(y)}) rotate(${n(rotate)}) scale(${n(scale, 2)})">
            <path d="M 0 240 C 18 170 18 80 0 0 C 48 60 64 160 30 250 C 18 260 8 256 0 240 Z" fill="${i % 2 ? accentA : accentB}" opacity="0.88"/>
            <path d="M 0 246 C 12 170 12 80 0 4" fill="none" stroke="${accentC}" stroke-width="3" opacity="0.8"/>
            <path d="M 8 200 L 38 170 M 10 165 L 42 138 M 11 130 L 38 104 M 11 96 L 32 73 M 10 62 L 28 44" stroke="${accentC}" stroke-width="2" opacity="0.6"/>
          </g>`,
        );
      }
      break;
    }
    case 'wave': {
      for (let layer = 0; layer < 5; layer += 1) {
        const yBase = 250 + layer * 48 + (rand() - 0.5) * 20;
        const amp = 16 + rand() * 22;
        const color = [accentA, accentB, accentC][layer % 3];
        const points: string[] = [];
        for (let x = -20; x <= WIDTH + 20; x += 40) {
          const y = yBase + Math.sin((x / 170) + layer * 0.9 + rand() * 0.2) * amp;
          points.push(`${x.toFixed(0)},${y.toFixed(1)}`);
        }
        ctx.parts.push(`<polyline points="${points.join(' ')}" fill="none" stroke="${color}" stroke-width="${n(2 + (layer % 3), 1)}" opacity="0.55" stroke-linecap="round"/>`);
      }
      break;
    }
    case 'spiral': {
      const cx = 400;
      const cy = 300;
      for (let strand = 0; strand < 3; strand += 1) {
        const pts: string[] = [];
        const turns = 3.4 + strand * 0.4;
        const maxR = 130 + strand * 32;
        for (let i = 0; i <= 260; i += 1) {
          const t = i / 260;
          const angle = t * turns * Math.PI * 2 + strand * 1.3;
          const r = maxR * t;
          pts.push(`${(cx + Math.cos(angle) * r).toFixed(1)},${(cy + Math.sin(angle) * r).toFixed(1)}`);
        }
        ctx.parts.push(`<polyline points="${pts.join(' ')}" fill="none" stroke="${[accentA, accentB, accentC][strand]}" stroke-width="${n(4 - strand, 1)}" opacity="0.75" stroke-linecap="round"/>`);
      }
      ctx.parts.push(`<circle cx="${cx}" cy="${cy}" r="14" fill="${accentA}"/>`);
      break;
    }
    case 'constellation': {
      const pts: { x: number; y: number }[] = [];
      const count = 8 + Math.floor(rand() * 5);
      for (let i = 0; i < count; i += 1) {
        pts.push({ x: 100 + rand() * 600, y: 90 + rand() * 360 });
      }
      ctx.parts.push(`<polyline points="${pts.map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(' ')}" fill="none" stroke="${accentB}" stroke-width="1.6" opacity="0.55"/>`);
      for (const pt of pts) {
        ctx.parts.push(`<circle cx="${n(pt.x)}" cy="${n(pt.y)}" r="${n(3 + rand() * 4, 1)}" fill="#fff8e8" opacity="0.95"/>`);
        ctx.parts.push(`<circle cx="${n(pt.x)}" cy="${n(pt.y)}" r="${n(10 + rand() * 10, 1)}" fill="${accentA}" opacity="0.16"/>`);
      }
      break;
    }
  }
}

/**
 * Deterministic renderer: the same spec always yields the same image.
 * All text/shape parameters come from fixed templates; nothing from visitors or the model is
 * interpolated into SVG markup except validated hex colors and numbers.
 */
export function renderPainting(spec: PaintingSpec): string {
  const palette = normalizePalette(spec.palette);
  const p: [string, string, string] = [palette[0], palette[1], palette[2]];
  const styles: PaintingStyle[] = ['meadow', 'night', 'sea', 'sky', 'abstract'];
  const motifs: PaintingMotif[] = ['bloom', 'orbit', 'feather', 'wave', 'spiral', 'constellation'];
  const style = styles.includes(spec.style) ? spec.style : 'meadow';
  const motifName = motifs.includes(spec.motif) ? spec.motif : 'bloom';
  const avgLum = (luminance(p[0]) + luminance(p[1]) + luminance(p[2])) / 3;
  const dark = style === 'night' || (style === 'abstract' && avgLum < 0.5);
  const ctx: Ctx = {
    rand: mulberry32(spec.seed),
    style,
    motif: motifName,
    p,
    dark,
    defs: [],
    parts: [],
  };
  background(ctx);
  motif(ctx);
  // A soft vignette binds the composition together.
  ctx.defs.push(
    `<radialGradient id="vignette" cx="50%" cy="45%" r="75%"><stop offset="0.55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.28"/></radialGradient>`,
  );
  ctx.parts.push(`<rect width="${WIDTH}" height="${HEIGHT}" fill="url(#vignette)"/>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}" role="img">
<defs>${ctx.defs.join('')}</defs>
${ctx.parts.join('\n')}
</svg>`;
}
