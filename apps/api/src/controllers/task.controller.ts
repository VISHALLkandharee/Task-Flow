import { Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import ApiError from '../lib/ApiError';
import { asyncHandler } from '../lib/asyncHandler';
import { notify } from '../lib/notify';
import { sendTaskAssignedEmail } from '../jobs/emailQueue';
import { logger } from '../lib/logger';
import {
  requireProjectAccess,
  requireTaskAccess,
  requireAssignableUser,
} from '../lib/access';
import { getTaskPermissions } from '../lib/taskPermissions';
import { z } from 'zod';

// ─────────────────────────────────────────
// Validation Schemas
// ─────────────────────────────────────────
const TaskStatusSchema = z.enum(['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE']);
const PrioritySchema = z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']);

const DateString = z
  .string()
  .refine((value) => !Number.isNaN(Date.parse(value)), 'Invalid due date');

// The create form sends "" for an empty field; treat it as "not set".
const CreateTaskSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(100),
  description: z.string().max(500).optional(),
  status: TaskStatusSchema.optional(),
  priority: PrioritySchema.optional(),
  dueDate: z.union([DateString, z.literal('')]).optional(),
  assigneeId: z.union([z.string().min(1), z.literal('')]).optional(),
  projectId: z.string().min(1, 'projectId is required'),
});

// On update: undefined = leave unchanged; null or "" = clear the field.
const UpdateTaskSchema = z.object({
  title: z.string().trim().min(1).max(100).optional(),
  description: z.string().max(500).nullable().optional(),
  status: TaskStatusSchema.optional(),
  priority: PrioritySchema.optional(),
  dueDate: z.union([DateString, z.literal(''), z.null()]).optional(),
  assigneeId: z.union([z.string().min(1), z.literal(''), z.null()]).optional(),
  position: z.number().optional(),
});

const MoveTaskSchema = z.object({
  status: TaskStatusSchema,
  position: z.number().optional(),
});

/** Fields an assignee (without edit rights) may change. */
const STATUS_FIELDS = new Set(['status', 'position']);

const taskInclude = {
  assignee: {
    select: { id: true, name: true, email: true, avatarUrl: true },
  },
  creator: {
    select: { id: true, name: true },
  },
} as const;

const parseOrThrow = <T>(schema: z.ZodType<T>, body: unknown): T => {
  const result = schema.safeParse(body);
  if (!result.success) {
    throw new ApiError(result.error.issues[0].message, 400);
  }
  return result.data;
};

/** Notifies the assignee in-app and by email. Never throws. */
async function notifyAssignment(params: {
  assignerId: string;
  task: {
    title: string;
    projectId: string;
    assignee: { id: string; name: string; email: string } | null;
  };
  projectName: string;
  workspaceName: string;
}) {
  const { assignerId, task, projectName, workspaceName } = params;
  if (!task.assignee) return;

  try {
    const assigner = await prisma.user.findUnique({
      where: { id: assignerId },
      select: { name: true },
    });
    const assignerName = assigner?.name || 'Someone';

    await notify({
      userId: task.assignee.id,
      message: `${assignerName} assigned you "${task.title}"`,
      link: `/projects/${task.projectId}`,
    });

    await sendTaskAssignedEmail({
      to: task.assignee.email,
      assigneeName: task.assignee.name,
      assignerName,
      taskTitle: task.title,
      projectName,
      workspaceName,
      taskUrl: `/projects/${task.projectId}`,
    });
  } catch (err: any) {
    logger.error({ err: err?.message, projectId: task.projectId }, 'Failed to send assignment notification');
  }
}

// Kept for any external imports of the old helper name.
export const verifyProjectAccess = requireProjectAccess;

// ─────────────────────────────────────────
// GET /tasks?projectId=xxx
// ─────────────────────────────────────────
export const getTasks = asyncHandler(
  async (req: Request, res: Response) => {
    const userId = req.user!.userId;
    const projectId = req.query.projectId;

    if (!projectId || typeof projectId !== 'string') {
      throw new ApiError('projectId is required', 400);
    }

    await requireProjectAccess(userId, projectId);

    const tasks = await prisma.task.findMany({
      where: {
        projectId,
        deletedAt: null,
      },
      include: taskInclude,
      orderBy: { position: 'asc' },
    });

    res.json({ tasks });
  }
);

// ─────────────────────────────────────────
// POST /tasks
// Any workspace member can create a task.
// ─────────────────────────────────────────
export const createTask = asyncHandler(
  async (req: Request, res: Response) => {
    const userId = req.user!.userId;
    const data = parseOrThrow(CreateTaskSchema, req.body);

    const { projectId, title, description, status, priority } = data;
    const dueDate = data.dueDate ? new Date(data.dueDate) : undefined;
    const assigneeId = data.assigneeId || undefined;

    const { project } = await requireProjectAccess(userId, projectId);

    if (assigneeId) {
      await requireAssignableUser(assigneeId, project.workspaceId);
    }

    // Place the new task at the bottom of its column
    const lastTask = await prisma.task.findFirst({
      where: {
        projectId,
        status: status || 'TODO',
        deletedAt: null,
      },
      orderBy: { position: 'desc' },
    });

    const position = lastTask ? lastTask.position + 1000 : 1000;

    const task = await prisma.task.create({
      data: {
        title,
        description,
        status: status || 'TODO',
        priority: priority || 'MEDIUM',
        position,
        dueDate,
        projectId,
        creatorId: userId,
        assigneeId,
      },
      include: taskInclude,
    });

    logger.info({ taskId: task.id, projectId }, 'Task created successfully');

    if (task.assigneeId && task.assigneeId !== userId) {
      await notifyAssignment({
        assignerId: userId,
        task,
        projectName: project.name,
        workspaceName: project.workspace.name,
      });
    }

    res.status(201).json({
      message: 'Task created successfully',
      task,
    });
  }
);

