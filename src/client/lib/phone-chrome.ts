/**
 * Small pure rules behind the phone chrome: which dock tab reads as selected, and whether the
 * resident's latest thought is fresh enough to show as the speech card above the dock.
 */

export type DockTabId = 'notes' | 'note' | 'pond' | 'spawn' | 'more';

export interface DockSelectionState {
  panelOpen: boolean;
  moreOpen: boolean;
  noteOpen: boolean;
  spawnOpen: boolean;
  /** Any sheet reached from More (offering, wish, bench, sandbox, the Window Shelf…). */
  moreChildOpen?: boolean;
}

/** The dock tab that should look pressed. The most recently opened surface wins when several are up. */
export function activeDockTab(state: DockSelectionState): DockTabId | null {
  if (state.noteOpen) return 'note';
  if (state.spawnOpen) return 'spawn';
  if (state.moreOpen || state.moreChildOpen) return 'more';
  if (state.panelOpen) return 'notes';
  return null;
}

/** How long a thought stays news on a phone, and how long the card lingers once shown. */
export const PHONE_THOUGHT_MAX_AGE_MS = 5 * 60_000;
export const PHONE_THOUGHT_LINGER_MS = 30_000;

/** True when a thought is recent enough to surface as the phone speech card. */
export function isFreshThought(createdAt: string, now: number, maxAgeMs = PHONE_THOUGHT_MAX_AGE_MS): boolean {
  const at = Date.parse(createdAt);
  if (!Number.isFinite(at)) return false;
  return now - at < maxAgeMs;
}

/** Trims a thought for the collapsed card. CSS clamps to two lines; this keeps the DOM text short. */
export function speechPreview(body: string, max = 160): string {
  const text = body.replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}
