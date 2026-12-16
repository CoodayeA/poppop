import { DateTime } from 'luxon';
import type { Db } from './db';
import type { Config } from './config';
import * as repo from './repo';

export type BudgetReason = 'hourly' | 'daily-calls' | 'daily-tokens';
export type BudgetCheck = { allowed: true } | { allowed: false; reason: BudgetReason; resumeAt: Date };

export class BudgetGuard {
  /** Calls currently in flight (allowed by check(), not yet recorded). */
  private pending = 0;

  constructor(
    private readonly db: Db,
    private readonly config: Config,
  ) {}

  /** Reserve a slot for a call that is about to be made; pair with endCall() in a finally. */
  beginCall(now: Date = new Date()): boolean {
    if (!this.check(now).allowed) return false;
    this.pending += 1;
    return true;
  }

  endCall(): void {
    this.pending = Math.max(0, this.pending - 1);
  }

  check(now: Date = new Date()): BudgetCheck {
    const sinceHourIso = new Date(now.getTime() - 3_600_000).toISOString();
    const hourly = repo.usageSince(this.db, sinceHourIso);
    const zone = this.config.worldTz;
    const dayStart = DateTime.fromJSDate(now, { zone }).startOf('day');
    const dayStartIso = dayStart.toUTC().toISO() ?? dayStart.toISO() ?? now.toISOString();
    const nextDay = dayStart.plus({ days: 1 }).toJSDate();
    const daily = repo.usageSince(this.db, dayStartIso);

    const hourlyLimit = this.config.maxCallsPerHour;
    const dailyCallLimit = this.config.maxCallsPerDay;
    const dailyTokenLimit = this.config.maxTokensPerDay;

    const dailyTokens = daily.reduce((sum, row) => sum + row.inputTokens + row.outputTokens, 0);

    if (dailyTokenLimit > 0 && dailyTokens >= dailyTokenLimit) {
      return { allowed: false, reason: 'daily-tokens', resumeAt: nextDay };
    }
    if (dailyCallLimit > 0 && daily.length + this.pending >= dailyCallLimit) {
      return { allowed: false, reason: 'daily-calls', resumeAt: nextDay };
    }
    if (hourlyLimit > 0 && hourly.length + this.pending >= hourlyLimit) {
      const oldest = hourly[0];
      const resumeAt = oldest
        ? new Date(Date.parse(oldest.ts) + 3_600_000)
        : new Date(now.getTime() + 3_600_000);
      return { allowed: false, reason: 'hourly', resumeAt: resumeAt > now ? resumeAt : new Date(now.getTime() + 60_000) };
    }
    return { allowed: true };
  }

  summary(now: Date = new Date()): { callsToday: number; tokensToday: number; callsLastHour: number } {
    const sinceHourIso = new Date(now.getTime() - 3_600_000).toISOString();
    const hourly = repo.usageSince(this.db, sinceHourIso);
    const dayStartIso = DateTime.fromJSDate(now, { zone: this.config.worldTz }).startOf('day').toUTC().toISO() ?? now.toISOString();
    const daily = repo.usageSince(this.db, dayStartIso);
    return {
      callsLastHour: hourly.length,
      callsToday: daily.length,
      tokensToday: daily.reduce((sum, row) => sum + row.inputTokens + row.outputTokens, 0),
    };
  }
}
