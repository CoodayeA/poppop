/** Pure helpers for live co-presence UI (who else is in the clearing). */
import type { VisitorWisp } from '../../shared/types';

/** Anonymous visitors are named "<Something> Wanderer" by the server (see src/server/wisps.ts). */
export function isAnonymousWispName(name: string): boolean {
  return /\bWanderer$/.test(name.trim());
}

function shortName(name: string, max = 16): string {
  const trimmed = name.trim();
  return trimmed.length > max ? `${trimmed.slice(0, max - 1).trimEnd()}…` : trimmed;
}

/**
 * Pill text. `others` are the other visitors' wisps (never yourself); `watchers` is the server's
 * live count, which includes you.
 */
export function watcherSummary(others: VisitorWisp[], watchers: number): string {
  if (others.length === 0) {
    if (watchers <= 0) return 'only the wind is watching';
    if (watchers === 1) return 'just you, for now';
    return `${watchers} watching`;
  }
  // Lead with someone signed in when we can; anonymous names are friendly but long.
  const lead = others.find((v) => !isAnonymousWispName(v.name)) ?? others[0];
  const name = shortName(lead.name);
  if (others.length === 1) return `${name} is here too`;
  return `${name} + ${others.length - 1} watching`;
}

/**
 * Ids in `next` that weren't seen before. Returns nothing for the first batch after (re)connecting
 * (`initialized` false), so only genuine arrivals are announced.
 */
export function newVisitorIds(seen: ReadonlySet<string>, next: VisitorWisp[], initialized: boolean): string[] {
  if (!initialized) return [];
  return next.filter((v) => !seen.has(v.id)).map((v) => v.id);
}

/** Toast for visitors who just arrived; quiet and brief, collapses a burst into one line. */
export function arrivalNotice(arrived: VisitorWisp[]): string | null {
  if (arrived.length === 0) return null;
  if (arrived.length === 1) return `${shortName(arrived[0].name, 24)} drifted into the clearing.`;
  return `${shortName(arrived[0].name, 24)} and ${arrived.length - 1} more drifted into the clearing.`;
}
