import type { Task } from '@/lib/api/tasks';

export type WorkspaceRole = 'OWNER' | 'ADMIN' | 'MEMBER';

export interface TaskPermissions {
  canEdit: boolean;
  canDelete: boolean;
  canChangeStatus: boolean;
}

/**
 * Mirrors the API's task permission model (apps/api/src/lib/taskPermissions.ts).
 * The API is the source of truth; this only decides what the UI offers.
 * - Workspace OWNER/ADMIN and the task's creator: edit everything, delete.
 * - The assignee: change status only.
 * - Everyone else: view and comment.
 */
export function getTaskPermissions(
  task: Pick<Task, 'assigneeId' | 'creator'> & { creatorId?: string },
  userId: string | undefined,
  role: WorkspaceRole | undefined
): TaskPermissions {
  if (!userId) return { canEdit: false, canDelete: false, canChangeStatus: false };

  const creatorId = task.creatorId ?? task.creator?.id;
  const isPrivileged = role === 'OWNER' || role === 'ADMIN';
  const isCreator = creatorId === userId;
  const isAssignee = task.assigneeId === userId;
  const canEdit = isPrivileged || isCreator;

  return {
    canEdit,
    canDelete: canEdit,
    canChangeStatus: canEdit || isAssignee,
  };
}
