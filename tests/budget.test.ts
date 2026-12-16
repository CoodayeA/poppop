import { describe, expect, it } from 'vitest';
import { openMemoryDb } from '../src/server/db';
import { addUsage } from '../src/server/repo';
import { BudgetGuard } from '../src/server/budget';
import { testConfig } from './helpers';

describe('budget guard', () => {
  it('allows calls under the limits', () => {
    const db = openMemoryDb();
    const budget = new BudgetGuard(db, testConfig({ maxCallsPerHour: 3, maxCallsPerDay: 10, worldTz: 'UTC' }));
    expect(budget.check(new Date('2026-01-01T12:00:00Z'))).toEqual({ allowed: true });
  });

  it('blocks when the hourly call limit is reached and reports when to resume', () => {
    const db = openMemoryDb();
    const budget = new BudgetGuard(db, testConfig({ maxCallsPerHour: 2, maxCallsPerDay: 10, worldTz: 'UTC' }));
    addUsage(db, { kind: 'wake', model: 'deepseek-flash', inputTokens: 10, outputTokens: 10, ts: '2026-01-01T11:20:00.000Z' });
    addUsage(db, { kind: 'wake', model: 'deepseek-flash', inputTokens: 10, outputTokens: 10, ts: '2026-01-01T11:40:00.000Z' });
    const result = budget.check(new Date('2026-01-01T12:00:00Z'));
    expect(result.allowed).toBe(false);
    if (result.allowed) throw new Error('expected blocked');
    expect(result.reason).toBe('hourly');
    expect(result.resumeAt.toISOString()).toBe('2026-01-01T12:20:00.000Z');
  });

  it('blocks on daily tokens and resumes at local midnight', () => {
    const db = openMemoryDb();
    const budget = new BudgetGuard(
      db,
      testConfig({ maxCallsPerHour: 100, maxCallsPerDay: 100, maxTokensPerDay: 1000, worldTz: 'UTC' }),
    );
    addUsage(db, { kind: 'wake', model: 'deepseek-flash', inputTokens: 900, outputTokens: 200, ts: '2026-01-01T10:00:00.000Z' });
    const result = budget.check(new Date('2026-01-01T12:00:00Z'));
    expect(result.allowed).toBe(false);
    if (result.allowed) throw new Error('expected blocked');
    expect(result.reason).toBe('daily-tokens');
    expect(result.resumeAt.toISOString()).toBe('2026-01-02T00:00:00.000Z');
    expect(budget.check(new Date('2026-01-02T00:00:00Z')).allowed).toBe(true);
  });

  it('blocks on the daily call limit', () => {
    const db = openMemoryDb();
    const budget = new BudgetGuard(db, testConfig({ maxCallsPerHour: 100, maxCallsPerDay: 2, worldTz: 'UTC' }));
    addUsage(db, { kind: 'wake', model: 'deepseek-flash', inputTokens: 1, outputTokens: 1, ts: '2026-01-01T08:00:00.000Z' });
    addUsage(db, { kind: 'wake', model: 'deepseek-flash', inputTokens: 1, outputTokens: 1, ts: '2026-01-01T09:00:00.000Z' });
    const result = budget.check(new Date('2026-01-01T12:00:00Z'));
    expect(result.allowed).toBe(false);
    if (result.allowed) throw new Error('expected blocked');
    expect(result.reason).toBe('daily-calls');
  });

  it('counts in-flight reservations against the hourly cap', () => {
    const db = openMemoryDb();
    const budget = new BudgetGuard(db, testConfig({ maxCallsPerHour: 2, maxCallsPerDay: 10, worldTz: 'UTC' }));
    const now = new Date('2026-01-01T12:00:00Z');
    expect(budget.beginCall(now)).toBe(true);
    expect(budget.beginCall(now)).toBe(true);
    expect(budget.beginCall(now)).toBe(false);
    expect(budget.check(now).allowed).toBe(false);
    budget.endCall();
    expect(budget.check(now).allowed).toBe(true);
    budget.endCall();
    expect(budget.beginCall(now)).toBe(true);
    budget.endCall();
    db.close();
  });
});