// ─────────────────────────────────────────
// PATCH /tasks/:id
// Creator / OWNER / ADMIN: any field.
// Assignee: status (and position) only.
// ─────────────────────────────────────────
export const updateTask = asyncHandler(
  async (req: Request, res: Response) => {
    const userId = req.user!.userId;
    const id = req.params.id as string;

    const { task, project, member } = await requireTaskAccess(userId, id);
    const data = parseOrThrow(UpdateTaskSchema, req.body);

    const changedFields = Object.entries(data)
      .filter(([, value]) => value !== undefined)
      .map(([key]) => key);

    const permissions = getTaskPermissions(task, userId, member.role);
    if (!permissions.canEdit) {
      if (!permissions.canChangeStatus) {
        throw new ApiError('You do not have permission to change this task', 403);
      }
      if (!changedFields.every((field) => STATUS_FIELDS.has(field))) {
        throw new ApiError(
          'Only the task creator or a workspace admin can edit task details. Assignees can update the status.',
          403
        );
      }
    }

    // Normalize "clear" values: "" and null both mean "remove"
    const dueDate =
      data.dueDate === undefined ? undefined : data.dueDate ? new Date(data.dueDate) : null;
    const assigneeId =
      data.assigneeId === undefined ? undefined : data.assigneeId || null;
    const description =
      data.description === undefined ? undefined : data.description || null;

    if (assigneeId) {
      await requireAssignableUser(assigneeId, project.workspaceId);
    }

    const updated = await prisma.task.update({
      where: { id },
      data: {
        title: data.title,
        description,
        status: data.status,
        priority: data.priority,
        position: data.position,
        dueDate,
        assigneeId,
      },
      include: taskInclude,
    });

    logger.info({ taskId: id, updates: changedFields }, 'Task updated successfully');

    if (assigneeId && assigneeId !== task.assigneeId && assigneeId !== userId) {
      await notifyAssignment({
        assignerId: userId,
        task: updated,
        projectName: project.name,
        workspaceName: project.workspace.name,
      });
    }

    res.json({ message: 'Task updated', task: updated });
  }
);

// ─────────────────────────────────────────
// PATCH /tasks/:id/move
// Move task to new column + reorder
// ─────────────────────────────────────────
export const moveTask = asyncHandler(
  async (req: Request, res: Response) => {
    const userId = req.user!.userId;
    const id = req.params.id as string;

    const { status, position } = parseOrThrow(MoveTaskSchema, req.body);
    const { task, member } = await requireTaskAccess(userId, id);

    if (!getTaskPermissions(task, userId, member.role).canChangeStatus) {
      throw new ApiError('Only the task creator, its assignee or a workspace admin can move this task', 403);
    }

    const updated = await prisma.task.update({
      where: { id },
      data: {
        status,
        position: position ?? task.position,
      },
    });

    logger.info({ taskId: id, status, position }, 'Task moved');
    res.json({ message: 'Task moved', task: updated });
  }
);

// ─────────────────────────────────────────
// DELETE /tasks/:id (soft delete)
// Creator / OWNER / ADMIN only.
// ─────────────────────────────────────────
export const deleteTask = asyncHandler(
  async (req: Request, res: Response) => {
    const userId = req.user!.userId;
    const id = req.params.id as string;

    const { task, member } = await requireTaskAccess(userId, id);

    if (!getTaskPermissions(task, userId, member.role).canDelete) {
      throw new ApiError('Only the task creator or a workspace admin can delete this task', 403);
    }

    await prisma.task.update({
      where: { id },
      data: { deletedAt: new Date() },
    });

    logger.info({ taskId: id }, 'Task deleted (soft-delete)');
    res.json({ message: 'Task deleted successfully' });
  }
);

// ─────────────────────────────────────────
// GET /tasks/my-tasks
// All tasks assigned to the current user, limited to live projects in
// workspaces the user still belongs to.
// ─────────────────────────────────────────
export const getMyTasks = asyncHandler(
  async (req: Request, res: Response) => {
    const userId = req.user!.userId;
    const workspaceId =
      typeof req.query.workspaceId === 'string' ? req.query.workspaceId : undefined;

    const tasks = await prisma.task.findMany({
      where: {
        assigneeId: userId,
        deletedAt: null,
        project: {
          deletedAt: null,
          ...(workspaceId ? { workspaceId } : {}),
          workspace: { members: { some: { userId } } },
        },
      },
      include: {
        project: {
          select: {
            id: true,
            name: true,
            color: true,
            workspace: {
              select: { name: true },
            },
          },
        },
        creator: {
          select: { id: true, name: true },
        },
      },
      orderBy: [
        { status: 'asc' },
        { dueDate: 'asc' },
        { createdAt: 'desc' },
      ],
    });

    // Group by status on server side
    const grouped = {
      TODO: tasks.filter((t) => t.status === 'TODO'),
      IN_PROGRESS: tasks.filter((t) => t.status === 'IN_PROGRESS'),
      IN_REVIEW: tasks.filter((t) => t.status === 'IN_REVIEW'),
      DONE: tasks.filter((t) => t.status === 'DONE'),
    };

    res.json({ tasks, grouped });
  }
);
