export type DayPhase = 'night' | 'dawn' | 'morning' | 'afternoon' | 'dusk';

export function getLocalHour(date: Date, timeZone: string): number {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour: 'numeric',
      hourCycle: 'h23',
    }).formatToParts(date);
    const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
    return Number.isFinite(hour) ? hour % 24 : 12;
  } catch {
    return date.getHours();
  }
}

export function localHourFloat(date: Date, timeZone: string): number {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour: 'numeric',
      minute: 'numeric',
      hourCycle: 'h23',
    }).formatToParts(date);
    const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
    const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
    return ((hour % 24) + minute / 60) % 24;
  } catch {
    return date.getHours() + date.getMinutes() / 60;
  }
}

export function phaseOfHour(hour: number): DayPhase {
  if (hour < 5) return 'night';
  if (hour < 8) return 'dawn';
  if (hour < 12) return 'morning';
  if (hour < 17) return 'afternoon';
  if (hour < 20) return 'dusk';
  return 'night';
}

export function phaseLabel(phase: DayPhase): string {
  switch (phase) {
    case 'night':
      return 'night';
    case 'dawn':
      return 'dawn';
    case 'morning':
      return 'morning';
    case 'afternoon':
      return 'afternoon';
    case 'dusk':
      return 'dusk';
  }
}

export function formatClock(date: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour: 'numeric',
      minute: '2-digit',
    }).format(date);
  } catch {
    return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
}

export function formatRelative(iso: string, now = new Date()): string {
  const then = new Date(iso);
  const diff = now.getTime() - then.getTime();
  if (!Number.isFinite(diff)) return '';
  const abs = Math.abs(diff);
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (abs < minute) return 'just now';
  const ago = (n: number, unit: string) => (diff < 0 ? `in ${n}${unit}` : `${n}${unit} ago`);
  if (abs < hour) return ago(Math.floor(abs / minute), 'm');
  if (abs < day) return ago(Math.floor(abs / hour), 'h');
  if (abs < 7 * day) return ago(Math.floor(abs / day), 'd');
  return then.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return '';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function capitalize(text: string): string {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

export function formatAge(createdAt: string, now = new Date()): string {
  const created = Date.parse(createdAt);
  if (!Number.isFinite(created)) return '';
  const minutes = Math.max(0, Math.floor((now.getTime() - created) / 60_000));
  if (minutes < 60) return `${Math.max(1, minutes)}m old`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h old`;
  return `${Math.floor(hours / 24)}d old`;
}
