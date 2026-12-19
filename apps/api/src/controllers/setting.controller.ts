import { Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import ApiError from '../lib/ApiError';
import { asyncHandler } from '../lib/asyncHandler';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { stripe } from '../lib/stripe';
import { logger } from '../lib/logger';
import { generateUniqueSlug } from '../lib/slug';
import { issueSession } from '../lib/jwt';
import { verifyGoogleIdToken } from '../lib/google';

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// Validation Schemas
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
const UpdateProfileSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters').max(50),
  email: z.string().email('Invalid email address').toLowerCase(),
});

// Proof of identity is either the current password or a fresh Google sign-in
// (googleCredential: a Google ID token). Google-only accounts have no password,
// and older ones have a random one nobody knows, so they use Google.
const ChangePasswordSchema = z.object({
  currentPassword: z.string().optional(),
  googleCredential: z.string().optional(),
  newPassword: z.string()
    .min(8, 'Password must be at least 8 characters')
    .regex(/[A-Z]/, 'Must contain at least one uppercase letter')
    .regex(/[0-9]/, 'Must contain at least one number'),
  confirmPassword: z.string(),
}).refine(
  (data) => data.newPassword === data.confirmPassword,
  {
    message: "Passwords don't match",
    path: ['confirmPassword'],
  }
);

const UpdateWorkspaceSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters').max(50),
  workspaceId: z.string().min(1),
});

const DeleteWorkspaceSchema = z.object({
  workspaceId: z.string().min(1),
  confirmName: z.string().min(1),
});

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// PATCH /settings/profile
// Update name and email
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
export const updateProfile = asyncHandler(
  async (req: Request, res: Response) => {
    const userId = req.user!.userId;

    const result = UpdateProfileSchema.safeParse(req.body);
    if (!result.success) {
      throw new ApiError(result.error.issues[0].message, 400);
    }

    const { name, email } = result.data;

    // Check email not taken by another user
    if (email) {
      const existing = await prisma.user.findUnique({
        where: { email },
      });
      if (existing && existing.id !== userId) {
        throw new ApiError('Email already in use', 409);
      }
    }

    const user = await prisma.user.update({
      where: { id: userId },
      data: { name, email },
      select: {
        id: true,
        name: true,
        email: true,
        avatarUrl: true,
      },
    });

    res.json({
      message: 'Profile updated successfully',
      user,
    });
  }
);

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// PATCH /settings/password
// Change password
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
export const changePassword = asyncHandler(
  async (req: Request, res: Response) => {
    const userId = req.user!.userId;

    const result = ChangePasswordSchema.safeParse(req.body);
    if (!result.success) {
      throw new ApiError(result.error.issues[0].message, 400);
    }

    const { currentPassword, googleCredential, newPassword } = result.data;

    // Get user with password
    const user = await prisma.user.findUnique({
      where: { id: userId },
    });
    if (!user) throw new ApiError('User not found', 404);

    // Re-authenticate before changing credentials, so a stolen session alone
    // can't set or change the password
    if (googleCredential) {
      const google = await verifyGoogleIdToken(googleCredential);
      if (google.email !== user.email.toLowerCase()) {
        throw new ApiError('That Google account does not match your account email', 400);
      }
    } else if (user.password) {
      if (!currentPassword) {
        throw new ApiError('Current password is required', 400);
      }
      const isValid = await bcrypt.compare(currentPassword, user.password);
      if (!isValid) {
        throw new ApiError('Current password is incorrect', 400);
      }
    } else {
      throw new ApiError('Confirm with Google to set a password for this account', 400);
    }

    // Hash new password
    const hashed = await bcrypt.hash(newPassword, 12);

    // Bumping tokenVersion signs out every other device; this one gets a
    // fresh session below so the user stays logged in here.
    const updated = await prisma.user.update({
      where: { id: userId },
      data: { password: hashed, tokenVersion: { increment: 1 } },
      select: { id: true, email: true, tokenVersion: true },
    });
    issueSession(res, updated);

    res.json({
      message: user.password
        ? 'Password changed. Other devices have been signed out.'
        : 'Password set. You can now also log in with your email and password.',
    });
  }
);

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// PATCH /settings/workspace
// Update workspace name
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
export const updateWorkspace = asyncHandler(
  async (req: Request, res: Response) => {
    const userId = req.user!.userId;

    const result = UpdateWorkspaceSchema.safeParse(req.body);
    if (!result.success) {
      throw new ApiError(result.error.issues[0].message, 400);
    }

    const { name, workspaceId } = result.data;

    // Verify user is OWNER
    const member = await prisma.member.findUnique({
      where: {
        userId_workspaceId: { userId, workspaceId },
      },
    });

    if (!member) throw new ApiError('Access denied', 403);
    if (member.role !== 'OWNER') {
      throw new ApiError('Only owners can update workspace settings', 403);
    }

    // New slug, unique across workspaces (keeping our own current slug is fine)
    const slug = await generateUniqueSlug(name, workspaceId);

    const workspace = await prisma.workspace.update({
      where: { id: workspaceId },
      data: { name, slug },
      select: {
        id: true,
        name: true,
        slug: true,
        plan: true,
      },
    });

    res.json({
      message: 'Workspace updated successfully',
      workspace,
    });
  }
);

// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// DELETE /settings/workspace
// Delete workspace â€” owner only
// â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
export const deleteWorkspace = asyncHandler(
  async (req: Request, res: Response) => {
    const userId = req.user!.userId;

    const result = DeleteWorkspaceSchema.safeParse(req.body);
    if (!result.success) {
      throw new ApiError(result.error.issues[0].message, 400);
    }

    const { workspaceId, confirmName } = result.data;

    // Verify user is OWNER
    const member = await prisma.member.findUnique({
      where: {
        userId_workspaceId: { userId, workspaceId },
      },
      include: { workspace: true },
    });

    if (!member) throw new ApiError('Access denied', 403);
    if (member.role !== 'OWNER') {
      throw new ApiError('Only owners can delete workspaces', 403);
    }

    // Verify confirmation name matches
    if (confirmName !== member.workspace.name) {
      throw new ApiError('Workspace name does not match', 400);
    }

    // 1. Cancel Stripe subscription if it exists to stop billing immediately
    if (member.workspace.stripeSubscriptionId) {
      try {
        const sub = await stripe.subscriptions.retrieve(member.workspace.stripeSubscriptionId);
        if (sub.status !== 'canceled') {
          await stripe.subscriptions.cancel(member.workspace.stripeSubscriptionId);
        }
      } catch (err: any) {
        // Only ignore 404s (subscription already gone). For any other error, block deletion
        // so we don't orphan an active subscription!
        if (err.statusCode !== 404) {
          logger.error({ err: err.message, workspaceId }, 'Failed to cancel Stripe subscription during workspace deletion');
          throw new ApiError(
            'Failed to cancel billing subscription. Please try again later or contact support.',
            500
          );
        }
      }
    }

    // 2. Delete workspace from database â€” cascades to projects, tasks, members
    await prisma.workspace.delete({
      where: { id: workspaceId },
    });

    res.json({ message: 'Workspace deleted successfully' });
  }
);
