import type { Request, RequestHandler } from 'express';

/* ──────────────────────────────────────────────────────────────────────────
   Tiny in-memory per-IP rate limiter.

   Fixed window: each key gets `max` requests within `windowMs`. When the
   window expires, the counter resets. Buckets are pruned every minute so
   the Map doesn't grow unbounded.

   Single-process by design — Render gives us one Node process per service
   so an in-memory limiter is correct. If we ever scale out we'd need to
   move this to Redis.
   ────────────────────────────────────────────────────────────────────── */

type Bucket = { count: number; resetAt: number };
type Options = {
  windowMs: number;
  max: number;
  message?: string;
};

const PRUNE_EVERY_MS = 60_000;

function clientKey(req: Request): string {
  // `req.ip` honours `app.set('trust proxy', …)` and falls back to the
  // raw socket address. We add the route path to keep counters separated
  // when the same limiter is mounted on multiple paths.
  return `${req.ip ?? 'unknown'}|${req.baseUrl ?? ''}`;
}

export function createRateLimiter(opts: Options): RequestHandler {
  const buckets = new Map<string, Bucket>();
  let lastPrune = Date.now();
  const message = opts.message ?? 'Too many requests, please slow down.';

  return (req, res, next) => {
    const now = Date.now();
    if (now - lastPrune > PRUNE_EVERY_MS) {
      for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
      lastPrune = now;
    }

    const key = clientKey(req);
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + opts.windowMs };
      buckets.set(key, bucket);
    }
    bucket.count += 1;

    const remaining = Math.max(0, opts.max - bucket.count);
    res.setHeader('X-RateLimit-Limit', String(opts.max));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(bucket.resetAt / 1000)));

    if (bucket.count > opts.max) {
      const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({ error: message, retry_after: retryAfterSec });
      return;
    }
    next();
  };
}
