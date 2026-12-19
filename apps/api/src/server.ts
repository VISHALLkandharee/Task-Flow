import dotenv from 'dotenv';
dotenv.config();

import { checkEnv } from './lib/env';
import { logger } from './lib/logger';

// ─────────────────────────────────────────
// Fail fast on missing configuration, before anything connects
// ─────────────────────────────────────────
const envReport = checkEnv();
for (const warning of envReport.warnings) logger.warn(warning);
if (envReport.missing.length > 0) {
  logger.fatal({ missing: envReport.missing }, 'Missing required environment variables');
  process.exit(1);
}

import http from 'http';
import app from './app';
import { initSocket, closeSocket } from './lib/socket';
import { prisma } from './lib/prisma';
import { redis } from './lib/redis';
import { emailQueue } from './jobs/emailQueue';
import { emailWorker } from './jobs/emailWorker';
import { cronQueue } from './jobs/cronQueue';
import { cronWorker } from './jobs/cronWorker';

const PORT = process.env.PORT || 5000;
const SHUTDOWN_TIMEOUT_MS = 10_000;

// ─────────────────────────────────────────
// HTTP server shared by Express and Socket.io
// ─────────────────────────────────────────
const httpServer = http.createServer(app);
initSocket(httpServer);

httpServer.listen(PORT, () => {
  logger.info({ port: PORT }, `Server running on port ${PORT}`);
});

// ─────────────────────────────────────────
// Graceful shutdown: stop taking traffic, let in-flight jobs
// finish, then close every connection we opened.
// ─────────────────────────────────────────
let shuttingDown = false;

async function shutdown(reason: string, exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ reason }, 'Shutting down gracefully');

  const forceExit = setTimeout(() => {
    logger.error('Graceful shutdown timed out, forcing exit');
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);
  forceExit.unref();

  // Socket.io's close() also closes the HTTP server
  await closeSocket();

  const results = await Promise.allSettled([
    emailWorker.close(),
    cronWorker.close(),
    emailQueue.close(),
    cronQueue.close(),
  ]);
  for (const result of results) {
    if (result.status === 'rejected') {
      logger.error({ err: result.reason?.message }, 'Error while closing a job queue');
    }
  }

  await Promise.allSettled([prisma.$disconnect(), redis.quit()]);

  logger.info('Shutdown complete');
  process.exit(exitCode);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

// Log unhandled rejections instead of letting one bad promise crash every
// connected user; the error handler and job retries cover expected failures.
process.on('unhandledRejection', (reason: any) => {
  logger.error({ err: reason?.message ?? reason, stack: reason?.stack }, 'Unhandled promise rejection');
});

// After an uncaught exception the process state is unknown: shut down and let
// the platform restart us.
process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'Uncaught exception');
  void shutdown('uncaughtException', 1);
});
