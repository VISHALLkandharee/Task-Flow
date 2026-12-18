import { Request, Response, NextFunction } from 'express';
import { redis } from '../lib/redis';
import ApiError from '../lib/ApiError';
import { logger } from '../lib/logger';

// INCR and EXPIRE in one atomic step. Running them as two separate commands
// can leave a key without a TTL (if the process dies in between), which would
// block that client forever.
const INCR_WITH_TTL = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
end
return count
`;

interface RateLimiterOptions {
  /** Distinguishes limiters that share Redis, e.g. "global" vs "auth". */
  prefix: string;
  windowSeconds: number;
  max: number;
  message?: string;
  /** Skip the limiter (defaults to skipping in the test environment). */
  skip?: (req: Request) => boolean;
}

/**
 * Fixed-window rate limiter backed by Redis.
 *
 * The client IP comes from `req.ip`, which Express derives from X-Forwarded-For
 * according to the app's `trust proxy` setting. Reading the header directly
 * would let any client pick its own IP (and so its own rate-limit bucket).
 *
 * Fails open: if Redis is unavailable, requests are allowed through.
 */
export const createRateLimiter = ({
  prefix,
  windowSeconds,
  max,
  message = 'Too many requests. Please try again later.',
  skip = () => process.env.NODE_ENV === 'test',
}: RateLimiterOptions) => {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (skip(req)) return next();

    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `rl:${prefix}:${ip}`;

    let count: number;
    try {
      count = Number(await redis.eval(INCR_WITH_TTL, 1, key, windowSeconds));
    } catch (err: any) {
      logger.warn({ err: err?.message, prefix }, 'Rate limiter unavailable, allowing request');
      return next();
    }

    res.setHeader('X-RateLimit-Limit', max);
    res.setHeader('X-RateLimit-Remaining', Math.max(0, max - count));

    if (count > max) {
      res.setHeader('Retry-After', windowSeconds);
      return next(new ApiError(message, 429));
    }

    next();
  };
};

/** Applied to every API request. */
export const rateLimiter = createRateLimiter({
  prefix: 'global',
  windowSeconds: 60,
  max: 100,
});

/** Stricter limit for credential endpoints (login, register, Google sign-in). */
export const authRateLimiter = createRateLimiter({
  prefix: 'auth',
  windowSeconds: 15 * 60,
  max: 20,
  message: 'Too many sign-in attempts. Please wait a few minutes and try again.',
});
