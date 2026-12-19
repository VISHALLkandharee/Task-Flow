import dotenv from 'dotenv';
dotenv.config();

import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { handleWebhook } from './controllers/billing.controller';

import authRoutes from './routes/auth.routes';
import workspaceRoutes from './routes/workspace.routes';
import projectRoutes from './routes/project.route';
import taskRoutes from './routes/task.route';
import inviteRoutes from './routes/invite.routes';
import memberRoutes from './routes/member.routes';
import billingRoutes from './routes/billing.routes';
import notificationRoutes from './routes/notification.routes';
import settingsRoutes from './routes/setting.routes';
import commentRoutes from './routes/comment.routes';
import healthRoutes from './routes/health.routes';
import { rateLimiter } from './middlewares/Rate_Limiter';
import ErrorHandlerMiddleware, { notFoundHandler } from './middlewares/Error_Handler';

// Background workers (email, cron) are started by server.ts, not here,
// so importing the app (e.g. in tests) never opens queue connections.

/**
 * How many reverse proxies sit in front of the API. Express uses this to pick
 * the real client IP out of X-Forwarded-For for `req.ip` (used by rate limiting).
 * Defaults to 1 in production (Railway's edge proxy) and off elsewhere.
 * Override with TRUST_PROXY=<number> | true | false | <comma-separated subnets>.
 */
export const resolveTrustProxy = (
  value = process.env.TRUST_PROXY,
  nodeEnv = process.env.NODE_ENV
): boolean | number | string => {
  if (value === undefined || value.trim() === '') return nodeEnv === 'production' ? 1 : false;
  if (value === 'true') return true;
  if (value === 'false') return false;
  const hops = Number(value);
  if (Number.isInteger(hops) && hops >= 0) return hops;
  return value;
};

const app = express();

app.set('trust proxy', resolveTrustProxy());
app.use(helmet());
app.use(
  cors({
    origin: process.env.CLIENT_URL || 'http://localhost:3000',
    credentials: true,
  })
);

// ⚠️ WEBHOOK — must be app.post() not app.use()
// raw body middleware + handler together
app.post(
  '/api/v1/billing/webhook',
  express.raw({ type: 'application/json' }),
  handleWebhook
);

// Body parsers for everything else
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Health check endpoints (exempt from rate limiting and logging overhead)
app.use('/health', healthRoutes);
app.use('/api/v1/health', healthRoutes);

// Rate limiting for everything below (webhook and health checks are above, so exempt).
// The limiter skips itself in the test environment.
app.use(rateLimiter);

app.get('/', (_req, res) => {
  res.json({ message: 'TaskFlow API is running!', docs: '/api/v1' });
});

// API Routes
app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/workspaces', workspaceRoutes);
app.use('/api/v1/projects', projectRoutes);
app.use('/api/v1/tasks', taskRoutes);
app.use('/api/v1/invites', inviteRoutes);
app.use('/api/v1/members', memberRoutes);
app.use('/api/v1/billing', billingRoutes);
app.use('/api/v1/notifications', notificationRoutes);
app.use('/api/v1/settings', settingsRoutes);
app.use('/api/v1/comments', commentRoutes);

// Unmatched routes -> JSON 404, then the centralized error handler
app.use(notFoundHandler);
app.use(ErrorHandlerMiddleware);

export default app;