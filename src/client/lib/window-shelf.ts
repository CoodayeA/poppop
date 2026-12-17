import type { Creation } from '../../shared/types';

/** Maximum number of live miniature iframes mounted simultaneously on The Window Shelf. */
export const MAX_LIVE_WINDOW_PREVIEWS = 6;

function timestampMs(iso: string): number {
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Selects playable resident-written web windows that have a non-empty `renderUrl`,
 * ordered newest `updatedAt` first (tie-breaking by `id` descending). Never mutates `creations`.
 */
export function selectWindows(creations: readonly Creation[]): Creation[] {
  return creations
    .filter(
      (creation) =>
        creation.kind === 'web' &&
        typeof creation.renderUrl === 'string' &&
        creation.renderUrl.trim().length > 0,
    )
    .sort((a, b) => {
      const diff = timestampMs(b.updatedAt) - timestampMs(a.updatedAt);
      if (diff !== 0) return diff;
      return b.id - a.id;
    });
}

/**
 * Splits a list of windows into live-preview cards (capped at `max`, default 6) and
 * overflow compact cards so the shelf stays light on phones. Never mutates `windows`.
 */
export function previewWindows(
  windows: readonly Creation[],
  max = MAX_LIVE_WINDOW_PREVIEWS,
): { previews: Creation[]; rest: Creation[] } {
  const limit = Number.isFinite(max) ? Math.max(0, Math.floor(max)) : MAX_LIVE_WINDOW_PREVIEWS;
  return {
    previews: windows.slice(0, limit),
    rest: windows.slice(limit),
  };
}

/** Human-friendly count label for dock hints and shelf headers (e.g. "1 window", "2 windows"). */
export function windowShelfCountLabel(count: number): string {
  const safe = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  return safe === 1 ? '1 window' : `${safe} windows`;
}
