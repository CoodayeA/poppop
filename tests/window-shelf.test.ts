import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  MAX_LIVE_WINDOW_PREVIEWS,
  previewWindows,
  selectWindows,
  windowShelfCountLabel,
} from '../src/client/lib/window-shelf';
import type { Creation } from '../src/shared/types';

function makeCreation(overrides: Partial<Creation> & { id: number }): Creation {
  return {
    kind: 'web',
    title: `Window ${overrides.id}`,
    description: 'A small living page.',
    accent: '#c98a3c',
    anchor: { place: 'hollow', offsetX: 0, offsetZ: 0 },
    version: 1,
    spec: null,
    renderUrl: `/api/creations/${overrides.id}/render`,
    createdAt: '2026-12-17T08:00:00.000Z',
    updatedAt: '2026-12-17T09:00:00.000Z',
    ...overrides,
  };
}

describe('window-shelf helpers', () => {
  it('filters to web creations with a non-empty renderUrl', () => {
    const items: Creation[] = [
      makeCreation({ id: 1, kind: 'web', renderUrl: '/api/creations/1/render' }),
      makeCreation({ id: 2, kind: 'object', renderUrl: null }),
      makeCreation({ id: 3, kind: 'mesh', renderUrl: '/api/creations/3/render' }),
      makeCreation({ id: 4, kind: 'web', renderUrl: null }),
      makeCreation({ id: 5, kind: 'web', renderUrl: '' }),
      makeCreation({ id: 6, kind: 'web', renderUrl: '   ' }),
      makeCreation({ id: 7, kind: 'web', renderUrl: '/api/creations/7/render' }),
    ];

    const selected = selectWindows(items);
    expect(selected.map((c) => c.id)).toEqual([7, 1]);
  });

  it('sorts newest updatedAt first, tie-breaking by id desc, without mutating input', () => {
    const older = makeCreation({ id: 10, updatedAt: '2026-12-16T12:00:00.000Z' });
    const tiedLow = makeCreation({ id: 15, updatedAt: '2026-12-17T10:00:00.000Z' });
    const tiedHigh = makeCreation({ id: 22, updatedAt: '2026-12-17T10:00:00.000Z' });
    const newest = makeCreation({ id: 12, updatedAt: '2026-12-17T14:30:00.000Z' });

    const input = [older, tiedLow, newest, tiedHigh];
    const snapshot = [...input];

    const selected = selectWindows(input);
    expect(selected.map((c) => c.id)).toEqual([12, 22, 15, 10]);
    expect(input).toEqual(snapshot);
  });

  it('caps live previews at 6 by default and moves overflow into rest without mutating', () => {
    const all = Array.from({ length: 9 }, (_, i) => makeCreation({ id: i + 1 }));
    const snapshot = [...all];

    const { previews, rest } = previewWindows(all);
    expect(MAX_LIVE_WINDOW_PREVIEWS).toBe(6);
    expect(previews.map((c) => c.id)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(rest.map((c) => c.id)).toEqual([7, 8, 9]);
    expect(all).toEqual(snapshot);

    expect(previewWindows(all, 2)).toEqual({
      previews: all.slice(0, 2),
      rest: all.slice(2),
    });
    expect(previewWindows(all, 0)).toEqual({
      previews: [],
      rest: all,
    });
  });

  it('formats singular and plural window count labels', () => {
    expect(windowShelfCountLabel(0)).toBe('0 windows');
    expect(windowShelfCountLabel(1)).toBe('1 window');
    expect(windowShelfCountLabel(2)).toBe('2 windows');
    expect(windowShelfCountLabel(12)).toBe('12 windows');
  });
});

describe('window-shelf source guards', () => {
  const root = resolve(import.meta.dirname, '..');

  it('keeps preview iframes sandboxed, lazy, and non-focusable in WindowShelf', () => {
    const src = readFileSync(resolve(root, 'src/client/components/WindowShelf.tsx'), 'utf8');
    expect(src).toContain('sandbox="allow-scripts allow-pointer-lock"');
    expect(src).toContain('referrerPolicy="no-referrer"');
    expect(src).toContain('loading="lazy"');
    expect(src).toContain('aria-hidden="true"');
    expect(src).toContain('tabIndex={-1}');
    expect(src).toContain('className="window-shelf-iframe"');
  });

  it('keeps preview iframes non-interactive via pointer-events: none in styles.css', () => {
    const css = readFileSync(resolve(root, 'src/client/styles.css'), 'utf8');
    const iframeRule = css.match(/\.window-shelf-iframe\s*\{[^}]*\}/);
    expect(iframeRule?.[0]).toContain('pointer-events: none;');
    expect(css).toContain('.window-shelf-card');
  });

  it('neutralizes hover transform on the stretched .window-shelf-open button to prevent flicker', () => {
    const css = readFileSync(resolve(root, 'src/client/styles.css'), 'utf8');
    const openHoverRule = css.match(/\.window-shelf-open:hover[^{}]*\{[^}]*\}/);
    expect(openHoverRule?.[0]).toContain('transform: none;');
  });

  it('wires WindowShelf and the gated windows dock entry into App.tsx', () => {
    const app = readFileSync(resolve(root, 'src/client/App.tsx'), 'utf8');
    expect(app).toContain("import { WindowShelf } from './components/WindowShelf'");
    expect(app).toContain("id: 'windows'");
    expect(app).toContain('windows.length > 0');
    expect(app).toContain('<WindowShelf');
    expect(app).toContain('setWindowShelfOpen(false)');
  });
});
