import { Worker, Job } from 'bullmq';
import { Resend } from 'resend';
import { redis } from '../lib/redis';
import { logger } from '../lib/logger';
import {
  RenderedEmail,
  renderInviteEmail,
  renderWelcomeEmail,
  renderTaskAssignedEmail,
  renderTaskDueReminderEmail,
} from './emailTemplates';

const resend = new Resend(process.env.RESEND_API_KEY);
const FROM = process.env.EMAIL_FROM || 'TaskFlow <onboarding@resend.dev>';

// Job name -> template. Job data is the template input plus `to`.
const RENDERERS: Record<string, (data: any) => RenderedEmail> = {
  'invite-email': renderInviteEmail,
  'welcome-email': renderWelcomeEmail,
  'task-assigned-email': renderTaskAssignedEmail,
  'task-due-reminder-email': renderTaskDueReminderEmail,
};

// ─────────────────────────────────────────
// The Worker — processes jobs from the queue
// ─────────────────────────────────────────
export const emailWorker = new Worker(
  'emails',
  async (job: Job) => {
    logger.info({ jobName: job.name, jobId: job.id }, 'Processing email job');

    const render = RENDERERS[job.name];
    if (!render) {
      logger.warn({ jobName: job.name, jobId: job.id }, 'Unknown email job, skipping');
      return;
    }

    const { to } = job.data;
    const { subject, html } = render(job.data);
    const result = await resend.emails.send({ from: FROM, to, subject, html });

    if (result.error) {
      logger.error({ error: result.error, to, jobName: job.name }, 'Failed to deliver email');
      // Throwing lets BullMQ retry with backoff
      throw new Error(`Resend ${job.name} failed: ${result.error.message}`);
    }

    logger.info({ to, jobName: job.name }, 'Email sent successfully');
  },
  {
    connection: redis,
    concurrency: 2,
    stalledInterval: 300000,  // check stalled jobs every 5 mins
    maxStalledCount: 2,       // mark stalled after 2 checks
    drainDelay: 30,           // poll queue every 30s when idle (conserves Redis commands)
  }
);

// ─────────────────────────────────────────
// Worker event listeners — for logging
// ─────────────────────────────────────────
emailWorker.on('completed', (job) => {
  logger.info({ jobId: job.id, jobName: job.name }, 'Email worker job completed');
});

emailWorker.on('failed', (job, err) => {
  logger.error({ jobId: job?.id, jobName: job?.name, err: err.message }, 'Email worker job failed');
});
