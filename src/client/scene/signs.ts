import type * as THREE from 'three';
import { canvasTexture, mulberry32 } from './utils';

/**
 * Small painted signs so boards and screens never read as blank panels, especially in the
 * close phone framing. Everything is drawn once with canvas system fonts — no dynamic text.
 */

const SERIF = 'Georgia, "Times New Roman", serif';
const SANS = '"Trebuchet MS", "Segoe UI", system-ui, sans-serif';

function wobblyLine(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, rand: () => number): void {
  ctx.beginPath();
  ctx.moveTo(x, y);
  const steps = 6;
  for (let i = 1; i <= steps; i += 1) {
    ctx.lineTo(x + (width * i) / steps, y + (rand() - 0.5) * 3);
  }
  ctx.stroke();
}

function paperSheet(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  tilt: number,
  rand: () => number,
  lines: number,
): void {
  ctx.save();
  ctx.translate(x + w / 2, y + h / 2);
  ctx.rotate(tilt);
  ctx.fillStyle = 'rgba(40, 26, 12, 0.22)';
  ctx.fillRect(-w / 2 + 4, -h / 2 + 5, w, h);
  ctx.fillStyle = '#f4ead4';
  ctx.fillRect(-w / 2, -h / 2, w, h);
  ctx.strokeStyle = 'rgba(92, 70, 44, 0.55)';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  for (let i = 0; i < lines; i += 1) {
    const lw = w * (0.55 + rand() * 0.28);
    wobblyLine(ctx, -w / 2 + 14, -h / 2 + 26 + i * 18, lw, rand);
  }
  // A red pin.
  ctx.fillStyle = '#b8624f';
  ctx.beginPath();
  ctx.arc(0, -h / 2 + 8, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** The notice board face: warm cork, a painted NOTICES header and a couple of hand-lined sheets. */
export function noticeBoardTexture(): THREE.CanvasTexture {
  return canvasTexture(512, 286, (ctx) => {
    const rand = mulberry32(4242);
    ctx.fillStyle = '#b99566';
    ctx.fillRect(0, 0, 512, 286);
    // Cork speckle.
    for (let i = 0; i < 900; i += 1) {
      ctx.fillStyle = rand() > 0.5 ? 'rgba(120, 86, 48, 0.22)' : 'rgba(232, 204, 160, 0.2)';
      ctx.fillRect(rand() * 512, rand() * 286, 2 + rand() * 2, 2 + rand() * 2);
    }
    // Header banner.
    ctx.fillStyle = '#efe2c4';
    ctx.beginPath();
    ctx.moveTo(176, 10);
    ctx.lineTo(336, 10);
    ctx.lineTo(328, 26);
    ctx.lineTo(336, 42);
    ctx.lineTo(176, 42);
    ctx.lineTo(184, 26);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#5a4128';
    ctx.font = `700 22px ${SANS}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('NOTICES', 256, 27);
    // Sheets pinned around the edges (live notes are pinned on top of these).
    paperSheet(ctx, 22, 70, 112, 132, -0.06, rand, 5);
    paperSheet(ctx, 384, 84, 104, 118, 0.05, rand, 4);
    paperSheet(ctx, 206, 150, 100, 110, 0.03, rand, 4);
    // A tiny painted leaf in the corner.
    ctx.strokeStyle = '#4c6b3f';
    ctx.fillStyle = '#7a9a5c';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(470, 250, 16, 8, -0.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  });
}

/** A pencil sketch on the easel while there is no painting yet, so it never reads as a blank sheet. */
export function easelSketchTexture(): THREE.CanvasTexture {
  return canvasTexture(384, 288, (ctx) => {
    const rand = mulberry32(77);
    ctx.fillStyle = '#f1e6cf';
    ctx.fillRect(0, 0, 384, 288);
    ctx.strokeStyle = 'rgba(70, 58, 44, 0.6)';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    // Rolling hills.
    ctx.beginPath();
    ctx.moveTo(20, 200);
    ctx.quadraticCurveTo(110, 130, 200, 190);
    ctx.quadraticCurveTo(280, 240, 364, 170);
    ctx.stroke();
    // Sun.
    ctx.beginPath();
    ctx.arc(286, 84, 30, 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(286 + Math.cos(a) * 40, 84 + Math.sin(a) * 40);
      ctx.lineTo(286 + Math.cos(a) * 52, 84 + Math.sin(a) * 52);
      ctx.stroke();
    }
    // A little tree.
    ctx.beginPath();
    ctx.moveTo(96, 176);
    ctx.lineTo(96, 132);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(96, 112, 26, 0, Math.PI * 2);
    ctx.stroke();
    // Soft colour wash.
    ctx.fillStyle = 'rgba(122, 154, 92, 0.22)';
    ctx.beginPath();
    ctx.moveTo(20, 200);
    ctx.quadraticCurveTo(110, 130, 200, 190);
    ctx.quadraticCurveTo(280, 240, 364, 170);
    ctx.lineTo(364, 270);
    ctx.lineTo(20, 270);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(241, 196, 107, 0.35)';
    ctx.beginPath();
    ctx.arc(286, 84, 28, 0, Math.PI * 2);
    ctx.fill();
    // Hatching.
    for (let i = 0; i < 14; i += 1) {
      const x = 40 + rand() * 300;
      const y = 214 + rand() * 40;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 10, y - 8);
      ctx.stroke();
    }
  });
}

/** The face of a resident-written window kiosk: a warm glowing lantern and a small PopPop wordmark. */
export function kioskScreenTexture(accent: string): THREE.CanvasTexture {
  return canvasTexture(384, 312, (ctx) => {
    const grad = ctx.createLinearGradient(0, 0, 0, 312);
    grad.addColorStop(0, '#2b2418');
    grad.addColorStop(1, '#16120c');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 384, 312);
    // Soft accent glow behind the lantern.
    const glow = ctx.createRadialGradient(192, 132, 10, 192, 132, 150);
    glow.addColorStop(0, accent);
    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 384, 312);
    ctx.globalAlpha = 1;
    // Lantern.
    ctx.strokeStyle = '#fbe9c2';
    ctx.lineWidth = 6;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(192, 52);
    ctx.lineTo(192, 72);
    ctx.moveTo(170, 72);
    ctx.lineTo(214, 72);
    ctx.moveTo(170, 196);
    ctx.lineTo(214, 196);
    ctx.stroke();
    ctx.fillStyle = '#ffd98e';
    ctx.beginPath();
    ctx.moveTo(160, 100);
    ctx.quadraticCurveTo(160, 76, 192, 76);
    ctx.quadraticCurveTo(224, 76, 224, 100);
    ctx.lineTo(224, 166);
    ctx.quadraticCurveTo(224, 192, 192, 192);
    ctx.quadraticCurveTo(160, 192, 160, 166);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fff6dc';
    ctx.beginPath();
    ctx.ellipse(192, 136, 10, 18, 0, 0, Math.PI * 2);
    ctx.fill();
    // Wordmark.
    ctx.fillStyle = '#fbe9c2';
    ctx.font = `700 40px ${SERIF}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('PopPop', 192, 252);
    ctx.fillStyle = 'rgba(251, 233, 194, 0.65)';
    ctx.font = `600 16px ${SANS}`;
    ctx.fillText('A  W I N D O W', 192, 284);
  });
}
