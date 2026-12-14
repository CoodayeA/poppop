import {
  PAINTING_MOTIFS,
  PAINTING_STYLES,
  PROJECT_KIND_IDS,
  PROJECT_KINDS,
  type ProjectKind,
} from '../../shared/catalog';
import type { AtelierBuildInput, BrainResult, Brain, BrainPrompts, CoreProposalBuildInput, ReflectionInput, WakeInput } from './types';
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

    let atelier: WakeResponse['atelier'] = null;
    if (
      n % 6 === 4 &&
      !input.creations.some((creation) => creation.title === 'A little observatory') &&
      input.creations.length < 3
    ) {
      atelier = {
        action: 'create',
        kind: 'object',
        title: 'A little observatory',
        idea: 'A small brass dome on a crooked stand, with a warm eye that looks at the stars.',
        place: 'garden',
        offset_x: 2.5,
        offset_z: 0.8,
        accent: '#e7b85c',
      };
    }
    const research: WakeResponse['research'] = input.library.length === 0 && n % 5 === 3
      ? { question: 'Why do fireflies glow?', query: 'why do fireflies glow bioluminescence' }
      : null;

    return {
      data: {
        mood,
        thought,
        plan: plan.slice(0, 8),
        memories: memories.slice(0, 3),
        project: projectDraft ?? null,
        replies: replies.slice(0, 3),
        journal,
        atelier,
        research,
      },
      usage: { inputTokens: 0, outputTokens: 0 },
    };
  }

  async streamBuild(input: AtelierBuildInput, onDelta: (delta: string) => void): Promise<BrainResult<string>> {
    let content: string;
    if (input.kind === 'object') {
      if (input.existing) {
        content = input.existing.data;
      } else {
        const spec = {
          shapes: [
            { type: 'cylinder', position: [0, 0.7, 0], scale: [0.8, 1.4, 0.8], color: '#6d6f68' },
            { type: 'sphere', position: [0, 1.7, 0], scale: [2.2, 1.5, 2.2], color: input.accent, emissive: input.accent, emissiveIntensity: 0.35 },
            { type: 'torus', position: [0, 2.3, 0], scale: [1.0, 0.3, 1.0], color: '#e7d6b1', animation: 'spin', speed: 0.5 },
            { type: 'sphere', position: [0, 1.55, 0.8], scale: [0.5, 0.5, 0.5], color: '#2b2a26' },
          ],
        };
        content = JSON.stringify(spec);
      }
    } else {
      const safeTitle = input.title.replace(/[<>&"]/g, '');
      content =
        '<!doctype html>\n' +
        '<html lang="en">\n' +
        '<head>\n' +
        '<meta charset="utf-8">\n' +
        `<title>${safeTitle}</title>\n` +
        '<style>\n' +
        'html,body{margin:0;height:100%;background:#f8f2e6;color:#26231c;font-family:Georgia,\"Times New Roman\",serif;overflow:hidden;touch-action:none}\n' +
        '#wrap{position:relative;width:100%;height:100%;display:grid;place-items:center;background:radial-gradient(circle at 50% 25%,#fdf7ea 0%,#efe2c8 65%,#d8c39d 100%)}\n' +
        'canvas{position:absolute;inset:0;width:100%;height:100%;display:block;cursor:pointer}\n' +
        '.label{position:absolute;left:50%;bottom:20px;transform:translateX(-50%);font-style:italic;font-size:14px;color:#6d5f4b;pointer-events:none;text-align:center;max-width:80%}\n' +
        '</style>\n' +
        '</head>\n' +
        '<body>\n' +
        `<div id="wrap"><canvas id="scene" aria-label="${safeTitle}"></canvas><div class="label">click the clearing to wake the fireflies</div></div>\n` +
        '<script>\n' +
        'const c=document.getElementById("scene");const x=c.getContext("2d");let w,h,flies=[],t=0,wake=0.4;\n' +
        'function size(){w=c.width=innerWidth*2;h=c.height=innerHeight*2;c.style.width=innerWidth+"px";c.style.height=innerHeight+"px";}\n' +
        'addEventListener("resize",size);size();\n' +
        'for(let i=0;i<28;i++)flies.push({x:Math.random(),y:Math.random(),p:Math.random()*6.28,s:.2+Math.random()*.6});\n' +
        'addEventListener("pointerdown",()=>{wake=1;setTimeout(()=>wake=.4,1200)});\n' +
        'function draw(){t+=.016;x.fillStyle="#f8f2e6";x.fillRect(0,0,w,h);\n' +
        ' const g=x.createRadialGradient(w*.5,h*.32,10,w*.5,h*.32,h*.7);g.addColorStop(0,"rgba(255,226,158,.5)");g.addColorStop(1,"rgba(255,226,158,0)");x.fillStyle=g;x.fillRect(0,0,w,h);\n' +
        ' x.fillStyle="#273a2c";x.beginPath();x.ellipse(w*.5,h*.78,w*.32,h*.09,0,0,6.3);x.fill();\n' +
        ' for(const f of flies){const px=(f.x+Math.sin(t*f.s+f.p)*.04)*w;const py=(f.y+Math.cos(t*f.s*.8+f.p)*.05)*h;const r=(3+Math.sin(t*3+f.p)*2)*wake;const gg=x.createRadialGradient(px,py,0,px,py,r*5);gg.addColorStop(0,"rgba(255,222,128,.95)");gg.addColorStop(.3,"rgba(255,209,105,.55)");gg.addColorStop(1,"rgba(255,209,105,0)");x.fillStyle=gg;x.beginPath();x.arc(px,py,r*5,0,6.3);x.fill();}\n' +
        ' x.font=Math.min(w,h)*0.05+"px Georgia";x.fillStyle="rgba(38,35,28,.75)";x.textAlign="center";x.fillText("' + (safeTitle || 'a small window') + '",w*.5,h*.5);\n' +
        ' requestAnimationFrame(draw);}draw();\n' +
        '</script>\n' +
        '</body>\n' +
        '</html>';
    }
    for (let i = 0; i < content.length; i += 400) {
      onDelta(content.slice(i, i + 400));
      await Promise.resolve();
    }
    return { data: content, usage: { inputTokens: 0, outputTokens: 0 } };
  }

  async proposeCore(input: CoreProposalBuildInput): Promise<BrainResult<import('./types').CoreProposalDraft>> {
    const target =
      input.source.find((file) => file.path === input.request.file) ??
      input.source.find((file) => file.path === 'src/shared/catalog.ts') ??
      input.source.find((file) => file.path.endsWith('.ts'));
    if (!target) throw new Error('mock proposal builder found no source file');
    const content = `${target.content}\n// mock core proposal: ${input.request.title}\n`;
    return {
      data: {
        title: `Mock: ${input.request.title}`.slice(0, 100),
        summary: `A mock proposal for "${input.request.title}". No real change is made in mock mode.`,
        file: target.path,
        content,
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
