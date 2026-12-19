import { OAuth2Client } from 'google-auth-library';
import ApiError from './ApiError';

const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

export interface VerifiedGoogleUser {
  email: string; // lower-cased
  name: string | undefined;
  picture: string | undefined;
}

/**
 * Verify a Google Sign-In ID token for this app and return the account's
 * verified email. Throws a 4xx ApiError for anything that isn't a valid token
 * with a Google-verified email: accounts are matched by email, so an
 * unverified one must never be trusted.
 */
export const verifyGoogleIdToken = async (idToken: string): Promise<VerifiedGoogleUser> => {
  if (!process.env.GOOGLE_CLIENT_ID) {
    throw new ApiError('Google authentication is not configured on the server', 500);
  }

  let payload;
  try {
    const ticket = await googleClient.verifyIdToken({
      idToken,
      audience: process.env.GOOGLE_CLIENT_ID,
    });
    payload = ticket.getPayload();
  } catch {
    throw new ApiError('Invalid or expired Google token', 401);
  }

  if (!payload || !payload.email) {
    throw new ApiError('Unable to extract Google user information', 400);
  }

  if (payload.email_verified !== true) {
    throw new ApiError('Your Google account email is not verified', 401);
  }

  return {
    email: payload.email.toLowerCase(),
    name: payload.name,
    picture: payload.picture,
  };
};
