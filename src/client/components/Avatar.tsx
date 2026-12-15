import type { WorldStatus } from '../../shared/types';

const AVATAR_COLORS = ['#5f7d57', '#c98a3c', '#b4613e', '#6b7fa6', '#8a6aa0', '#3f7f7a', '#a0715a'];

function avatarColor(seed: string): string {
  let hash = 0;
  for (const ch of seed) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

/** Initials on a color derived from the username, with an optional presence dot. */
export function Avatar({
  name,
  username,
  size = 44,
  online,
}: {
  name: string;
  username: string;
  size?: number;
  online?: boolean;
}) {
  return (
    <span
      className="avatar"
      style={{ width: size, height: size, backgroundColor: avatarColor(username), fontSize: size * 0.38 }}
      aria-hidden="true"
    >
      {initials(name)}
      {online !== undefined && <span className={`avatar-presence${online ? ' online' : ''}`} />}
    </span>
  );
}

/** Status label for a clearing; the creature's current act wins, so a napping PopPop never reads "Awake". */
export function clearingState(c: {
  status: WorldStatus;
  actLabel: string | null;
  inVisit?: boolean;
  paused?: boolean;
}): { label: string; tone: string } {
  if (c.inVisit) return { label: 'Visiting', tone: 'awake' };
  if (c.paused) return { label: 'Paused', tone: 'quiet' };
  if (c.status === 'sleeping' || /\b(sleep|nap|doz|asleep)/i.test(c.actLabel ?? '')) return { label: 'Asleep', tone: 'resting' };
  const labels = { genesis: 'Hatching', awake: 'Awake', resting: 'Resting', quiet: 'Quiet' } as const;
  return { label: labels[c.status], tone: c.status };
}

/** "Mallow is watching the water" from a clearing's act or mood. */
export function creatureActivity(c: {
  creatureName: string | null;
  actLabel: string | null;
  mood: string | null;
  inVisit?: boolean;
  visitPeerName?: string | null;
}): string {
  const name = c.creatureName ?? 'Their PopPop';
  if (c.inVisit) return `${name} is visiting ${c.visitPeerName ?? 'a friend'}`;
  if (c.actLabel) return `${name} is ${c.actLabel.charAt(0).toLowerCase()}${c.actLabel.slice(1)}`;
  if (c.mood) return `${name} is feeling ${c.mood}`;
  return `${name} is wandering quietly`;
}
