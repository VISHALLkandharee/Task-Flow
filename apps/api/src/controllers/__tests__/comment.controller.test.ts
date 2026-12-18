import request from 'supertest';
import app from '../../app';
import { prisma } from '../../lib/prisma';
import { generateAccessToken } from '../../lib/jwt';

jest.mock('../../lib/prisma', () => ({
  prisma: {
    task: { findUnique: jest.fn() },
    project: { findUnique: jest.fn() },
    member: { findUnique: jest.fn() },
    comment: { findMany: jest.fn(), create: jest.fn() },
    user: { findUnique: jest.fn() },
    notification: { create: jest.fn() },
  },
}));

jest.mock('../../lib/socket', () => ({
  emitToUser: jest.fn(),
  initSocket: jest.fn(),
}));

describe('Comment Controller Endpoints', () => {
  const userId = 'user_123';
  const token = generateAccessToken({ userId, email: 'user@example.com' });

  const task = { id: 'task_1', projectId: 'proj_1', creatorId: 'creator_1', assigneeId: null, title: 'T' };
  const project = { id: 'proj_1', workspaceId: 'ws_1', name: 'P', workspace: { name: 'W' } };

  describe('GET /api/v1/comments', () => {
    it('returns 400 without a taskId', async () => {
      const res = await request(app)
        .get('/api/v1/comments')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(400);
    });

    it("returns 403 and no comments for a task in someone else's workspace", async () => {
      (prisma.task.findUnique as jest.Mock).mockResolvedValue(task);
      (prisma.project.findUnique as jest.Mock).mockResolvedValue(project);
      (prisma.member.findUnique as jest.Mock).mockResolvedValue(null);

      const res = await request(app)
        .get('/api/v1/comments?taskId=task_1')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(403);
      expect(prisma.comment.findMany).not.toHaveBeenCalled();
    });

    it('returns 404 for a deleted or unknown task', async () => {
      (prisma.task.findUnique as jest.Mock).mockResolvedValue(null);

      const res = await request(app)
        .get('/api/v1/comments?taskId=missing')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(404);
      expect(prisma.comment.findMany).not.toHaveBeenCalled();
    });

    it('returns comments to a workspace member', async () => {
      (prisma.task.findUnique as jest.Mock).mockResolvedValue(task);
      (prisma.project.findUnique as jest.Mock).mockResolvedValue(project);
      (prisma.member.findUnique as jest.Mock).mockResolvedValue({ id: 'm1', role: 'MEMBER' });
      (prisma.comment.findMany as jest.Mock).mockResolvedValue([{ id: 'c1', content: 'hi' }]);

      const res = await request(app)
        .get('/api/v1/comments?taskId=task_1')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body.comments).toHaveLength(1);
    });
  });

  describe('POST /api/v1/comments', () => {
    it('returns 403 for a non-member', async () => {
      (prisma.task.findUnique as jest.Mock).mockResolvedValue(task);
      (prisma.project.findUnique as jest.Mock).mockResolvedValue(project);
      (prisma.member.findUnique as jest.Mock).mockResolvedValue(null);

      const res = await request(app)
        .post('/api/v1/comments')
        .set('Authorization', `Bearer ${token}`)
        .send({ taskId: 'task_1', content: 'hello' });

      expect(res.status).toBe(403);
      expect(prisma.comment.create).not.toHaveBeenCalled();
    });
  });
});
