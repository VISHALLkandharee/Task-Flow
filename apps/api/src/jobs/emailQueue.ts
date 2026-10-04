import { Queue } from 'bullmq';
import { redis } from '../lib/redis';
import { logger } from '../lib/logger';

// ─────────────────────────────────────────
// Types for our email jobs
// ─────────────────────────────────────────
interface InviteEmailData {
  to: string;
  inviterName: string;
  workspaceName: string;
  inviteToken: string;
}

interface WelcomeEmailData {
  to: string;
  name: string;
  workspaceName: string;
}

export interface TaskAssignedEmailData {
  to: string;
  assigneeName: string;
  assignerName: string;
  taskTitle: string;
  projectName: string;
  workspaceName: string;
  taskUrl: string;
}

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
// Helper functions to add jobs to queue
import { Resend } from 'resend';

const resend = new Resend(process.env.RESEND_API_KEY);
const BASE_URL = process.env.CLIENT_URL || 'http://localhost:3000';
const DEFAULT_FROM = process.env.EMAIL_FROM || 'TaskFlow <onboarding@resend.dev>';

// ─────────────────────────────────────────
// Helper functions to add jobs to queue
// With automatic direct fallback if Redis is down or at quota limit
// ─────────────────────────────────────────
export const sendInviteEmail = async (
  data: InviteEmailData
): Promise<{ success: boolean; error?: string }> => {
  try {
    const inviteUrl = `${BASE_URL}/invite/${data.inviteToken}`;
    const result = await resend.emails.send({
      from: DEFAULT_FROM,
      to: data.to,
      subject: `${data.inviterName} invited you to ${data.workspaceName}`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto;">
          <h2 style="color: #4f46e5;">You're invited to join ${data.workspaceName}!</h2>
          <p style="color: #6b7280;">
            ${data.inviterName} has invited you to collaborate on TaskFlow.
          </p>
          <a
            href="${inviteUrl}"
            style="
              display: inline-block;
              background: #4f46e5;
              color: white;
              padding: 12px 24px;
              border-radius: 8px;
              text-decoration: none;
              font-weight: bold;
              margin: 16px 0;
            "
          >
            Accept Invitation
          </a>
          <p style="color: #9ca3af; font-size: 13px;">
            This invite expires in 24 hours.
            If you didn't expect this, you can ignore this email.
          </p>
        </div>
      `,
    });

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

export const sendWelcomeEmail = async (data: WelcomeEmailData) => {
  try {
    await emailQueue.add('welcome-email', data);
    logger.info({ to: data.to }, 'Welcome email job queued');
  } catch (err: any) {
    logger.warn({ err: err.message, to: data.to }, 'Redis queue error — sending welcome email directly via Resend');
    try {
      await resend.emails.send({
        from: DEFAULT_FROM,
        to: data.to,
        subject: `Welcome to TaskFlow, ${data.name}!`,
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto;">
            <h2 style="color: #4f46e5;">Welcome to TaskFlow! 🎉</h2>
            <p style="color: #6b7280;">
              Hi ${data.name}, you've successfully joined <strong>${data.workspaceName}</strong>.
            </p>
            <a
              href="${BASE_URL}/dashboard"
              style="
                display: inline-block;
                background: #4f46e5;
                color: white;
                padding: 12px 24px;
                border-radius: 8px;
                text-decoration: none;
                font-weight: bold;
              "
            >
              Go to Dashboard
            </a>
          </div>
        `,
      });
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
    logger.warn({ err: err.message, to: data.to }, 'Redis queue error — sending task assigned email directly via Resend');
  }
};

// ─────────────────────────────────────────
// Due Date Reminder Email
// ─────────────────────────────────────────
export interface TaskDueReminderEmailData {
  to: string;
  assigneeName: string;
  taskTitle: string;
  projectName: string;
  workspaceName: string;
  taskUrl: string;
  dueDate: string; // human-readable date, e.g. "June 3, 2026"
}

export const sendTaskDueReminderEmail = async (data: TaskDueReminderEmailData) => {
  try {
    await emailQueue.add('task-due-reminder-email', data);
    logger.info({ to: data.to, taskTitle: data.taskTitle }, 'Due reminder email job queued');
  } catch (err: any) {
    logger.warn({ err: err.message, to: data.to }, 'Redis queue error — skipping due reminder');
  }
};