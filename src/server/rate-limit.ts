interface Window {
  windowMs: number;
  max: number;
}

const LIMITS: Record<string, Window[]> = {
  note: [
    { windowMs: 60_000, max: 2 },
    { windowMs: 600_000, max: 5 },
  ],
  offering: [
    { windowMs: 60_000, max: 2 },
    { windowMs: 600_000, max: 5 },
  ],
  conjure: [
    { windowMs: 60_000, max: 4 },
    { windowMs: 600_000, max: 12 },
  ],
  interact: [
    { windowMs: 10_000, max: 20 },
  ],
};

export interface RateResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

/** In-memory sliding-window limiter keyed by bucket + hashed IP. */
export class RateLimiter {
  private hits = new Map<string, number[]>();

  consume(bucket: 'note' | 'offering' | 'conjure' | 'interact', key: string, now = Date.now()): RateResult {
    const windows = LIMITS[bucket] ?? [];
    const maxWindow = Math.max(...windows.map((w) => w.windowMs), 0);
    const mapKey = `${bucket}:${key}`;
    const existing = (this.hits.get(mapKey) ?? []).filter((t) => now - t < maxWindow);
    const result: RateResult = { allowed: true, retryAfterSeconds: 0 };
    let mustWaitMs = 0;
    for (const window of windows) {
      const recent = existing.filter((t) => now - t < window.windowMs);
      if (recent.length >= window.max) {
        const oldest = recent[0];
        mustWaitMs = Math.max(mustWaitMs, oldest + window.windowMs - now);
      }
    }
    if (mustWaitMs > 0) {
      result.allowed = false;
      result.retryAfterSeconds = Math.ceil(mustWaitMs / 1000);
      this.hits.set(mapKey, existing);
      return result;
    }
    existing.push(now);
    this.hits.set(mapKey, existing);
    if (this.hits.size > 2000) {
      const cutoff = now - 600_000;
      for (const [k, times] of this.hits) {
        if (!times.length || times[times.length - 1] < cutoff) this.hits.delete(k);
      }
    }
    return result;
  }

  reset(): void {
    this.hits.clear();
  }
}
