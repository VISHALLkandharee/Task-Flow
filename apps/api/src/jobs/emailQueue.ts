import { Queue } from 'bullmq';
import { redis } from '../lib/redis';
import { logger } from '../lib/logger';
import { getResend, EMAIL_FROM } from '../lib/resend';
import {
  renderInviteEmail,
  renderWelcomeEmail,
  InviteEmailInput,
  WelcomeEmailInput,
  TaskAssignedEmailInput,
  TaskDueReminderEmailInput,
} from './emailTemplates';

// ─────────────────────────────────────────
// Types for our email jobs
// ─────────────────────────────────────────
type InviteEmailData = InviteEmailInput & { to: string };
type WelcomeEmailData = WelcomeEmailInput & { to: string };
export type TaskAssignedEmailData = TaskAssignedEmailInput & { to: string };
export type TaskDueReminderEmailData = TaskDueReminderEmailInput & { to: string };

// ─────────────────────────────────────────
// Create the Queue
// Think of this as the "inbox" for email jobs
// ─────────────────────────────────────────
export const emailQueue = new Queue('emails', {
  connection: redis,
  defaultJobOptions: {
    attempts: 3,           // retry 3 times if it fails
    backoff: {
      type: 'exponential', // wait longer between each retry
      delay: 2000,         // start with 2 seconds
    },
    removeOnComplete: 100, // keep last 100 completed jobs
    removeOnFail: 50,      // keep last 50 failed jobs
  },
});

// ─────────────────────────────────────────
// Invite email: sent directly (not queued) so the caller can tell the
// inviter whether delivery worked and fall back to a share link if not.
// ─────────────────────────────────────────
export const sendInviteEmail = async (
  data: InviteEmailData
): Promise<{ success: boolean; error?: string }> => {
  const resend = getResend();
  if (!resend) {
    return { success: false, error: 'Email is not configured' };
  }

  try {
    const { subject, html } = renderInviteEmail(data);
    const result = await resend.emails.send({ from: EMAIL_FROM, to: data.to, subject, html });

    if (result.error) {
      logger.warn({ error: result.error, to: data.to }, 'Resend returned error for invite email');
      return { success: false, error: result.error.message };
    }

    logger.info({ to: data.to, id: result.data?.id }, 'Invite email sent successfully via Resend');
    return { success: true };
  } catch (err: any) {
    logger.error({ err: err.message, to: data.to }, 'Direct invite email delivery failed');
    return { success: false, error: err.message };
  }
};

// ─────────────────────────────────────────
// Queued emails, with a direct-send fallback for the welcome email
// if Redis is down or at its quota limit
// ─────────────────────────────────────────
export const sendWelcomeEmail = async (data: WelcomeEmailData) => {
  try {
    await emailQueue.add('welcome-email', data);
    logger.info({ to: data.to }, 'Welcome email job queued');
  } catch (err: any) {
    const resend = getResend();
    if (!resend) {
      logger.warn({ err: err.message, to: data.to }, 'Redis queue error and email not configured — welcome email skipped');
      return;
    }

    logger.warn({ err: err.message, to: data.to }, 'Redis queue error — sending welcome email directly via Resend');
    try {
      const { subject, html } = renderWelcomeEmail(data);
      await resend.emails.send({ from: EMAIL_FROM, to: data.to, subject, html });
    } catch (sendErr: any) {
      logger.error({ err: sendErr.message, to: data.to }, 'Direct welcome email delivery failed');
    }
  }
};

export const sendTaskAssignedEmail = async (data: TaskAssignedEmailData) => {
  try {
    await emailQueue.add('task-assigned-email', data);
    logger.info({ to: data.to, taskTitle: data.taskTitle }, 'Task assigned email job queued');
  } catch (err: any) {
    logger.warn({ err: err.message, to: data.to }, 'Redis queue error — task assigned email skipped');
  }
};

export const sendTaskDueReminderEmail = async (data: TaskDueReminderEmailData) => {
  try {
    await emailQueue.add('task-due-reminder-email', data);
    logger.info({ to: data.to, taskTitle: data.taskTitle }, 'Due reminder email job queued');
  } catch (err: any) {
    logger.warn({ err: err.message, to: data.to }, 'Redis queue error — skipping due reminder');
  }
};
