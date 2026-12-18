// ─────────────────────────────────────────
// Startup environment check
// Fails fast on variables the API cannot run without, and warns about
// optional ones whose absence silently disables a feature.
// ─────────────────────────────────────────

const REQUIRED = ['DATABASE_URL', 'JWT_SECRET', 'JWT_REFRESH_SECRET'] as const;

const RECOMMENDED: Array<{ name: string; feature: string }> = [
  { name: 'CLIENT_URL', feature: 'CORS, cookies and links in emails (defaults to http://localhost:3000)' },
  { name: 'STRIPE_WEBHOOK_SECRET', feature: 'Stripe webhook verification' },
  { name: 'STRIPE_PRICE_ID', feature: 'Stripe checkout' },
  { name: 'RESEND_API_KEY', feature: 'transactional email' },
  { name: 'GOOGLE_CLIENT_ID', feature: 'Google sign-in' },
];

export interface EnvReport {
  missing: string[];
  warnings: string[];
}

export function checkEnv(env: NodeJS.ProcessEnv = process.env): EnvReport {
  const missing = REQUIRED.filter((name) => !env[name]?.trim());
  const warnings: string[] = [];

  for (const { name, feature } of RECOMMENDED) {
    if (!env[name]?.trim()) warnings.push(`${name} is not set: ${feature} will not work`);
  }

  if (!env.REDIS_URL && !env.REDIS_HOST) {
    warnings.push('Neither REDIS_URL nor REDIS_HOST is set: falling back to localhost:6379');
  }

  const { JWT_SECRET, JWT_REFRESH_SECRET } = env;
  if (JWT_SECRET && JWT_SECRET.length < 32) {
    warnings.push('JWT_SECRET is shorter than 32 characters');
  }
  if (JWT_REFRESH_SECRET && JWT_REFRESH_SECRET.length < 32) {
    warnings.push('JWT_REFRESH_SECRET is shorter than 32 characters');
  }
  if (JWT_SECRET && JWT_SECRET === JWT_REFRESH_SECRET) {
    warnings.push('JWT_SECRET and JWT_REFRESH_SECRET are identical: use two different secrets');
  }

  return { missing, warnings };
}
