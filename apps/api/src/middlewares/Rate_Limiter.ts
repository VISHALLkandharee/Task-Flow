import { Request, Response, NextFunction } from 'express';
import { redis } from '../lib/redis';
import ApiError from '../lib/ApiError';

const WINDOW_SECONDS = 60;
const MAX_REQUESTS = 100;

const resolveIp = (req: Request): string => {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string') return forwarded.split(',')[0].trim();
  if (Array.isArray(forwarded)) return forwarded[0] || req.ip || 'unknown';
  return req.ip || req.socket.remoteAddress || 'unknown';
};

export const rateLimiter = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const ip = resolveIp(req);
    const key = `rl:${ip}`;

    const count = await redis.incr(key);
    if (count === 1) {
      await redis.expire(key, WINDOW_SECONDS);
    }

    res.setHeader('X-RateLimit-Limit', MAX_REQUESTS);
    res.setHeader('X-RateLimit-Remaining', Math.max(0, MAX_REQUESTS - count));

    if (count >= MAX_REQUESTS) {
      res.setHeader('Retry-After', WINDOW_SECONDS);
      return next(new ApiError('Too many requests. Please try again later.', 429));
    }

    next();
  } catch {
    next();
  }
};
