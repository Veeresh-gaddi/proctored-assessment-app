import {
  EVENT_RATE_LIMIT_MAX_REQUESTS,
  EVENT_RATE_LIMIT_WINDOW_MS,
} from '@/core/config';

const GLOBAL_LIMITER_KEY = '__proctoredAssessmentRateLimiter__';

export interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  retryAfterMs: number;
}

export class SlidingWindowRateLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly maxRequests: number = EVENT_RATE_LIMIT_MAX_REQUESTS,
    private readonly windowMs: number = EVENT_RATE_LIMIT_WINDOW_MS,
  ) {}

  check(key: string, now: number = Date.now()): RateLimitDecision {
    const cutoff = now - this.windowMs;
    const timestamps = (this.hits.get(key) ?? []).filter((ts) => ts > cutoff);

    if (timestamps.length >= this.maxRequests) {
      const oldest = timestamps[0] ?? now;
      const retryAfterMs = Math.max(1, oldest + this.windowMs - now);
      this.hits.set(key, timestamps);
      return {
        allowed: false,
        remaining: 0,
        retryAfterMs,
      };
    }

    timestamps.push(now);
    this.hits.set(key, timestamps);
    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - timestamps.length),
      retryAfterMs: 0,
    };
  }

  reset(): void {
    this.hits.clear();
  }
}

type GlobalWithLimiter = typeof globalThis & {
  [GLOBAL_LIMITER_KEY]?: SlidingWindowRateLimiter;
};

export function getEventRateLimiter(): SlidingWindowRateLimiter {
  const globalObj = globalThis as GlobalWithLimiter;
  if (!globalObj[GLOBAL_LIMITER_KEY]) {
    globalObj[GLOBAL_LIMITER_KEY] = new SlidingWindowRateLimiter();
  }
  return globalObj[GLOBAL_LIMITER_KEY];
}
