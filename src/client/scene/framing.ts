/**
 * Camera framing rules for the clearing. Desktop keeps the classic wide orbit; narrow portrait
 * screens (phones, tall tablets) get a closer orbit on the resident and a vertical view offset
 * so the focal point lands in the clear band between the top bar and the bottom dock.
 */

export interface OrbitFraming {
  portrait: boolean;
  /** Vertical field of view in degrees for the orbit camera. */
  fov: number;
  /** Multiplier on the default camera→target offset (1 = desktop distance). */
  distanceScale: number;
  /** Pixels to shift the rendered view so the target sits this far above the canvas centre. */
  viewOffsetY: number;
}

/** Approximate phone chrome heights (CSS px, excluding safe areas) the focal band must avoid. */
export const PHONE_TOP_CHROME = 60;
export const PHONE_BOTTOM_CHROME = 140;

/** Default orbit offset from target to camera, matching the desktop opening shot. */
export const DEFAULT_ORBIT_OFFSET = { x: 0, y: 12.9, z: 25 } as const;
/**
 * Portrait orbit: a little steeper than desktop so the bottom of a tall frame lands on grass in
 * front of the resident rather than on the sky past the island rim.
 */
export const PORTRAIT_ORBIT_OFFSET = { x: 0, y: 14.2, z: 19.6 } as const;
/** How far the portrait focus is pulled from the resident toward the clearing centre (0 = on it). */
export const PORTRAIT_CENTRE_PULL = 0.3;

export function isPortraitViewport(width: number, height: number): boolean {
  if (width <= 0 || height <= 0) return false;
  const aspect = width / height;
  return aspect < 0.8 || (width <= 720 && aspect < 1);
}

export function orbitFraming(width: number, height: number): OrbitFraming {
  if (!isPortraitViewport(width, height)) {
    return { portrait: false, fov: 42, distanceScale: 1, viewOffsetY: 0 };
  }
  const aspect = width / height;
  // Taller screens see less sideways at a fixed vertical FOV; open it up a little (capped) so the
  // clearing still reads, then pull the camera in so the resident is a clear subject.
  const fov = Math.round(Math.min(50, 42 + (0.8 - Math.min(0.8, aspect)) * 24));
  // Relative to the desktop distance (|DEFAULT_ORBIT_OFFSET| ≈ 28): roughly 15–25% closer.
  const distanceScale = aspect < 0.55 ? 0.78 : 0.84;
  // Centre of the clear band sits (bottom - top) / 2 above the canvas centre; never more than 8% of the height.
  const band = (PHONE_BOTTOM_CHROME - PHONE_TOP_CHROME) / 2;
  const viewOffsetY = Math.round(Math.min(band, height * 0.08));
  return { portrait: true, fov, distanceScale, viewOffsetY };
}

const DEFAULT_LENGTH = Math.hypot(DEFAULT_ORBIT_OFFSET.x, DEFAULT_ORBIT_OFFSET.y, DEFAULT_ORBIT_OFFSET.z);
const PORTRAIT_LENGTH = Math.hypot(PORTRAIT_ORBIT_OFFSET.x, PORTRAIT_ORBIT_OFFSET.y, PORTRAIT_ORBIT_OFFSET.z);

/**
 * Azimuth offsets (degrees) tried in order when the default phone orbit has something tall
 * (a landmark tree, a settlement, a great work) sitting between the camera and the resident.
 * Rotating the orbit sideways keeps the resident centred while finding a clear line of sight.
 */
export const PORTRAIT_AZIMUTH_STEPS = [0, 26, -26, 52, -52, 88, -88, 124, -124, 180] as const;

/** Rotate the portrait orbit offset around the resident; positive swings the camera toward +x. */
export function portraitOrbitOffset(azimuthDeg: number): { x: number; y: number; z: number } {
  const angle = (azimuthDeg * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const { x, y, z } = PORTRAIT_ORBIT_OFFSET;
  return { x: x * cos + z * sin, y, z: -x * sin + z * cos };
}

/**
 * Camera position for an orbit that looks at `target`. Portrait framings use the steeper
 * portrait direction at `distanceScale` × the desktop distance (optionally swung around the
 * resident by `azimuthDeg` to dodge an occluder); desktop keeps the classic offset.
 */
export function framedCameraPosition(
  target: { x: number; y: number; z: number },
  framing: Pick<OrbitFraming, 'distanceScale' | 'portrait'>,
  azimuthDeg = 0,
): { x: number; y: number; z: number } {
  const dir = framing.portrait ? portraitOrbitOffset(azimuthDeg) : DEFAULT_ORBIT_OFFSET;
  const k = (framing.distanceScale * DEFAULT_LENGTH) / (framing.portrait ? PORTRAIT_LENGTH : DEFAULT_LENGTH);
  return { x: target.x + dir.x * k, y: target.y + dir.y * k, z: target.z + dir.z * k };
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/**
 * Pick the first portrait camera around the resident whose view is not blocked; falls back to
 * the classic straight-on shot when every candidate is blocked (or none exist).
 */
export function choosePortraitCamera(
  focus: Vec3,
  framing: Pick<OrbitFraming, 'distanceScale' | 'portrait'>,
  isBlocked: (camera: Vec3) => boolean,
): { position: Vec3; azimuthDeg: number } {
  for (const azimuthDeg of PORTRAIT_AZIMUTH_STEPS) {
    const position = framedCameraPosition(focus, framing, azimuthDeg);
    if (!isBlocked(position)) return { position, azimuthDeg };
  }
  return { position: framedCameraPosition(focus, framing, 0), azimuthDeg: 0 };
}

/**
 * Where a portrait phone should look: straight at the resident, except that a resident near the
 * front rim (toward the camera, +z) is looked at from a point nudged back toward the centre so the
 * bottom of the tall frame keeps grass under it. Only depth moves, so the resident stays centred.
 */
export function portraitFocus(resident: { x: number; z: number }, pull = PORTRAIT_CENTRE_PULL): { x: number; y: number; z: number } {
  const k = Math.max(0, Math.min(1, 1 - pull));
  return { x: resident.x, y: 1, z: resident.z > 0 ? resident.z * k : resident.z };
}
