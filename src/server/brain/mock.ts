import {
  PAINTING_MOTIFS,
  PAINTING_STYLES,
  PROJECT_KIND_IDS,
  PROJECT_KINDS,
  type ProjectKind,
} from '../../shared/catalog';
import type { BrainResult, Brain, BrainPrompts, ReflectionInput, WakeInput } from './types';
import type { Identity, RawAct, WakeResponse } from '../../shared/types';
import { FALLBACK_IDENTITY } from './fallback';

const MOODS = ['content', 'restless', 'warm', 'sleepy', 'bright', 'tender'];
const THOUGHTS = [
  'The morning has that new-wood smell to it.',
  'I keep thinking about the shape of the pond.',
  'Somebody has been walking near the notice post.',
  'I do not need to be anywhere just yet.',
  'There is a small warm feeling under my ribs today.',
];

const PROJECT_STARTS: Record<ProjectKind, { title: string; intention: string; stages: string[] }> = {
  garden_bed: {
    title: 'A smaller garden',
    intention: 'I want to see what the soil does if I ask it nicely.',
    stages: ['turn the soil', 'plant the first seeds', 'water and wait', 'sit with the flowers'],
  },
  cairn: {
    title: 'A place to sit',
    intention: 'I want to leave one small steady thing under the tree.',
    stages: ['gather stones', 'balance the first three', 'add the crowning stone'],
  },
  bridge: {
    title: 'Across the pond',
    intention: 'The far side looks different at dusk. I want to know why.',
    stages: ['gather planks', 'set the first stone', 'lay the middle planks', 'test the far end'],
  },
  lantern_post: {
    title: 'A light for the letters',
    intention: 'The notice post gets lonely after dark.',
    stages: ['set the post', 'hang the lantern', 'fill it with light'],
  },
  signpost: {
    title: 'A sign with my name on it',
    intention: 'If I get lost, I want a small honest thing to find.',
    stages: ['find a good board', 'carve the letters', 'set it by the shed'],
  },
  wind_chime: {
    title: 'A song for the branches',
    intention: 'The old tree should have a voice when the wind comes through.',
    stages: ['collect shells and sticks', 'tie the strings', 'hang it in the branches'],
  },
  mural: {
    title: 'What the workshop remembers',
    intention: 'I want to paint the wall with the colours of this place.',
    stages: ['sketch a plan', 'mix the first colours', 'paint the center', 'finish the edges'],
  },
};

export class MockBrain implements Brain {
  readonly mode = 'mock' as const;
  readonly model = 'mock';
  private wakeCount = 0;

  async genesis(): Promise<BrainResult<Identity>> {
    return { data: { ...FALLBACK_IDENTITY }, usage: { inputTokens: 0, outputTokens: 0 } };
  }

  async wake(_input: WakeInput, _prompts: BrainPrompts): Promise<BrainResult<WakeResponse>> {
    this.wakeCount += 1;
    const n = this.wakeCount;
    const input = _input;
    const active = input.activeProjects;
    const note = input.unseenNotes[0];
    const offering = input.unseenOfferings[0];
    const mood = MOODS[n % MOODS.length];
    const thought = THOUGHTS[n % THOUGHTS.length];

    const plan: RawAct[] = [];
    const destination = n % 2 === 0 ? 'pond' : input.creature.favoritePlace;
    plan.push({ type: 'go_to', place: destination });
    plan.push({
      type: 'idle',
      at: destination,
      duration: 45,
      thought: note ? 'Somebody left something for me to read.' : 'Small things are happening in the grass.',
    });

    let projectDraft: WakeResponse['project'];
    if (active.length > 0 && n % 2 === 0) {
      const p = active[0];
      plan.push({ type: 'build', project_id: p.id, duration: 45, stage_note: 'a small piece at a time' });
    } else if (active.length === 0 && n % 2 === 1) {
      const kind = PROJECT_KIND_IDS[n % PROJECT_KIND_IDS.length];
      const draft = PROJECT_STARTS[kind];
      projectDraft = {
        action: 'start',
        kind,
        title: draft.title,
        intention: draft.intention,
        stages: draft.stages.slice(0, PROJECT_KINDS[kind].maxStages),
      };
    }

    if (n % 3 === 0) {
      const style = PAINTING_STYLES[n % PAINTING_STYLES.length];
      const motif = PAINTING_MOTIFS[n % PAINTING_MOTIFS.length];
      plan.push({
        type: 'paint',
        title: `${style} study`,
        caption: 'Something I saw and did not want to lose.',
        palette: input.creature.palette,
        style,
        motif,
        seed: n * 17 + 3,
        duration: 45,
      });
    }

    if (n % 5 === 0) {
      plan.push({
        type: 'write',
        title: 'A page from the afternoon',
        body: 'I went to the pond and the light was doing something difficult to describe. I tried anyway. The water held still, then it did not.',
        duration: 45,
      });
    }

    if (n % 2 === 1) plan.push({ type: 'play', at: destination, duration: 30 });

    if (input.phase === 'night' && n % 2 === 0) {
      plan.push({ type: 'sleep', duration: 900 });
    }

    const replies: NonNullable<WakeResponse['replies']> = [];
    if (note) {
      replies.push({
        to: `note:${note.id}`,
        text: 'Thank you for leaving this where I could find it. I have read it more than once.',
      });
    }
    if (offering) {
      replies.push({
        to: `offering:${offering.id}`,
        text: 'Oh — a gift. I will keep an eye on it and think about you.',
      });
    }

    const journal = n % 4 === 0
      ? {
          title: 'Small weather',
          body: 'Today the clearing felt like a room with the windows open. I do not know what I am doing, but I am doing it carefully.',
        }
      : null;

    const memories: NonNullable<WakeResponse['memories']> = [];
    if (note) memories.push({ text: `A visitor named ${note.visitorName ?? 'someone'} left a note: ${note.body.slice(0, 120)}`, importance: 0.7 });
    if (offering) memories.push({ text: `Someone left me ${offering.item}.`, importance: 0.6 });
    if (memories.length === 0) memories.push({ text: `Spent a little time at the ${destination}.`, importance: 0.3 });

    return {
      data: {
        mood,
        thought,
        plan: plan.slice(0, 8),
        memories: memories.slice(0, 3),
        project: projectDraft ?? null,
        replies: replies.slice(0, 3),
        journal,
      },
      usage: { inputTokens: 0, outputTokens: 0 },
    };
  }

  async reflect(input: ReflectionInput, _prompts: BrainPrompts): Promise<BrainResult<import('../../shared/types').ReflectionResponse>> {
    const beliefs = input.beliefs.slice(0, 12).map((b) => ({ text: b.text, confidence: b.confidence }));
    beliefs.push({ text: 'Visitors leave small kindnesses, and I notice them.', confidence: 0.8 });
    beliefs.push({ text: 'The pond is the best place to think.', confidence: 0.75 });
    const unique = Array.from(new Map(beliefs.map((b) => [b.text, b])).values()).slice(0, 16);
    return {
      data: {
        beliefs: unique,
        self_story:
          input.selfStory ??
          'I am small and curious and I live in a clearing with a pond. I am learning that a day can be worth having even if nothing large happens in it.',
      },
      usage: { inputTokens: 0, outputTokens: 0 },
    };
  }
}

export function createMockBrain(): MockBrain {
  return new MockBrain();
}
