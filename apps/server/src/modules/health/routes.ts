import { Router } from 'express';
import type { AppContext } from '../../context';
import type { DbHandle } from '../../db/client';

/**
 * Liveness (/health) says the process is up. Readiness (/ready) also checks the
 * database, so an orchestrator stops sending traffic to an instance that lost it.
 * /metrics is Prometheus text.
 */
export function healthRouter(ctx: AppContext, handle: DbHandle): { api: Router; root: Router } {
  const api = Router();
  api.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });
  api.get('/ready', async (_req, res) => {
    try {
      await handle.ping();
      res.json({ status: 'ready' });
    } catch (err) {
      ctx.logger.warn({ err }, 'readiness check failed');
      res
        .status(503)
        .json({ error: { code: 'NOT_READY', message: 'The database is not reachable.' } });
    }
  });
  const root = Router();
  root.get('/metrics', async (_req, res) => {
    res.setHeader('content-type', ctx.metrics.registry.contentType);
    res.send(await ctx.metrics.registry.metrics());
  });
  return { api, root };
}
