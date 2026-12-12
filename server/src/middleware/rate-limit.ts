import type { NextFunction, Request, Response } from 'express';
import { ApiError } from '../lib/errors';

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();
let cleanupTimer: NodeJS.Timeout | null = null;

function ensureCleanup(): void {
  if (cleanupTimer) return;
  cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(key);
    }
  }, 60_000);
  cleanupTimer.unref();
}

export interface RateLimitOptions {
  windowMs: number;
  max: number;
  prefix: string;
  keyGenerator?: (req: Request) => string;
}

export function rateLimit(options: RateLimitOptions) {
  ensureCleanup();
  return (req: Request, _res: Response, next: NextFunction): void => {
    const identity = options.keyGenerator
      ? options.keyGenerator(req)
      : (req.auth?.user.id ?? req.ip ?? 'unknown');
    const key = `${options.prefix}:${identity}`;
    const now = Date.now();
    const bucket = buckets.get(key);

    if (!bucket || bucket.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      return next();
    }

    if (bucket.count >= options.max) {
      return next(new ApiError(429, 'rate_limited', 'Too many requests. Please wait a moment and try again.', {
        retryable: true,
      }));
    }

    bucket.count += 1;
    next();
  };
}
