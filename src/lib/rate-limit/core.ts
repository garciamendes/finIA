/**
 * Fixed-window rate limiter. Storage-agnostic so it can be unit-tested with the
 * in-memory store and run in production against Postgres (`db-store.ts`).
 */
export type RateLimitStore = {
  /** Atomically increments the counter for (key, windowStart) and returns the new count. */
  increment(key: string, windowStart: Date): Promise<number>;
};

export type RateLimitRule = {
  /** Max requests allowed per window. */
  limit: number;
  /** Window length in seconds. */
  windowSeconds: number;
};

export type RateLimitDecision = { allowed: true; remaining: number } | { allowed: false; retryAfterSeconds: number };

export function windowStartFor(now: Date, windowSeconds: number): Date {
  const windowMs = windowSeconds * 1000;
  return new Date(Math.floor(now.getTime() / windowMs) * windowMs);
}

export async function consume(
  store: RateLimitStore,
  key: string,
  rule: RateLimitRule,
  now: Date = new Date(),
): Promise<RateLimitDecision> {
  const start = windowStartFor(now, rule.windowSeconds);
  const count = await store.increment(key, start);
  if (count <= rule.limit) return { allowed: true, remaining: rule.limit - count };
  const windowEnd = start.getTime() + rule.windowSeconds * 1000;
  return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((windowEnd - now.getTime()) / 1000)) };
}

export function createMemoryStore(): RateLimitStore & { clear(): void } {
  const counts = new Map<string, number>();
  return {
    async increment(key, windowStart) {
      const k = `${key}@${windowStart.toISOString()}`;
      const next = (counts.get(k) ?? 0) + 1;
      counts.set(k, next);
      return next;
    },
    clear() {
      counts.clear();
    },
  };
}

/** Limits for unauthenticated endpoints. Tuned for a household app (few users). */
export const RATE_LIMITS = {
  otpRequestPerEmail: { limit: 5, windowSeconds: 15 * 60 },
  otpRequestPerIp: { limit: 20, windowSeconds: 15 * 60 },
  otpVerifyPerEmail: { limit: 10, windowSeconds: 15 * 60 },
  otpVerifyPerIp: { limit: 30, windowSeconds: 15 * 60 },
  passkeyLoginPerIp: { limit: 60, windowSeconds: 5 * 60 },
  inviteAcceptPerUser: { limit: 10, windowSeconds: 15 * 60 },
  inviteAcceptPerIp: { limit: 30, windowSeconds: 15 * 60 },
  attachmentUploadPerUser: { limit: 60, windowSeconds: 60 * 60 },
  mfaVerifyPerUser: { limit: 10, windowSeconds: 15 * 60 },
  mfaVerifyPerIp: { limit: 30, windowSeconds: 15 * 60 },
  aiPerUserMinute: { limit: 10, windowSeconds: 60 },
  aiPerUserHour: { limit: 120, windowSeconds: 60 * 60 },
  bankPerUserHour: { limit: 30, windowSeconds: 60 * 60 },
  voicePerIp: { limit: 30, windowSeconds: 5 * 60 },
  noticePerUserHour: { limit: 30, windowSeconds: 60 * 60 },
} as const satisfies Record<string, RateLimitRule>;
