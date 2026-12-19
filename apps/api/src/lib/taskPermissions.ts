import type { Role } from '@prisma/client';

interface TaskOwnership {
  creatorId: string;
  assigneeId: string | null;
}

/**
 * The task permission model:
 * - Workspace OWNER/ADMIN and the task's creator can edit every field and delete it.
 * - The assignee (if not one of the above) can only change its status/position.
 * - Any other member can view and comment, but not change it.
 */
export function getTaskPermissions(task: TaskOwnership, userId: string, role: Role) {
  const isPrivileged = role === 'OWNER' || role === 'ADMIN';
  const isCreator = task.creatorId === userId;
  const isAssignee = task.assigneeId === userId;
  const canEdit = isPrivileged || isCreator;

  return {
    canEdit,
    canDelete: canEdit,
    canChangeStatus: canEdit || isAssignee,
  };
}
