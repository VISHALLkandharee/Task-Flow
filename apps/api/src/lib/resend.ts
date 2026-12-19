import { Resend } from 'resend';
import { logger } from './logger';

export const EMAIL_FROM = process.env.EMAIL_FROM || 'TaskFlow <onboarding@resend.dev>';

let client: Resend | null | undefined;

// The Resend client is created on first use, not when this module loads:
// `new Resend()` throws without an API key, which would crash the whole API
// at startup on any deploy (or CI run) where RESEND_API_KEY isn't set.
// Without a key this returns null and callers skip sending.
export const getResend = (): Resend | null => {
  if (client === undefined) {
    const apiKey = process.env.RESEND_API_KEY;
    client = apiKey ? new Resend(apiKey) : null;
    if (!client) logger.warn('RESEND_API_KEY is not set; emails will not be sent');
  }
  return client;
};
