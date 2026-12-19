import request from 'supertest';
import app from '../../app';
import { prisma } from '../../lib/prisma';
import { generateAccessToken } from '../../lib/jwt';

// The same mock object doubles as the transaction client (`tx`).
jest.mock('../../lib/prisma', () => ({
  prisma: {
    $transaction: jest.fn(),
    $queryRaw: jest.fn(),
    member: { findUnique: jest.fn(), count: jest.fn(), create: jest.fn() },
    workspace: { findUnique: jest.fn() },
    project: { create: jest.fn() },
    invite: { findUnique: jest.fn(), updateMany: jest.fn() },
  },
}));

const runTransaction = () =>
  (prisma.$transaction as jest.Mock).mockImplementation(async (arg: any) =>
    typeof arg === 'function' ? arg(prisma) : Promise.all(arg)
  );

describe('Plan limits and invite acceptance', () => {
  const userId = 'user_123';
  const token = generateAccessToken({ userId, email: 'user@example.com' });

  beforeEach(() => {
    runTransaction();
    (prisma.$queryRaw as jest.Mock).mockResolvedValue([{ id: 'ws_1' }]);
  });

  describe('POST /api/v1/projects', () => {
    it('locks the workspace row and refuses a 4th project on the Free plan', async () => {
      (prisma.member.findUnique as jest.Mock).mockResolvedValue({ id: 'm1', role: 'OWNER' });
      (prisma.workspace.findUnique as jest.Mock).mockResolvedValue({
        plan: 'FREE',
        _count: { projects: 3 },
      });

      const res = await request(app)
        .post('/api/v1/projects')
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Fourth', workspaceId: 'ws_1' });

      expect(res.status).toBe(403);
      expect(prisma.$queryRaw).toHaveBeenCalled();
      expect(prisma.project.create).not.toHaveBeenCalled();
    });

    it('creates the project when under the limit', async () => {
      (prisma.member.findUnique as jest.Mock).mockResolvedValue({ id: 'm1', role: 'OWNER' });
      (prisma.workspace.findUnique as jest.Mock).mockResolvedValue({
        plan: 'FREE',
        _count: { projects: 2 },
      });
      (prisma.project.create as jest.Mock).mockResolvedValue({ id: 'p3', name: 'Third' });

      const res = await request(app)
        .post('/api/v1/projects')
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Third', workspaceId: 'ws_1' });

      expect(res.status).toBe(201);
      expect(res.body.project.id).toBe('p3');
    });
  });

  describe('POST /api/v1/invites/:token/accept', () => {
    const invite = {
      id: 'inv_1',
      token: 'tok',
      status: 'PENDING',
      role: 'MEMBER',
      expiresAt: new Date(Date.now() + 60_000),
      workspaceId: 'ws_1',
      workspace: { id: 'ws_1', name: 'Team', slug: 'team', plan: 'FREE' },
    };

    it('refuses to join when the Free workspace is already full', async () => {
      (prisma.invite.findUnique as jest.Mock).mockResolvedValue(invite);
      (prisma.member.findUnique as jest.Mock).mockResolvedValue(null);
      (prisma.member.count as jest.Mock).mockResolvedValue(5);

      const res = await request(app)
        .post('/api/v1/invites/tok/accept')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(403);
      expect(prisma.member.create).not.toHaveBeenCalled();
    });

    it('refuses an invite that was claimed by a concurrent request', async () => {
      (prisma.invite.findUnique as jest.Mock).mockResolvedValue(invite);
      (prisma.member.findUnique as jest.Mock).mockResolvedValue(null);
      (prisma.member.count as jest.Mock).mockResolvedValue(1);
      (prisma.invite.updateMany as jest.Mock).mockResolvedValue({ count: 0 });

      const res = await request(app)
        .post('/api/v1/invites/tok/accept')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(400);
      expect(prisma.member.create).not.toHaveBeenCalled();
    });

    it('claims the invite and adds the member', async () => {
      (prisma.invite.findUnique as jest.Mock).mockResolvedValue(invite);
      (prisma.member.findUnique as jest.Mock).mockResolvedValue(null);
      (prisma.member.count as jest.Mock).mockResolvedValue(1);
      (prisma.invite.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
      (prisma.member.create as jest.Mock).mockResolvedValue({ id: 'm_new' });

      const res = await request(app)
        .post('/api/v1/invites/tok/accept')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(prisma.invite.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ id: 'inv_1', status: 'PENDING' }),
          data: { status: 'ACCEPTED' },
        })
      );
      expect(prisma.member.create).toHaveBeenCalledWith({
        data: { userId, workspaceId: 'ws_1', role: 'MEMBER' },
      });
    });
  });
});
