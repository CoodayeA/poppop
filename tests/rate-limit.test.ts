import { describe, expect, it } from 'vitest';
import { RateLimiter } from '../src/server/rate-limit';

describe('rate limiter', () => {
  it('allows two quick notes then blocks the third', () => {
    const limiter = new RateLimiter();
    const now = 1_000_000;
    expect(limiter.consume('note', 'ip', now).allowed).toBe(true);
    expect(limiter.consume('note', 'ip', now + 1000).allowed).toBe(true);
    const blocked = limiter.consume('note', 'ip', now + 2000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
  });

  it('enforces both windows and keeps buckets separate', () => {
    const limiter = new RateLimiter();
    const base = 5_000_000;
    for (let i = 0; i < 5; i += 1) {
      expect(limiter.consume('offering', 'ip', base + i * 61_000).allowed).toBe(true);
    }
    expect(limiter.consume('offering', 'ip', base + 5 * 61_000).allowed).toBe(false);
    expect(limiter.consume('offering', 'other-ip', base + 5 * 61_000).allowed).toBe(true);
    expect(limiter.consume('note', 'ip', base + 5 * 61_000).allowed).toBe(true);
  });
});
