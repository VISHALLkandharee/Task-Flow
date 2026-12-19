import { prisma } from './prisma';
import ApiError from './ApiError';

// ─────────────────────────────────────────
// Tenant access checks shared by controllers.
// Every read or write of workspace data must pass through one of these.
// ─────────────────────────────────────────

/** Throws 403 unless the user belongs to the workspace. */
export async function requireMember(userId: string, workspaceId: string) {
  const member = await prisma.member.findUnique({
    where: { userId_workspaceId: { userId, workspaceId } },
  });
  if (!member) throw new ApiError('Access denied', 403);
  return member;
}

/** Throws 404 for a missing or deleted project, 403 for a non-member. */
export async function requireProjectAccess(userId: string, projectId: string) {
  const project = await prisma.project.findUnique({
    where: { id: projectId, deletedAt: null },
    include: { workspace: true },
  });
  if (!project) throw new ApiError('Project not found', 404);

  const member = await requireMember(userId, project.workspaceId);
  return { project, member };
}

/** Throws 404 for a missing or deleted task (or project), 403 for a non-member. */
export async function requireTaskAccess(userId: string, taskId: string) {
  const task = await prisma.task.findUnique({
    where: { id: taskId, deletedAt: null },
  });
  if (!task) throw new ApiError('Task not found', 404);

  const { project, member } = await requireProjectAccess(userId, task.projectId);
  return { task, project, member };
}

/** Throws 400 unless the user is a member of the workspace (used for assignees). */
export async function requireAssignableUser(assigneeId: string, workspaceId: string) {
  const member = await prisma.member.findUnique({
    where: { userId_workspaceId: { userId: assigneeId, workspaceId } },
  });
  if (!member) {
    throw new ApiError('Assignee must be a member of this workspace', 400);
  }
}
