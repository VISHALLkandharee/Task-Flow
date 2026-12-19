import { Worker, Job } from 'bullmq';

// RESEND_API_KEY is unset in CI, in local dev without email, and on any
// deploy that forgets it. `new Resend()` throws without a key, so the email
// modules must not create the client when they load: that used to crash the
// whole API at startup. Load them only after removing the key.
delete process.env.RESEND_API_KEY;

const { getResend } = require('../lib/resend') as typeof import('../lib/resend');
const { sendInviteEmail } = require('../jobs/emailQueue') as typeof import('../jobs/emailQueue');
require('../jobs/emailWorker');

// The worker's job handler, captured before resetMocks clears the call log
const processEmailJob = (Worker as unknown as jest.Mock).mock.calls[0][1] as (
  job: Partial<Job>
) => Promise<void>;

describe('email without RESEND_API_KEY', () => {
  it('loads the email modules and reports email as not configured', () => {
    expect(getResend()).toBeNull();
  });

  it('reports the invite as not sent, so the inviter gets the share link', async () => {
    await expect(
      sendInviteEmail({
        to: 'new@example.com',
        inviterName: 'Ann',
        workspaceName: 'Acme',
        inviteToken: 'token-123',
      })
    ).resolves.toEqual({ success: false, error: 'Email is not configured' });
  });

  it('skips queued emails instead of failing (and retrying) the job', async () => {
    await expect(
      processEmailJob({ name: 'welcome-email', id: '1', data: { to: 'new@example.com', name: 'Ann' } })
    ).resolves.toBeUndefined();
  });
});

describe('email with RESEND_API_KEY', () => {
  it('creates the Resend client once, on first use', () => {
    process.env.RESEND_API_KEY = 're_test_123';
    try {
      jest.isolateModules(() => {
        const fresh = require('../lib/resend') as typeof import('../lib/resend');
        const client = fresh.getResend();
        expect(client).not.toBeNull();
        expect(fresh.getResend()).toBe(client);
      });
    } finally {
      delete process.env.RESEND_API_KEY;
    }
  });
});
