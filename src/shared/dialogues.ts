/**
 * Pure generator for grounded, in-character multi-turn clearing dialogues
 * between the resident PopPop and a companion (or Pocket Kite), reacting to
 * the live world's weather, creations, projects, and visitor offerings.
 */
import type { WorldSnapshot } from './types';

export interface DialogueTurn {
  speaker: string;
  isPrimary: boolean;
  line: string;
}

export interface ClearingDialogue {
  title: string;
  place: string;
  turns: DialogueTurn[];
}

export function composeClearingDialogue(snapshot: WorldSnapshot | null): ClearingDialogue | null {
  if (!snapshot?.creature) return null;
  const host = snapshot.creature.name;
  const comp = snapshot.companions?.[0];
  const petName = snapshot.pet?.name ?? null;
  const partner = comp?.name ?? petName;
  if (!partner) return null;

  const latestCreation = snapshot.creations?.[0];
  const latestOffering = snapshot.offerings?.[0];
  const isSleeping = snapshot.status === 'sleeping';

  if (comp && latestCreation) {
    return {
      title: `${host} and ${partner}`,
      place: `Near ${latestCreation.title}`,
      turns: [
        {
          speaker: host,
          isPrimary: true,
          line: `I keep looking at "${latestCreation.title}" — feels like it wants one more small detail before dusk.`,
        },
        {
          speaker: partner,
          isPrimary: false,
          line: `The shape already catches the light nicely. If we nudge it a hair closer to the trail, visitors will spot it right away.`,
        },
        {
          speaker: host,
          isPrimary: true,
          line: `Good eye. Let's keep the lantern warm beside it tonight and see what it becomes tomorrow.`,
        },
      ],
    };
  }

  if (comp && latestOffering) {
    const giver = latestOffering.visitorName || 'A visitor';
    return {
      title: `${host} and ${partner}`,
      place: 'At the offering stone',
      turns: [
        {
          speaker: host,
          isPrimary: true,
          line: `${giver} left "${latestOffering.item}" for us. What do you reckon we do with it?`,
        },
        {
          speaker: partner,
          isPrimary: false,
          line: `Keep it somewhere dry where the wind won't tip it over — it feels like a good-luck piece.`,
        },
        {
          speaker: host,
          isPrimary: true,
          line: `Agreed. I'll find a shelf spot for it inside the Hollow.`,
        },
      ],
    };
  }

  return {
    title: `${host} and ${partner}`,
    place: isSleeping ? 'By the quiet Hollow' : 'At the pond edge',
    turns: [
      {
        speaker: host,
        isPrimary: true,
        line: isSleeping
          ? `Still half-asleep… did the wind chimes ring a minute ago, or was that the dream?`
          : `The light across the pond looks different today — softer around the reeds.`,
      },
      {
        speaker: partner,
        isPrimary: false,
        line: comp
          ? `Just the breeze testing the lantern wire. Everything in the clearing is snug.`
          : `*dips its paper tail twice in agreement and hovers close by*`,
      },
    ],
  };
}
