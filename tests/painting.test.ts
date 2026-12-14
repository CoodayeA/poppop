import { describe, expect, it } from 'vitest';
import { renderPainting } from '../src/server/painting';
import type { PaintingSpec } from '../src/shared/types';

const spec: PaintingSpec = {
  palette: ['#e0b486', '#4c7369', '#22333d'],
  style: 'night',
  motif: 'orbit',
  seed: 12345,
};

describe('painting generator', () => {
  it('renders deterministic SVG for a spec', () => {
    const a = renderPainting(spec);
    const b = renderPainting(spec);
    expect(a).toBe(b);
    expect(a.startsWith('<svg')).toBe(true);
    expect(a).toContain('</svg>');
  });

  it('produces different pictures for different seeds', () => {
    expect(renderPainting({ ...spec, seed: 1 })).not.toBe(renderPainting({ ...spec, seed: 2 }));
  });

  it('handles every style and motif without throwing', () => {
    for (const style of ['meadow', 'night', 'sea', 'sky', 'abstract'] as const) {
      for (const motif of ['bloom', 'orbit', 'feather', 'wave', 'spiral', 'constellation'] as const) {
        const svg = renderPainting({ ...spec, style, motif });
        expect(svg).toContain('<svg');
        expect(svg.length).toBeGreaterThan(1000);
      }
    }
  });

  it('never includes script or arbitrary markup from inputs', () => {
    const svg = renderPainting({
      palette: ['#ffffff', '#000000', '#ff00ff'],
      style: 'abstract',
      motif: 'constellation',
      seed: 99,
    });
    expect(svg).not.toContain('<script');
    expect(svg).not.toContain('onload');
  });
});
