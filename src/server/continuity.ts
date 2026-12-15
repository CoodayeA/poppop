import type { Db } from './db';
import { transactional } from './db';
import * as repo from './repo';

export function resumePausedPlan(db: Db, nowMs: number) {
  return transactional(db, () => {
    const pausedAt = repo.getMeta(db, 'administrative_paused_at');
    if (pausedAt === null) return null;
    const pauseMs = Number(pausedAt);
    const delta = Math.max(0, nowMs - pauseMs);
    const plan = repo.getLatestPlan(db);
    if (plan?.resolved?.length && Date.parse(plan.endsAt ?? '') > pauseMs) {
      const resolved = plan.resolved.map(act => act.endMs <= pauseMs ? act : {
        ...act, startMs: act.startMs + delta, endMs: act.endMs + delta,
      });
      db.prepare('UPDATE plans SET resolved_json = ?, ends_at = ? WHERE id = ?')
        .run(JSON.stringify(resolved), new Date(resolved[resolved.length - 1].endMs).toISOString(), plan.id);
    }
    if (delta > 0) {
      db.prepare(`INSERT INTO landscape_pause_intervals (paused_at_ms, resumed_at_ms) VALUES (?, ?)
        ON CONFLICT(paused_at_ms) DO UPDATE SET resumed_at_ms = MAX(resumed_at_ms, excluded.resumed_at_ms)`).run(pauseMs, nowMs);
    }
    db.prepare("DELETE FROM meta WHERE key = 'administrative_paused_at'").run();
    return repo.getActivePlan(db, new Date(nowMs).toISOString());
  });
}
