import { Request, Response } from 'express';
import { redis } from '../lib/redis';
import { createRateLimiter } from '../middlewares/Rate_Limiter';
import ApiError from '../lib/ApiError';

jest.mock('../lib/redis', () => ({
  redis: { eval: jest.fn(), on: jest.fn() },
}));

const makeReq = (ip: string, headers: Record<string, string> = {}) =>
  ({ ip, headers, socket: {} } as unknown as Request);

const makeRes = () => {
  const headers: Record<string, unknown> = {};
  const res = {
    setHeader: jest.fn((name: string, value: unknown) => {
      headers[name] = value;
    }),
  } as unknown as Response;
  return { res, headers };
};

describe('createRateLimiter', () => {
  const limiter = createRateLimiter({ prefix: 'test', windowSeconds: 60, max: 3, skip: () => false });

  it('allows requests up to the limit and reports remaining quota', async () => {
    (redis.eval as jest.Mock).mockResolvedValue(3);
    const { res, headers } = makeRes();
    const next = jest.fn();

    await limiter(makeReq('1.1.1.1'), res, next);

    expect(next).toHaveBeenCalledWith();
    expect(headers['X-RateLimit-Remaining']).toBe(0);
  });

  it('blocks the request after the limit with a 429', async () => {
    (redis.eval as jest.Mock).mockResolvedValue(4);
    const { res, headers } = makeRes();
    const next = jest.fn();

    await limiter(makeReq('1.1.1.1'), res, next);

    const err = next.mock.calls[0][0];
    expect(err).toBeInstanceOf(ApiError);
    expect(err.statusCode).toBe(429);
    expect(headers['Retry-After']).toBe(60);
  });

  it('keys on req.ip and ignores a client-supplied X-Forwarded-For header', async () => {
    (redis.eval as jest.Mock).mockResolvedValue(1);
    const { res } = makeRes();

    await limiter(makeReq('203.0.113.7', { 'x-forwarded-for': '9.9.9.9' }), res, jest.fn());

    expect(redis.eval).toHaveBeenCalledWith(expect.any(String), 1, 'rl:test:203.0.113.7', 60);
  });

  it('fails open when Redis is unavailable', async () => {
    (redis.eval as jest.Mock).mockRejectedValue(new Error('ECONNREFUSED'));
    const { res } = makeRes();
    const next = jest.fn();

    await limiter(makeReq('1.1.1.1'), res, next);

    expect(next).toHaveBeenCalledWith();
  });

  it('skips itself in the test environment by default', async () => {
    const defaultLimiter = createRateLimiter({ prefix: 'default', windowSeconds: 60, max: 1 });
    const next = jest.fn();

    await defaultLimiter(makeReq('1.1.1.1'), makeRes().res, next);

    expect(next).toHaveBeenCalledWith();
    expect(redis.eval).not.toHaveBeenCalled();
  });
});
