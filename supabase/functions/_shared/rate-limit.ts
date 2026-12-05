// Best-effort in-memory token bucket rate limiter.
// Edge runtimes may create multiple isolates, so this is a per-isolate guard
// that complements, never replaces, database level protections.

type Bucket = { tokens: number; updatedAt: number };

const buckets = new Map<string, Bucket>();

export type RateLimitOptions = {
  scope: string;
  key: string;
  limit: number;
  windowMs: number;
};

export type RateLimitResult = {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
};

export const rateLimit = ({ scope, key, limit, windowMs }: RateLimitOptions): RateLimitResult => {
  const bucketKey = `${scope}:${key}`;
  const now = Date.now();
  const bucket = buckets.get(bucketKey) ?? { tokens: limit, updatedAt: now };

  const refill = ((now - bucket.updatedAt) / windowMs) * limit;
  bucket.tokens = Math.min(limit, bucket.tokens + refill);
  bucket.updatedAt = now;

  if (bucket.tokens < 1) {
    buckets.set(bucketKey, bucket);
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(
        1,
        Math.ceil(((windowMs / limit) * (1 - bucket.tokens)) / 1000),
      ),
    };
  }

  bucket.tokens -= 1;
  buckets.set(bucketKey, bucket);

  if (buckets.size > 10_000) {
    for (const [existingKey, existing] of buckets) {
      if (now - existing.updatedAt > windowMs * 4) buckets.delete(existingKey);
    }
  }

  return { allowed: true, remaining: Math.floor(bucket.tokens), retryAfterSeconds: 0 };
};
