export interface Sighting { key: string; ts: string; description: string }
const storageKey = (slug: string) => `poppop:sightings:v1:${slug}`;

export function readSightings(slug: string): Sighting[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(storageKey(slug)) ?? '[]');
    return Array.isArray(value) ? value.filter((v): v is Sighting =>
      v && typeof v.key === 'string' && typeof v.ts === 'string' && typeof v.description === 'string').slice(0, 32) : [];
  } catch { return []; }
}

export function recordSighting(slug: string, key: string, description: string): void {
  const previous = readSightings(slug);
  if (previous.some(s => s.key === key)) return;
  try {
    localStorage.setItem(storageKey(slug), JSON.stringify([{ key, ts: new Date().toISOString(), description }, ...previous].slice(0, 32)));
    window.dispatchEvent(new Event('poppop:sightings'));
  } catch { /* Private browsing can make the local notebook read-only. */ }
}
