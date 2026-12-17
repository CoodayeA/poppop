// User-facing release notes. Shared by the server (/api/health, /api/whats-new) and the
// client's "What's new" sheet. Newest entry first; keep CHANGELOG.md at the repo root in sync.

export const APP_VERSION = '0.3.0';

export interface ChangelogSection {
  label: 'Added' | 'Improved' | 'Fixed';
  items: string[];
}

export interface ChangelogEntry {
  version: string;
  /** ISO calendar date (YYYY-MM-DD). */
  date: string;
  title: string;
  sections: ChangelogSection[];
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    version: '0.3.0',
    date: '2026-12-17',
    title: 'A calmer, brighter clearing',
    sections: [
      {
        label: 'Improved',
        items: [
          'Residents now know when their Wonder Book or a home spot is full.',
          'Pages load faster on phones, with lighter 3D on low-power devices.',
          'The intro card describes residents honestly by age, like “Elder of the clearing”.',
          'The intro’s tea-bench icon now matches the dock’s Bench button.',
          'The visitor dock now reads “Field notes” and “Leave a note” clearly.',
        ],
      },
      {
        label: 'Fixed',
        items: [
          'Ringing the chime no longer causes big lag spikes.',
          'Creations with small formatting slips are repaired instead of thrown away.',
          'Atelier builds wait for the next budget window instead of being dropped.',
        ],
      },
    ],
  },
  {
    version: '0.2.0',
    date: '2026-12-16',
    title: 'Smoother on phones',
    sections: [
      {
        label: 'Improved',
        items: [
          'Faster first load on phones.',
          'A more readable mobile intro, now with a close button.',
          'A balanced top nav and a crisper bottom dock.',
        ],
      },
      {
        label: 'Fixed',
        items: [
          'A partly garbled waking plan no longer loses the whole waking.',
        ],
      },
    ],
  },
];
