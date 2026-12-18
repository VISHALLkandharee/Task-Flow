// Invite tokens are 32 random bytes, hex-encoded (see invite.controller.ts).
const INVITE_TOKEN_PATTERN = /^[a-f0-9]{64}$/i;

/**
 * The invite token carried on /login?inviteToken=... or /register?inviteToken=...
 * by the invite page. Read at call time (not via useSearchParams) so the auth
 * pages don't need a Suspense boundary.
 */
export function getPendingInviteToken(): string | null {
  if (typeof window === 'undefined') return null;
  const token = new URLSearchParams(window.location.search).get('inviteToken');
  return token && INVITE_TOKEN_PATTERN.test(token) ? token : null;
}

/** Where to send the user after signing in: back to their invite, or the default. */
export function postAuthRedirect(defaultPath: string): string {
  const token = getPendingInviteToken();
  return token ? `/invite/${token}` : defaultPath;
}
