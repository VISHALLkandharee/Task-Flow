import Redis from 'ioredis';
import { logger } from './logger';

const getRedisConfig = () => {
  // Production — Upstash uses full URL
  // TLS stays on for REDIS_URL (Upstash requires it) and now verifies the
  // server certificate. Escape hatches, if a provider ever needs them:
  //   REDIS_TLS=false                      -> plain TCP (e.g. a redis:// URL on a private network)
  //   REDIS_TLS_REJECT_UNAUTHORIZED=false  -> TLS without certificate verification (not recommended)
  if (process.env.REDIS_URL) {
    const useTls = process.env.REDIS_TLS !== 'false';
    return new Redis(process.env.REDIS_URL, {
      maxRetriesPerRequest: null,
      ...(useTls
        ? { tls: { rejectUnauthorized: process.env.REDIS_TLS_REJECT_UNAUTHORIZED !== 'false' } }
        : {}),
      lazyConnect: process.env.NODE_ENV === 'test',
    });
  }

  // Local — Docker Redis
  return new Redis({
    host: process.env.REDIS_HOST || 'localhost',
    port: Number(process.env.REDIS_PORT) || 6379,
    maxRetriesPerRequest: null,
    lazyConnect: process.env.NODE_ENV === 'test',
  });
};

export const redis = getRedisConfig();

redis.on('connect', () => {
  logger.info('Redis connected successfully');
});

redis.on('error', (err) => {
  logger.error({ err: err.message }, 'Redis error occurred');
});