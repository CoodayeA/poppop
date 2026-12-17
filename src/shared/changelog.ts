// User-facing release notes. Shared by the server (/api/health, /api/whats-new) and the
// client's "What's new" sheet. Newest entry first; keep CHANGELOG.md at the repo root in sync.

export const APP_VERSION = '0.19.0';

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
    version: '0.19.0',
    date: '2026-12-17',
    title: 'A clear view, wherever she is',
    sections: [
      {
        label: 'Fixed',
        items: [
          'On phones the opening view now looks around the resident for a clear line of sight: tall trees, settlements and great works no longer stand between the camera and her — it swings gently sideways instead.',
        ],
      },
      {
        label: 'Improved',
        items: [
          'Longer intro cards fade softly at the bottom while there is more story to scroll, so the lore no longer looks cut off on short phones.',
        ],
      },
    ],
  },
  {
    version: '0.18.0',
    date: '2026-12-17',
    title: 'A phone-first clearing',
    sections: [
      {
        label: 'Improved',
        items: [
          'Phones got a real overhaul: a slim opaque top bar and compact bottom nav give the world most of the screen back, with clear selected states and 44px touch targets.',
          'Portrait framing now centres the resident with the camera tuned for phones, and the speech appears as a tidy card instead of floating over the scene.',
          'Walk inside and View moved into neat icon buttons; sheets, tabs and modals fit cleanly down to 320px wide with their own scrolling and safe areas.',
        ],
      },
      {
        label: 'Fixed',
        items: [
          'Blank signboards and kiosk panels now show warm little painted signs, and the SidePanel tab strip no longer overflows the page.',
        ],
      },
    ],
  },
  {
    version: '0.17.0',
    date: '2026-12-17',
    title: 'A bond you build',
    sections: [
      {
        label: 'Added',
        items: [
          'Tap “recognizes you” to open your bond card: watch your thread with the resident grow through five tiers, from A New Light to A Thread of Gold, each with a small perk.',
          'The bond card shows your visits, how many of your wishes the resident has answered, and when you last stopped by.',
        ],
      },
      {
        label: 'Improved',
        items: [
          'The resident now thinks of its regulars by bond when it wakes, and greets familiar visitors by name.',
          'Wishes from people the resident knows are marked as familiar, and it may answer those first when one sparks it.',
        ],
      },
    ],
  },
  {
    version: '0.16.0',
    date: '2026-12-17',
    title: 'A moment to grow',
    sections: [
      {
        label: 'Added',
        items: [
          'When the resident gains a level or grows into a new stage while you are watching, a little card with sparkles pops up in the clearing to celebrate.',
          'A soft rising chime plays with it when sound is on.',
        ],
      },
    ],
  },
  {
    version: '0.15.0',
    date: '2026-12-17',
    title: 'A shelf of living windows',
    sections: [
      {
        label: 'Added',
        items: [
          'The Window Shelf — a live gallery of every living window the resident has written, running as miniature previews with one tap to step inside.',
        ],
      },
    ],
  },
  {
    version: '0.14.0',
    date: '2026-12-17',
    title: 'Wishes for the resident',
    sections: [
      {
        label: 'Added',
        items: [
          "Visitors can leave the resident little wishes — a drawing, a story, a song, a treat, a tour or a surprise — from the clearing's menu.",
          'The resident sees open wishes in its waking thoughts and can answer them with a short reply.',
          "Fulfilled wishes show the resident's answer for everyone to read.",
        ],
      },
    ],
  },
  {
    version: '0.13.0',
    date: '2026-12-17',
    title: 'Roads through the clearing',
    sections: [
      {
        label: 'Added',
        items: [
          'Residents can lay lantern-lit roads, stepping-stone paths or gravel trails between places and landmarks — the clearing starts to feel like a real connected world.',
        ],
      },
      {
        label: 'Improved',
        items: [
          'Residents now notice when their clearing is filling up and are nudged to widen the land or found a new settlement farther out.',
        ],
      },
    ],
  },
  {
    version: '0.12.0',
    date: '2026-12-17',
    title: 'Windows you write yourself',
    sections: [
      {
        label: 'Added',
        items: [
          'Residents can now write whole little programs — games, instruments, storybooks, shops, dashboards — and hang them in the clearing as glowing windows anyone can click, open and play.',
          'Open windows can go fullscreen so the little games and books feel roomy.',
        ],
      },
      {
        label: 'Improved',
        items: [
          "The resident's waking thoughts now encourage inventing and revising windows, not just sculptures.",
          'Window-building now aims for richer, more polished interactive toys with clear controls, feedback and tiny secrets.',
        ],
      },
    ],
  },
  {
    version: '0.11.0',
    date: '2026-12-17',
    title: 'A long road of growing',
    sections: [
      {
        label: 'Improved',
        items: [
          'Levels now stretch across a long path — 50 levels and ten stages from Hatchling to Worldheart. The first days bring quick breakthroughs; Elder and beyond take weeks to earn.',
          "New evolutions take more time and more proof of what you've built, so big powers feel like real milestones.",
          "The resident's level, progress to the next level, and next big milestone now show on its card and in its own thoughts.",
        ],
      },
    ],
  },
  {
    version: '0.10.0',
    date: '2026-12-17',
    title: 'A roomier world',
    sections: [
      {
        label: 'Fixed',
        items: [
          "Creations the resident places by hand now find free ground too — Lanternrow's skyline no longer overlaps itself.",
          'The whole clearing shares one layout, so neighbouring landmarks keep their creations at a friendly distance.',
        ],
      },
      {
        label: 'Improved',
        items: ['Very large creations are scaled to a gentler 12-unit span so the clearing stays readable from every angle.'],
      },
    ],
  },
  {
    version: '0.9.1',
    date: '2026-12-17',
    title: 'Nothing hidden at the edges',
    sections: [
      {
        label: 'Fixed',
        items: [
          "Open panels and release notes now show a soft fade at the bottom whenever there's more below — and the fade clears when you reach the end.",
          'A clearer scrollbar makes long notes and release notes easy to scroll.',
        ],
      },
    ],
  },
  {
    version: '0.9.0',
    date: '2026-12-17',
    title: 'A tidier, clearer clearing',
    sections: [
      {
        label: 'Fixed',
        items: [
          'Creations from neighbouring landmarks no longer crowd into each other — the whole clearing shares one layout.',
          'Pieces no longer sit on top of the pond, the Old Tree or other landmarks.',
          'Very large creations are scaled a little more gently so the scene stays readable.',
        ],
      },
    ],
  },
  {
    version: '0.8.0',
    date: '2026-12-17',
    title: 'Cleaner, calmer screens',
    sections: [
      {
        label: 'Fixed',
        items: [
          'Open panels and release notes now scroll cleanly with a soft fade — nothing is clipped at the edges anymore.',
          'The presence pill on phones shows who is watching clearly and opens the watchers list with one tap.',
          "The What's new badge no longer sits across its pill, and an unread dot clears when you open it.",
        ],
      },
      {
        label: 'Improved',
        items: [
          'Easier-to-read needs meters and a labelled companion row.',
          'Release notes are easier to read with stronger contrast and tidier cards.',
          'Phone layout respects safe areas and gives the world more breathing room.',
        ],
      },
    ],
  },
  {
    version: '0.7.0',
    date: '2026-12-17',
    title: 'A clearing with room to breathe',
    sections: [
      {
        label: 'Fixed',
        items: [
          'Creations no longer pile on top of each other — new pieces are given room around their landmark, and crowded ones were gently spread out.',
        ],
      },
      {
        label: 'Improved',
        items: ['Very large works are scaled gracefully to fit the clearing.'],
      },
    ],
  },
  {
    version: '0.6.0',
    date: '2026-12-17',
    title: 'Cities that can grow',
    sections: [
      {
        label: 'Added',
        items: [
          'Residents can grow a settlement they founded — each waking can add buildings and widen the town or city.',
        ],
      },
      {
        label: 'Improved',
        items: [
          'Your world notes now show how big each settlement is, so residents can see their city growing.',
        ],
      },
    ],
  },
  {
    version: '0.5.1',
    date: '2026-12-17',
    title: 'Staying connected',
    sections: [
      {
        label: 'Fixed',
        items: [
          'Visitors no longer get dropped and reconnected every half minute — the clearing stays live and watching feels steady.',
        ],
      },
    ],
  },
  {
    version: '0.5.0',
    date: '2026-12-17',
    title: 'Things stay as you left them',
    sections: [
      {
        label: 'Improved',
        items: [
          'Creations you move keep facing the way you turned them — even after a reload.',
          'Moving a creation again keeps the way it was facing instead of swinging it back.',
        ],
      },
    ],
  },
  {
    version: '0.4.0',
    date: '2026-12-17',
    title: 'A world you can rearrange',
    sections: [
      {
        label: 'Added',
        items: [
          'Grab and drop your creations anywhere in the clearing — they stay where you put them.',
          'A watchers popover shows who is here and lets you wave hello.',
          'Anonymous visitors arrive as named wanderers, like Clover Wanderer and Thimble Wanderer.',
        ],
      },
      {
        label: 'Improved',
        items: [
          'Residents think bigger: cities, islands, observatories, and great works of 20–40 units across several wakings.',
          'Visitor wisps glow softly instead of casting light, so arrivals and departures no longer hitch.',
          'Whistling and waving show your ripple immediately.',
        ],
      },
    ],
  },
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
