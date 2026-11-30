import { createApp } from './app';
import { loadConfig } from './config';
import { defaultClock, defaultNewId } from './context';
import type { AppContext } from './context';
import { createDb, waitForDb } from './db/client';
import { seedIfEmpty } from './db/seed';
import { EventBus } from './events/bus';
import { createAiRuntime } from './modules/ai/adapters';
import { probeSelfHosted } from './modules/ai/probe';
import { seedAi } from './modules/ai/registry';
import { createLogger, createMetrics } from './observability';

/**
 * Startup order (spec section 14): wait for the database, migrate, seed if empty, seed
 * the model registry, probe self-hosted AI services, then listen.
 */
async function main(): Promise<void> {
  const config = loadConfig();
  const logger = createLogger(config.LOG_LEVEL);
  const handle = await createDb(config.DATABASE_URL);
  const ctx: AppContext = {
    config,
    db: handle.db,
    bus: new EventBus((err, event) => logger.error({ err, event }, 'event handler failed')),
    logger,
    metrics: createMetrics(),
    ai: createAiRuntime(),
    now: defaultClock,
    newId: defaultNewId,
  };

  await waitForDb(handle, {
    onRetry: (n) => logger.warn({ attempt: n }, 'waiting for the database'),
  });
  await handle.migrate();
  if (await seedIfEmpty(ctx)) logger.info('seeded demo data');
  await seedAi(ctx);
  await probeSelfHosted(ctx);

  const server = createApp(ctx, handle).listen(config.PORT, () => {
    logger.info({ port: config.PORT }, 'ASHA Saathi server listening');
  });

  // Graceful shutdown: stop taking requests, let in-flight ones finish, close the pool.
  let stopping = false;
  const shutdown = (signal: string): void => {
    if (stopping) return;
    stopping = true;
    logger.info({ signal }, 'shutting down');
    const force = setTimeout(() => process.exit(1), 10_000);
    force.unref();
    server.close(() => {
      void handle.close().then(() => process.exit(0));
    });
    server.closeAllConnections();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err: unknown) => {
  // Logged to stderr directly: the logger may not exist if config failed.
  console.error('Fatal startup error:', err);
  process.exit(1);
});
