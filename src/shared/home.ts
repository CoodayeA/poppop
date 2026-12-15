/**
 * The resident's home: a few reliable spots around and inside the Hollow where it can put keepsakes
 * it owns and small furnishings it makes. The server owns placement; clients only draw it.
 */
export const HOME_SPOTS = ['doorstep', 'windowsill', 'garden_edge', 'shelf'] as const;
export type HomeSpot = (typeof HOME_SPOTS)[number];

export const HOME_SPOT_META: Record<HomeSpot, { label: string; capacity: number }> = {
  doorstep: { label: 'the doorstep', capacity: 2 },
  windowsill: { label: 'the windowsill', capacity: 3 },
  garden_edge: { label: 'the garden edge by the door', capacity: 3 },
  shelf: { label: 'the shelf inside', capacity: 4 },
};

export const FURNISHING_KINDS = ['lamp', 'seat', 'chime'] as const;
export type FurnishingKind = (typeof FURNISHING_KINDS)[number];

export const FURNISHING_META: Record<FurnishingKind, string> = {
  lamp: 'glows after dusk',
  seat: 'a place to sit',
  chime: 'sways and rings when the wind picks up',
};

/** Made furnishings plus placed keepsakes, per clearing, for the pilot. */
export const MAX_HOME_ITEMS = 16;

export interface HomeItem {
  id: number;
  kind: 'keepsake' | FurnishingKind;
  /** "offering:<id>" or "find:<eventKey>" for keepsakes; null for things the resident made. */
  source: string | null;
  label: string;
  maker: string;
  /** null while stored away. */
  spot: HomeSpot | null;
  createdAt: string;
  placedAt: string | null;
  /** How many times it has been put somewhere. */
  moves: number;
}

/** A keepsake the resident owns but has not placed yet. */
export interface LooseKeepsake {
  source: string;
  label: string;
}

export type DecorateRequest =
  | { action: 'place'; item: string; spot: HomeSpot }
  | { action: 'make'; kind: FurnishingKind; name: string; spot: HomeSpot }
  | { action: 'store'; item: string };

export interface HomeView {
  items: HomeItem[];
  loose: LooseKeepsake[];
}
