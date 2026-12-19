import request from 'supertest';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import app from '../../app';
import { prisma } from '../../lib/prisma';
import { generateAccessToken } from '../../lib/jwt';

process.env.GOOGLE_CLIENT_ID = 'test-google-client-id.apps.googleusercontent.com';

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
      update: jest.fn(),
    },
  },
}));

jest.mock('../../jobs/emailQueue', () => ({
  sendWelcomeEmail: jest.fn().mockResolvedValue(undefined),
  sendInviteEmail: jest.fn().mockResolvedValue(undefined),
  sendTaskAssignedEmail: jest.fn().mockResolvedValue(undefined),
}));

const USER_ID = 'user_1';
const EMAIL = 'owner@example.com';
const OLD_PASSWORD = 'OldPassword1';
const NEW_PASSWORD = 'NewPassword2';
const oldHash = bcrypt.hashSync(OLD_PASSWORD, 4);

const authCookie = () => [`access_token=${generateAccessToken({ userId: USER_ID, email: EMAIL, tokenVersion: 2 })}`];

const changePassword = (body: Record<string, unknown>) =>
  request(app)
    .patch('/api/v1/settings/password')
    .set('Cookie', authCookie())
    .send({ newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD, ...body });

const googleTicket = (email: string, email_verified = true) => ({
  getPayload: () => ({ email, email_verified, name: 'Owner' }),
});

const refreshCookiePayload = (res: request.Response) => {
  const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const cookie = cookies.find((c) => c.startsWith('refresh_token=') && !c.startsWith('refresh_token=;'));
  return cookie ? (jwt.decode(cookie.split(';')[0].slice('refresh_token='.length)) as any) : null;
};

describe('PATCH /api/v1/settings/password', () => {
  beforeEach(() => {
    (prisma.user.update as jest.Mock).mockResolvedValue({ id: USER_ID, email: EMAIL, tokenVersion: 3 });
  });

  describe('account with a password', () => {
    beforeEach(() => {
      (prisma.user.findUnique as jest.Mock).mockResolvedValue({
        id: USER_ID,
        email: EMAIL,
        password: oldHash,
        tokenVersion: 2,
      });
    });

    it('requires the current password', async () => {
      const res = await changePassword({});
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/current password is required/i);
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('rejects a wrong current password', async () => {
      const res = await changePassword({ currentPassword: 'WrongPassword9' });
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/incorrect/i);
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('changes the password, revokes other sessions and keeps this one signed in', async () => {
      const res = await changePassword({ currentPassword: OLD_PASSWORD });

      expect(res.status).toBe(200);
      expect(res.body.message).toMatch(/other devices have been signed out/i);

      const { data } = (prisma.user.update as jest.Mock).mock.calls[0][0];
      expect(data.tokenVersion).toEqual({ increment: 1 });
      expect(bcrypt.compareSync(NEW_PASSWORD, data.password)).toBe(true);

      // This device gets a fresh session at the new version
      expect(refreshCookiePayload(res)?.tokenVersion).toBe(3);
    });

    it('accepts a Google confirmation instead of the current password', async () => {
      mockVerifyIdToken.mockResolvedValue(googleTicket(EMAIL));
      const res = await changePassword({ googleCredential: 'google-id-token' });
      expect(res.status).toBe(200);
    });
  });

  describe('Google-only account (no password)', () => {
    beforeEach(() => {
      (prisma.user.findUnique as jest.Mock).mockResolvedValue({
        id: USER_ID,
        email: EMAIL,
        password: null,
        tokenVersion: 2,
      });
    });

    it('cannot set a password without confirming with Google', async () => {
      const res = await changePassword({ currentPassword: 'anything' });
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/confirm with google/i);
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('sets a password after confirming with the matching Google account', async () => {
      mockVerifyIdToken.mockResolvedValue(googleTicket(EMAIL.toUpperCase()));
      const res = await changePassword({ googleCredential: 'google-id-token' });

      expect(res.status).toBe(200);
      expect(res.body.message).toMatch(/password set/i);
      expect(prisma.user.update).toHaveBeenCalled();
    });

    it('rejects a Google account with a different email', async () => {
      mockVerifyIdToken.mockResolvedValue(googleTicket('someone-else@example.com'));
      const res = await changePassword({ googleCredential: 'google-id-token' });

      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/does not match/i);
      expect(prisma.user.update).not.toHaveBeenCalled();
    });

    it('rejects a Google account whose email is not verified', async () => {
      mockVerifyIdToken.mockResolvedValue(googleTicket(EMAIL, false));
      const res = await changePassword({ googleCredential: 'google-id-token' });

      expect(res.status).toBe(401);
      expect(prisma.user.update).not.toHaveBeenCalled();
    });
  });

  it('requires authentication', async () => {
    const res = await request(app)
      .patch('/api/v1/settings/password')
      .send({ currentPassword: OLD_PASSWORD, newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD });
    expect(res.status).toBe(401);
  });
});
