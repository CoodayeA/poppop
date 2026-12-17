import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  PHONE_THOUGHT_MAX_AGE_MS,
  activeDockTab,
  isFreshThought,
  speechPreview,
} from '../src/client/lib/phone-chrome';
import {
  DEFAULT_ORBIT_OFFSET,
  PORTRAIT_AZIMUTH_STEPS,
  PORTRAIT_CENTRE_PULL,
  PORTRAIT_ORBIT_OFFSET,
  choosePortraitCamera,
  framedCameraPosition,
  isPortraitViewport,
  orbitFraming,
  portraitFocus,
  portraitOrbitOffset,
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

  it('swings the portrait orbit sideways without changing its radius or height', () => {
    expect(portraitOrbitOffset(0)).toEqual(PORTRAIT_ORBIT_OFFSET);
    const length = Math.hypot(PORTRAIT_ORBIT_OFFSET.x, PORTRAIT_ORBIT_OFFSET.y, PORTRAIT_ORBIT_OFFSET.z);
    for (const deg of [26, -26, 52, -52, 88, 180]) {
      const offset = portraitOrbitOffset(deg);
      expect(offset.y).toBeCloseTo(PORTRAIT_ORBIT_OFFSET.y, 6);
      expect(Math.hypot(offset.x, offset.y, offset.z)).toBeCloseTo(length, 6);
    }
    const right = portraitOrbitOffset(26);
    expect(right.x).toBeGreaterThan(0);
    expect(portraitOrbitOffset(-26).x).toBeLessThan(0);
    expect(portraitOrbitOffset(180).z).toBeLessThan(0);
  });

  it('swings around a blocker and keeps the resident centred at the same distance', () => {
    const framing = orbitFraming(390, 844);
    const focus = { x: -6.8, y: 1, z: 3.5 };
    const base = framedCameraPosition(focus, framing);
    const blockedCameras: Array<{ x: number; y: number; z: number }> = [];
    const choice = choosePortraitCamera(focus, framing, (camera) => {
      blockedCameras.push(camera);
      return Math.abs(camera.x - base.x) < 0.01;
    });
    expect(blockedCameras).toHaveLength(2);
    expect(choice.azimuthDeg).toBe(26);
    expect(choice.position).toEqual(framedCameraPosition(focus, framing, 26));
    expect(choice.position.x).toBeGreaterThan(focus.x + 1);
    const distance = (p: { x: number; y: number; z: number }) => Math.hypot(p.x - focus.x, p.y - focus.y, p.z - focus.z);
    expect(distance(choice.position)).toBeCloseTo(distance(base), 5);
    expect(choice.position.y).toBeCloseTo(base.y, 5);
  });

  it('falls back to the classic straight-on shot when every azimuth is blocked', () => {
    const framing = orbitFraming(390, 844);
    const focus = { x: 2, y: 1, z: -1 };
    let tries = 0;
    const choice = choosePortraitCamera(focus, framing, () => {
      tries += 1;
      return true;
    });
    expect(tries).toBe(PORTRAIT_AZIMUTH_STEPS.length);
    expect(choice.azimuthDeg).toBe(0);
    expect(choice.position).toEqual(framedCameraPosition(focus, framing));
  });

  it('fades the intro card when its story scrolls below the fold', () => {
    const modals = readFileSync(new URL('../src/client/components/Modals.tsx', import.meta.url), 'utf8');
    expect(modals).toContain('useMoreBelow(scrollRef');
    expect(modals).toContain('intro-scroll scroll-fade');
  });

  it('keeps the framing chooser wired to the live 3D scene', () => {
    const scene = readFileSync(new URL('../src/client/scene/WorldScene.ts', import.meta.url), 'utf8');
    expect(scene).toContain('choosePortraitCamera(focus, this.framing');
    expect(scene).toContain('portraitViewBlocked(');
    expect(scene).toContain('this.scene.updateMatrixWorld(true)');
    expect(scene).toContain("kind === 'creature' || kind === 'guest'");
    expect(scene).toContain('!cursor.visible');
    expect(scene).toContain('isInstancedMesh');
    expect(scene).toContain('material.transparent');
    expect(scene).toContain('this.portraitOpeningFramed');
  });
});
