import request from 'supertest';
import app from '../../app';
import { prisma } from '../../lib/prisma';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { generateAccessToken, generateRefreshToken } from '../../lib/jwt';

process.env.JWT_SECRET = 'test-jwt-secret-key-12345';
process.env.JWT_REFRESH_SECRET = 'test-jwt-refresh-secret-12345';
process.env.GOOGLE_CLIENT_ID = 'test-google-client-id.apps.googleusercontent.com';

// The controller creates its OAuth2Client at import time; expose its verifyIdToken mock.
jest.mock('google-auth-library', () => {
  const verifyIdToken = jest.fn();
  return {
    OAuth2Client: jest.fn().mockImplementation(() => ({ verifyIdToken })),
    __verifyIdToken: verifyIdToken,
  };
});
const mockVerifyIdToken: jest.Mock = jest.requireMock('google-auth-library').__verifyIdToken;

jest.mock('../../lib/prisma', () => ({
  prisma: {
    user: {
      findUnique: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    workspace: {
      findUnique: jest.fn(),
      create: jest.fn(),
    },
    $transaction: jest.fn(),
  },
}));

jest.mock('../../jobs/emailQueue', () => ({
  sendWelcomeEmail: jest.fn().mockResolvedValue(undefined),
  sendInviteEmail: jest.fn().mockResolvedValue(undefined),
  sendTaskAssignedEmail: jest.fn().mockResolvedValue(undefined),
}));

// Decoded payload of a cookie set on the response
const cookiePayload = (res: request.Response, name: string) => {
  const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const cookie = cookies.find((c) => c.startsWith(`${name}=`) && !c.startsWith(`${name}=;`));
  if (!cookie) return null;
  return jwt.decode(cookie.split(';')[0].slice(name.length + 1)) as Record<string, unknown>;
};

const expectCookiesCleared = (res: request.Response) => {
  const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  for (const name of ['access_token', 'refresh_token']) {
    expect(cookies.find((c) => c.startsWith(`${name}=;`))).toBeDefined();
  }
};

describe('Auth Controller Endpoints', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('POST /api/v1/auth/register', () => {
    it('returns 409 if user email already exists', async () => {
      (prisma.user.findUnique as jest.Mock).mockResolvedValue({ id: 'user_1', email: 'existing@example.com' });

      const res = await request(app)
        .post('/api/v1/auth/register')
        .send({
          name: 'Jane Doe',
          email: 'existing@example.com',
          password: 'Password123',
          workspaceName: 'Acme Corp',
        });

      expect(res.status).toBe(409);
      expect(res.body.message).toMatch(/already in use/i);
    });

    it('creates user and workspace and sets cookies on successful registration', async () => {
      (prisma.user.findUnique as jest.Mock).mockResolvedValue(null);
      (prisma.workspace.findUnique as jest.Mock).mockResolvedValue(null);
      (prisma.$transaction as jest.Mock).mockResolvedValue({
        user: {
          id: 'new_user_1',
          name: 'Jane Doe',
          email: 'jane@example.com',
          avatarUrl: null,
        },
        workspace: {
          id: 'ws_1',
          name: 'Acme Corp',
          slug: 'acme-corp',
          plan: 'FREE',
        },
      });

      const res = await request(app)
        .post('/api/v1/auth/register')
        .send({
          name: 'Jane Doe',
          email: 'jane@example.com',
          password: 'Password123',
          workspaceName: 'Acme Corp',
        });

      expect(res.status).toBe(201);
      expect(res.body.user.email).toBe('jane@example.com');
      expect(res.body.workspace.name).toBe('Acme Corp');
      expect(res.headers['set-cookie']).toBeDefined();
    });
  });

  describe('POST /api/v1/auth/login', () => {
    it('returns 401 (same as a wrong password) on non-existent email', async () => {
      (prisma.user.findFirst as jest.Mock).mockResolvedValue(null);

      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({
          email: 'wrong@example.com',
          password: 'Password123',
        });

      expect(res.status).toBe(401);
      expect(res.body.message).toMatch(/incorrect email or password/i);
    });

    it('returns 401 on incorrect password', async () => {
      const hashedPassword = await bcrypt.hash('CorrectPassword123', 10);
      (prisma.user.findFirst as jest.Mock).mockResolvedValue({
        id: 'user_login_1',
        email: 'dev@example.com',
        name: 'Dev User',
        password: hashedPassword,
        members: [],
      });

      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({
          email: 'dev@example.com',
          password: 'WrongPassword123',
        });

      expect(res.status).toBe(401);
      expect(res.body.message).toMatch(/incorrect email or password/i);
    });

    it('returns the same 401 for a Google-only account that has no password', async () => {
      (prisma.user.findFirst as jest.Mock).mockResolvedValue({
        id: 'g_only',
        email: 'g@example.com',
        password: null,
        tokenVersion: 0,
        members: [],
      });

      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'g@example.com', password: 'Whatever123' });

      expect(res.status).toBe(401);
      expect(res.body.message).toBe('Incorrect email or password');
    });

    it('returns user details and sets auth cookies on valid credentials', async () => {
      const hashedPassword = await bcrypt.hash('CorrectPassword123', 10);
      (prisma.user.findFirst as jest.Mock).mockResolvedValue({
        id: 'user_login_1',
        email: 'dev@example.com',
        name: 'Dev User',
        password: hashedPassword,
        members: [
          {
            role: 'OWNER',
            workspace: {
              id: 'ws_dev',
              name: 'Dev Team',
              slug: 'dev-team',
              plan: 'PRO',
            },
          },
        ],
      });

      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({
          email: 'dev@example.com',
          password: 'CorrectPassword123',
        });

      expect(res.status).toBe(200);
      expect(res.body.user.email).toBe('dev@example.com');
      expect(res.body.workspaces[0].name).toBe('Dev Team');
    });
  });

  describe('POST /api/v1/auth/refresh', () => {
    it('returns 401 if refresh token is missing', async () => {
      const res = await request(app).post('/api/v1/auth/refresh');
      expect(res.status).toBe(401);
    });

    it('returns 401 (not 500) and clears cookies when the refresh token is invalid', async () => {
      const res = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', ['refresh_token=not-a-real-jwt']);

      expect(res.status).toBe(401);
      const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
      expect(cookies.some((c) => c.startsWith('refresh_token=;'))).toBe(true);
    });

    it('issues new access token if valid refresh token cookie is present', async () => {
      const refreshToken = generateRefreshToken({ userId: 'u_1', email: 'u1@example.com' });
      (prisma.user.findUnique as jest.Mock).mockResolvedValue({
        id: 'u_1',
        email: 'u1@example.com',
      });

      const res = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', [`refresh_token=${refreshToken}`]);

      expect(res.status).toBe(200);
      expect(res.body.message).toMatch(/tokens refreshed/i);
    });

    it('rejects a refresh token issued before the sessions were revoked', async () => {
      const refreshToken = generateRefreshToken({ userId: 'u_1', email: 'u1@example.com', tokenVersion: 0 });
      (prisma.user.findUnique as jest.Mock).mockResolvedValue({
        id: 'u_1',
        email: 'u1@example.com',
        tokenVersion: 1,
      });

      const res = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', [`refresh_token=${refreshToken}`]);

      expect(res.status).toBe(401);
      expectCookiesCleared(res);
    });

    it('accepts a token from before session revocation existed (no version) while the user is at 0', async () => {
      const refreshToken = generateRefreshToken({ userId: 'u_1', email: 'u1@example.com' });
      (prisma.user.findUnique as jest.Mock).mockResolvedValue({
        id: 'u_1',
        email: 'u1@example.com',
        tokenVersion: 0,
      });

      const res = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', [`refresh_token=${refreshToken}`]);

      expect(res.status).toBe(200);
      // New tokens carry the current version
      expect(cookiePayload(res, 'refresh_token')?.tokenVersion).toBe(0);
    });
  });

  describe('POST /api/v1/auth/logout-all', () => {
    it('requires authentication', async () => {
      const res = await request(app).post('/api/v1/auth/logout-all');
      expect(res.status).toBe(401);
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('revokes every session and clears this one', async () => {
      (prisma.user.update as jest.Mock).mockResolvedValue({ id: 'u_1', tokenVersion: 1 });
      const accessToken = generateAccessToken({ userId: 'u_1', email: 'u1@example.com', tokenVersion: 0 });

      const res = await request(app)
        .post('/api/v1/auth/logout-all')
        .set('Cookie', [`access_token=${accessToken}`]);

      expect(res.status).toBe(200);
      expect(prisma.user.update).toHaveBeenCalledWith({
        where: { id: 'u_1' },
        data: { tokenVersion: { increment: 1 } },
      });
      expectCookiesCleared(res);
    });
  });

  describe('GET /api/v1/auth/me', () => {
    const meUser = (password: string | null) => ({
      id: 'u_1',
      name: 'U',
      email: 'u1@example.com',
      avatarUrl: null,
      createdAt: new Date().toISOString(),
      password,
      members: [],
    });

    it('reports whether a password is set, without ever sending the hash', async () => {
      const accessToken = generateAccessToken({ userId: 'u_1', email: 'u1@example.com' });

      (prisma.user.findUnique as jest.Mock).mockResolvedValue(meUser('$2b$12$somehash'));
      let res = await request(app).get('/api/v1/auth/me').set('Cookie', [`access_token=${accessToken}`]);
      expect(res.status).toBe(200);
      expect(res.body.user.hasPassword).toBe(true);
      expect(res.body.user).not.toHaveProperty('password');

      (prisma.user.findUnique as jest.Mock).mockResolvedValue(meUser(null));
      res = await request(app).get('/api/v1/auth/me').set('Cookie', [`access_token=${accessToken}`]);
      expect(res.body.user.hasPassword).toBe(false);
      expect(res.body.user).not.toHaveProperty('password');
    });
  });

  describe('POST /api/v1/auth/logout', () => {
    it('clears auth cookies on logout', async () => {
      const res = await request(app).post('/api/v1/auth/logout');
      expect(res.status).toBe(200);
      expect(res.body.message).toMatch(/logged out/i);

      const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
      for (const name of ['access_token', 'refresh_token']) {
        const cookie = cookies.find((c) => c.startsWith(`${name}=;`));
        expect(cookie).toBeDefined();
        expect(cookie).toMatch(/Expires=Thu, 01 Jan 1970/);
        expect(cookie).toMatch(/HttpOnly/);
      }
    });
  });

  describe('POST /api/v1/auth/google', () => {
    const googlePayload = (overrides: Record<string, unknown> = {}) => ({
      getPayload: () => ({
        email: 'person@example.com',
        email_verified: true,
        name: 'Person',
        picture: null,
        ...overrides,
      }),
    });

    it('rejects a Google account whose email is not verified', async () => {
      mockVerifyIdToken.mockResolvedValue(googlePayload({ email_verified: false }));

      const res = await request(app)
        .post('/api/v1/auth/google')
        .send({ credential: 'google-id-token' });

      expect(res.status).toBe(401);
      expect(res.body.message).toMatch(/not verified/i);
      expect(prisma.user.findUnique).not.toHaveBeenCalled();
    });

    it('returns 401 when Google rejects the token', async () => {
      mockVerifyIdToken.mockRejectedValue(new Error('Token used too late'));

      const res = await request(app)
        .post('/api/v1/auth/google')
        .send({ credential: 'expired-token' });

      expect(res.status).toBe(401);
    });

    it('signs in an existing user with a verified Google email', async () => {
      mockVerifyIdToken.mockResolvedValue(googlePayload());
      (prisma.user.findUnique as jest.Mock).mockResolvedValue({
        id: 'user_g1',
        email: 'person@example.com',
        name: 'Person',
        avatarUrl: 'https://example.com/a.png',
        members: [],
      });

      const res = await request(app)
        .post('/api/v1/auth/google')
        .send({ credential: 'google-id-token' });

      expect(res.status).toBe(200);
      expect(res.body.user.email).toBe('person@example.com');
      expect(res.headers['set-cookie']).toBeDefined();
    });

    it('creates a new Google user without a password', async () => {
      mockVerifyIdToken.mockResolvedValue(googlePayload());
      const created = {
        id: 'user_new',
        email: 'person@example.com',
        name: 'Person',
        avatarUrl: null,
        password: null,
        tokenVersion: 0,
      };
      (prisma.user.findUnique as jest.Mock)
        .mockResolvedValueOnce(null) // not registered yet
        .mockResolvedValueOnce({ ...created, members: [] }); // re-read after create
      (prisma.workspace.findUnique as jest.Mock).mockResolvedValue(null); // slug is free
      (prisma.user.create as jest.Mock).mockResolvedValue(created);
      (prisma.workspace.create as jest.Mock).mockResolvedValue({ id: 'ws_new' });
      (prisma.$transaction as jest.Mock).mockImplementation((cb: any) => cb(prisma));

      const res = await request(app)
        .post('/api/v1/auth/google')
        .send({ credential: 'google-id-token' });

      expect(res.status).toBe(200);
      expect(prisma.user.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ email: 'person@example.com', password: null }),
      });
    });
  });
});
