import { createServer } from 'node:http';
import { config } from './config/env';
import { closePool, pingDatabase } from './db/pool';
import { runMigrations } from './db/migrate';
import { logger } from './lib/logger';
import { createApp } from './app';
import { startSyncScheduler } from './services/sync-scheduler';
import { isGoogleConfigured } from './services/google-oauth';

async function bootstrap(): Promise<void> {
  logger.info('startup', {
    env: config.env,
    version: config.version,
    googleConfigured: isGoogleConfigured(),
    pollIntervalMs: config.gmail.pollIntervalMs,
  });

  if (!isGoogleConfigured()) {
    logger.warn('google_not_configured', {
      hint: 'Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REDIRECT_URI to enable Gmail sign-in.',
    });
  }

  await runMigrations();
  await pingDatabase();

  const app = createApp();
  const server = createServer(app);
  const stopScheduler = startSyncScheduler();

  server.listen(config.port, config.host, () => {
    logger.info('listening', { host: config.host, port: config.port, origin: config.appOrigin });
  });

  const shutdown = (signal: string) => {
    logger.info('shutdown_requested', { signal });
    void (async () => {
      await stopScheduler();
      server.close(() => {
        void closePool().finally(() => process.exit(0));
      });
    })();
    setTimeout(() => process.exit(1), 10_000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

bootstrap().catch((error: unknown) => {
  logger.error('startup_failed', { error });
  process.exit(1);
});
