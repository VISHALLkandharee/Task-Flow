import { Request, Response } from 'express';
import crypto from 'crypto';
import { prisma } from '../lib/prisma';
import ApiError from '../lib/ApiError';
import { asyncHandler } from '../lib/asyncHandler';
import { sendInviteEmail } from '../jobs/emailQueue';
import { logger } from '../lib/logger';
import { FREE_MEMBER_LIMIT } from '../lib/plans';
import { z } from 'zod';

const InviteSchema = z.object({
  email: z.string().email('Invalid email'),
  workspaceId: z.string().min(1),
  role: z.enum(['ADMIN', 'MEMBER']).optional(),
});

// ─────────────────────────────────────────
// POST /invites — send an invite
// ─────────────────────────────────────────
export const sendInvite = asyncHandler(
  async (req: Request, res: Response) => {
    const userId = req.user!.userId;

    // Validate input
    const result = InviteSchema.safeParse(req.body);
    if (!result.success) {
      throw new ApiError(result.error.issues[0].message, 400);
    }

    const { email, workspaceId, role } = result.data;

    // Check current user's role — only OWNER/ADMIN can invite
    const currentMember = await prisma.member.findUnique({
      where: {
        userId_workspaceId: { userId, workspaceId },
      },
      include: {
        workspace: true,
        user: true,
      },
    });

    if (!currentMember) {
      throw new ApiError('Access denied', 403);
    }

    if (!['OWNER', 'ADMIN'].includes(currentMember.role)) {
      throw new ApiError('Only owners and admins can invite members', 403);
    }

    // Check free plan member limit
    const workspace = await prisma.workspace.findUnique({
      where: { id: workspaceId },
      include: {
        _count: { select: { members: true } },
      },
    });

    if (workspace?.plan === 'FREE' && (workspace._count.members || 0) >= FREE_MEMBER_LIMIT) {
      throw new ApiError(
        `Free plan is limited to ${FREE_MEMBER_LIMIT} members. Upgrade to Pro for unlimited members.`,
        403,
      );
    }

    // Check if user is already a member
    const existingUser = await prisma.user.findUnique({
      where: { email },
    });

    if (existingUser) {
      const alreadyMember = await prisma.member.findUnique({
        where: {
          userId_workspaceId: {
            userId: existingUser.id,
            workspaceId,
          },
        },
      });
      if (alreadyMember) {
        throw new ApiError('User is already a member', 409);
      }
    }

    // Check for existing pending invite
    const existingInvite = await prisma.invite.findFirst({
      where: {
        email,
        workspaceId,
        status: 'PENDING',
        expiresAt: { gt: new Date() },
      },
    });

    // Generate secure token and expiry (24 hours)
    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

    let invite;
    if (existingInvite) {
      // Re-issue / refresh existing invite so owner can re-invite without 409 error
      invite = await prisma.invite.update({
        where: { id: existingInvite.id },
        data: {
          token,
          expiresAt,
          role: role || existingInvite.role,
        },
      });
    } else {
      // Create new invite in DB
      invite = await prisma.invite.create({
        data: {
          email,
          token,
          role: role || 'MEMBER',
          status: 'PENDING',
          expiresAt,
          workspaceId,
          invitedById: userId,
        },
      });
    }

    const inviteUrl = `${process.env.CLIENT_URL || 'http://localhost:3000'}/invite/${token}`;

    // Send email via Resend
    const emailResult = await sendInviteEmail({
      to: email,
      inviterName: currentMember.user.name,
      workspaceName: currentMember.workspace.name,
      inviteToken: token,
    });

    const isSandboxLimitation =
      !emailResult.success &&
      (emailResult.error?.includes('testing emails to your own email address') ||
        emailResult.error?.includes('verify a domain') ||
        emailResult.error?.includes('domain at resend.com'));

    const message = emailResult.success
      ? `Invitation email successfully sent to ${email}`
      : isSandboxLimitation
        ? `Invite created for ${email}. (Resend test mode limits emails to the verified owner. Direct join link generated below.)`
        : `Invite created for ${email}. You can share the link directly: ${inviteUrl}`;

    res.status(201).json({
      success: true,
      emailSent: emailResult.success,
      emailError: emailResult.error || null,
      isSandboxLimitation: !!isSandboxLimitation,
      message,
      invite: {
        id: invite.id,
        email: invite.email,
        role: invite.role,
        expiresAt: invite.expiresAt,
        token: invite.token,
      },
      inviteUrl,
    });
  }
);

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// GET /invites/:token â€” get invite details
// (used on the accept invite page)
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
export const getInvite = asyncHandler(
  async (req: Request, res: Response) => {
    const token = req.params.token as string;

    const invite = await prisma.invite.findUnique({
      where: { token },
      include: {
        workspace: {
          select: { id: true, name: true, slug: true },
        },
        invitedBy: {
          select: { name: true, email: true },
        },
      },
    });

    if (!invite) throw new ApiError('Invite not found', 404);

    if (invite.status !== 'PENDING') {
      throw new ApiError('This invite has already been used', 400);
    }

    if (invite.expiresAt < new Date()) {
      // Mark as expired
      await prisma.invite.update({
        where: { token },
        data: { status: 'EXPIRED' },
      });
      throw new ApiError('This invite has expired', 400);
    }

    res.json({ invite });
  }
);

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// POST /invites/:token/accept â€” accept invite
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
export const acceptInvite = asyncHandler(
  async (req: Request, res: Response) => {
    const userId = req.user!.userId;
    const token = req.params.token as string;

    const invite = await prisma.invite.findUnique({
      where: { token },
      include: { workspace: true },
    });

    if (!invite) throw new ApiError('Invite not found', 404);
    if (invite.status !== 'PENDING') {
      throw new ApiError('Invite already used', 400);
    }
    if (invite.expiresAt < new Date()) {
      throw new ApiError('Invite has expired', 400);
    }

    // Check user not already a member
    const alreadyMember = await prisma.member.findUnique({
      where: {
        userId_workspaceId: {
          userId,
          workspaceId: invite.workspaceId,
        },
      },
    });

    if (alreadyMember) {
      throw new ApiError('You are already a member of this workspace', 409);
    }

    // One transaction, holding a lock on the workspace row: check the member
    // limit, claim the invite (only if still pending), then add the member.
    // This stops concurrent accepts from exceeding the limit or reusing an invite.
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "workspaces" WHERE id = ${invite.workspaceId} FOR UPDATE`;

      const memberCount = await tx.member.count({
        where: { workspaceId: invite.workspaceId },
      });
      if (invite.workspace.plan === 'FREE' && memberCount >= FREE_MEMBER_LIMIT) {
        throw new ApiError('This workspace has reached its member limit on the Free plan.', 403);
      }

      const claimed = await tx.invite.updateMany({
        where: { id: invite.id, status: 'PENDING', expiresAt: { gt: new Date() } },
        data: { status: 'ACCEPTED' },
      });
      if (claimed.count !== 1) {
        throw new ApiError('Invite already used', 400);
      }

      await tx.member.create({
        data: {
          userId,
          workspaceId: invite.workspaceId,
          role: invite.role,
        },
      });
    });

    res.json({
      message: `Successfully joined ${invite.workspace.name}!`,
      workspace: {
        id: invite.workspace.id,
        name: invite.workspace.name,
        slug: invite.workspace.slug,
      },
    });
  }
);

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// GET /invites?workspaceId=xxx
// List all invites for a workspace
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
export const getWorkspaceInvites = asyncHandler(
  async (req: Request, res: Response) => {
    const userId = req.user!.userId;
    const workspaceId = req.query.workspaceId as string;

    if (!workspaceId) throw new ApiError('workspaceId required', 400);

    // Verify member
    const member = await prisma.member.findUnique({
      where: {
        userId_workspaceId: { userId, workspaceId },
      },
    });
    if (!member) throw new ApiError('Access denied', 403);

    const invites = await prisma.invite.findMany({
      where: { workspaceId, status: 'PENDING' },
      include: {
        invitedBy: { select: { name: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json({ invites });
  }
);

// ─────────────────────────────────────────
// DELETE /invites/:id — revoke/cancel invite
// ─────────────────────────────────────────
export const revokeInvite = asyncHandler(
  async (req: Request, res: Response) => {
    const userId = req.user!.userId;
    const inviteId = req.params.id as string;

    const invite = await prisma.invite.findUnique({
      where: { id: inviteId },
    });
    if (!invite) throw new ApiError('Invite not found', 404);

    const requester = await prisma.member.findUnique({
      where: {
        userId_workspaceId: { userId, workspaceId: invite.workspaceId },
      },
    });

    if (!requester || !['OWNER', 'ADMIN'].includes(requester.role)) {
      throw new ApiError('Only workspace owners or admins can revoke invites', 403);
    }

    await prisma.invite.delete({
      where: { id: inviteId },
    });

    res.json({ message: 'Invite revoked successfully' });
  }
);
