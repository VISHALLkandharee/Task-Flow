import request from 'supertest';
import app, { resolveTrustProxy } from '../app';

jest.mock('../lib/prisma', () => ({ prisma: {} }));
jest.mock('../lib/redis', () => ({ redis: { on: jest.fn() } }));

describe('App-level behaviour', () => {
  it('returns a JSON 404 for unknown routes', async () => {
    const res = await request(app).get('/api/v1/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toMatch(/json/);
    expect(res.body.message).toMatch(/route not found/i);
  });

  it('returns 400 (not 500) for a malformed JSON body', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email": "broken');
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/malformed json/i);
  });
});

describe('resolveTrustProxy', () => {
  it('defaults to one proxy hop in production', () => {
    expect(resolveTrustProxy(undefined, 'production')).toBe(1);
  });

  it('defaults to off outside production', () => {
    expect(resolveTrustProxy(undefined, 'development')).toBe(false);
  });

  it('parses explicit values', () => {
    expect(resolveTrustProxy('2', 'production')).toBe(2);
    expect(resolveTrustProxy('true', 'production')).toBe(true);
    expect(resolveTrustProxy('false', 'production')).toBe(false);
    expect(resolveTrustProxy('loopback, 10.0.0.0/8', 'production')).toBe('loopback, 10.0.0.0/8');
  });
});
