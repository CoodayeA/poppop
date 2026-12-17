import type { Db } from './db';
import { transactional } from './db';
import * as repo from './repo';
import { awardSkills } from './growth';
import type { ResolvedAct } from '../shared/types';
import { computeSky, hashString, rand01, type WeatherContext } from '../shared/world-clock';
import { activityEventKey, fishingResult } from '../shared/activity-result';
import { discoverLandscapeFind } from './landscape';

function activitySummary(ctx: WeatherContext, act: ResolvedAct, eventKey: string): string {
  if (act.type === 'fish') {
    const { frozen, caught } = fishingResult(ctx, act.endMs, eventKey);
    if (frozen) return 'The pond was iced over. The fishing line stayed dry.';
    return caught ? 'A little fish tugged the float, then slipped back into the pond.'
      : 'The float bobbed quietly. Nothing took the line this time.';
  }
  if (act.type === 'forage') {
    if (computeSky(ctx, act.endMs).snowCover > 0.5) return 'Snow covered the small finds. There were only tracks to notice.';
    return rand01(ctx.seed, hashString(eventKey), 201) < 0.55
      ? 'Among the leaves lay a smooth seed husk, worth a closer look.'
      : 'The search found no loose treasures, only the smell of damp earth.';
  }
  return 'A little dance ended with a contented pause.';
}

export function settleActivity(db: Db, ctx: WeatherContext, act: ResolvedAct, planId: number, index: number): { findChanged: boolean; grew: boolean } {
  const eventKey = activityEventKey(act.type, planId, index);
  if (!eventKey) return { findChanged: false, grew: false };
  const ts = new Date(act.endMs).toISOString();
  const summary = activitySummary(ctx, act, eventKey);
  return transactional(db, () => {
    const result = db.prepare(`INSERT OR IGNORE INTO activity_outcomes
      (event_key, completed_at, kind, summary) VALUES (?, ?, ?, ?)`).run(eventKey, ts, act.type, summary);
    if (!result.changes) return { findChanged: false, grew: false };
    const findChanged = act.type === 'forage' && act.place === 'old_tree' &&
      discoverLandscapeFind(db, act.place, act.endMs) !== null;
    repo.addEvent(db, { ts, kind: 'activity_outcome', summary, data: { eventKey, place: act.place }, source: 'world' });
    const creature = repo.getCreature(db);
    let grew = false;
    if (creature) {
      const events: NonNullable<Parameters<typeof awardSkills>[4]> = [];
      awardSkills(db, creature, act.type === 'dance' ? { expression: 1 } : { nature: 1, noticing: 1 }, ts, events);
      for (const event of events) repo.addEvent(db, { ...event, ts, source: 'system' });
      grew = events.some((event) => event.kind === 'growth');
    }
    return { findChanged, grew };
  });
}
