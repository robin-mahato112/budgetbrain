import { purgeExpiredPreviews } from './controllers/documentController.js';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { logger } from './lib/logger.js';
import { connectDatabase, disconnectDatabase } from './lib/prisma.js';

const start = async () => {
  await connectDatabase();
  const expirePreviews = () => purgeExpiredPreviews().catch(() => logger.warn('Failed to expire document previews'));
  await expirePreviews();
  setInterval(expirePreviews, 60 * 60 * 1000).unref();
  const server = createApp().listen(env.PORT, () => {
    logger.info({ port: env.PORT }, 'BudgetBrain API started');
  });

  const shutdown = async (signal) => {
    logger.info({ signal }, 'shutting down');
    server.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
};

start().catch((error) => {
  logger.fatal({ err: error }, 'failed to start API');
  process.exit(1);
});
