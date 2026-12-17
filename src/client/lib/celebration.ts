import type { GrowthCelebration } from '../../shared/types';

/** localStorage key for the newest growth event this browser has already seen, per clearing. */
export function seenCelebrationKey(slug: string): string {
  return `poppop.celebration.seen.v1:${slug || 'home'}`;
}

export type CelebrationDecision = { kind: 'ignore' } | { kind: 'baseline' } | { kind: 'celebrate'; id: number };

/**
 * Decide what a snapshot's growth event means for this viewer. The first event a browser ever
 * sees becomes a quiet baseline, so old growth never replays on page load — only growth that
 * happens while someone is watching gets a celebration. A seen id of `0` means the browser met
 * this resident before any growth, so the first event (id > 0) celebrates.
 */
export function nextCelebration(
  prevSeenId: number | null,
  next: GrowthCelebration | null | undefined,
): CelebrationDecision {
  if (!next || !Number.isInteger(next.id) || next.id <= 0) return { kind: 'ignore' };
  if (prevSeenId === null) return { kind: 'baseline' };
  if (next.id <= prevSeenId) return { kind: 'ignore' };
  return { kind: 'celebrate', id: next.id };
}

/**
 * Parse a stored seen id. `0` is an initialized baseline for a resident with no growth yet, so
 * their first real event still celebrates; anything unreadable counts as "never seen".
 */
export function parseSeenCelebration(raw: string | null): number | null {
  if (raw === null || raw.trim() === '') return null;
  const id = Number(raw);
  return Number.isInteger(id) && id >= 0 ? id : null;
}

export function celebrationCopy(
  event: GrowthCelebration,
  name: string,
): { title: string; subtitle: string; badge: string } {
  const stage = event.stageLabel.toLowerCase();
  if (event.stageChanged) {
    return {
      title: `${name} grew into a ${stage}`,
      subtitle: `Level ${event.level} — a whole new season of growing.`,
      badge: event.stageLabel,
    };
  }
  return {
    title: `${name} reached Level ${event.level}`,
    subtitle: `Still a ${stage} — the road goes on.`,
    badge: event.stageLabel,
  };
}
