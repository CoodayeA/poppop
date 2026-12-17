import { describe, expect, it } from 'vitest';
import {
  PHONE_THOUGHT_MAX_AGE_MS,
  activeDockTab,
  isFreshThought,
  speechPreview,
} from '../src/client/lib/phone-chrome';
import {
  DEFAULT_ORBIT_OFFSET,
  PORTRAIT_CENTRE_PULL,
  framedCameraPosition,
  isPortraitViewport,
  orbitFraming,
  portraitFocus,
} from '../src/client/scene/framing';

const closed = { panelOpen: false, moreOpen: false, noteOpen: false, spawnOpen: false };

describe('activeDockTab', () => {
  it('selects nothing when every surface is closed', () => {
    expect(activeDockTab(closed)).toBeNull();
  });

  it('selects Notes while the field notes panel is open', () => {
    expect(activeDockTab({ ...closed, panelOpen: true })).toBe('notes');
  });

  it('selects More for the More sheet and anything opened from it', () => {
    expect(activeDockTab({ ...closed, moreOpen: true })).toBe('more');
    expect(activeDockTab({ ...closed, moreChildOpen: true })).toBe('more');
  });

  it('prefers the composer the visitor just opened over a panel left open behind it', () => {
    expect(activeDockTab({ ...closed, panelOpen: true, noteOpen: true })).toBe('note');
    expect(activeDockTab({ ...closed, panelOpen: true, spawnOpen: true })).toBe('spawn');
    expect(activeDockTab({ ...closed, panelOpen: true, moreOpen: true })).toBe('more');
  });
});

describe('phone speech card', () => {
  const now = Date.parse('2026-12-17T12:00:00Z');

  it('treats recent thoughts as fresh and old or invalid ones as stale', () => {
    expect(isFreshThought('2026-12-17T11:59:00Z', now)).toBe(true);
    expect(isFreshThought(new Date(now - PHONE_THOUGHT_MAX_AGE_MS - 1).toISOString(), now)).toBe(false);
    expect(isFreshThought('not a date', now)).toBe(false);
  });

  it('collapses whitespace and trims long thoughts with an ellipsis', () => {
    expect(speechPreview('  the   pond\nis  still ')).toBe('the pond is still');
    const long = 'a'.repeat(300);
    const preview = speechPreview(long, 40);
    expect(preview).toHaveLength(40);
    expect(preview.endsWith('…')).toBe(true);
  });
});

describe('portrait camera framing', () => {
  it('detects portrait phones and tall tablets but not desktops or landscape phones', () => {
    expect(isPortraitViewport(390, 844)).toBe(true);
    expect(isPortraitViewport(320, 568)).toBe(true);
    expect(isPortraitViewport(768, 1024)).toBe(true);
    expect(isPortraitViewport(1440, 900)).toBe(false);
    expect(isPortraitViewport(844, 390)).toBe(false);
    expect(isPortraitViewport(0, 0)).toBe(false);
  });

  it('leaves the desktop camera exactly as it was', () => {
    expect(orbitFraming(1440, 900)).toEqual({ portrait: false, fov: 42, distanceScale: 1, viewOffsetY: 0 });
  });

  it('pulls phones 15–25% closer, widens the lens a little and lifts the focal point', () => {
    for (const [w, h] of [
      [390, 844],
      [360, 720],
      [320, 568],
    ]) {
      const f = orbitFraming(w, h);
      expect(f.portrait).toBe(true);
      expect(f.distanceScale).toBeGreaterThanOrEqual(0.75);
      expect(f.distanceScale).toBeLessThanOrEqual(0.85);
      expect(f.fov).toBeGreaterThan(42);
      expect(f.fov).toBeLessThanOrEqual(50);
      expect(f.viewOffsetY).toBeGreaterThan(0);
      expect(f.viewOffsetY).toBeLessThanOrEqual(h * 0.08);
    }
  });

  it('places the portrait camera closer than the desktop one, looking down a little more steeply', () => {
    const target = { x: 2, y: 1, z: -3 };
    const desk = framedCameraPosition(target, { portrait: false, distanceScale: 1 });
    expect(desk).toEqual({ x: 2 + DEFAULT_ORBIT_OFFSET.x, y: 1 + DEFAULT_ORBIT_OFFSET.y, z: -3 + DEFAULT_ORBIT_OFFSET.z });
    const phone = framedCameraPosition(target, orbitFraming(390, 844));
    const dist = (p: { x: number; y: number; z: number }) => Math.hypot(p.x - target.x, p.y - target.y, p.z - target.z);
    expect(dist(phone) / dist(desk)).toBeCloseTo(orbitFraming(390, 844).distanceScale, 5);
    const pitch = (p: { x: number; y: number; z: number }) => Math.atan2(p.y - target.y, Math.hypot(p.x - target.x, p.z - target.z));
    expect(pitch(phone)).toBeGreaterThan(pitch(desk));
  });

  it('keeps the resident horizontally centred and only pulls front-rim residents back toward the middle', () => {
    expect(portraitFocus({ x: -4, z: -6 })).toEqual({ x: -4, y: 1, z: -6 });
    const front = portraitFocus({ x: 3, z: 8 });
    expect(front.x).toBe(3);
    expect(front.z).toBeCloseTo(8 * (1 - PORTRAIT_CENTRE_PULL), 5);
  });
});
