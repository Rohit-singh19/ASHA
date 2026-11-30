import { randomUUID } from 'node:crypto';
import pg from 'pg';
import request from 'supertest';
import { createApp } from './app';
import { loadConfig } from './config';
import type { AppContext } from './context';
import { createDb } from './db/client';
import type { DbHandle } from './db/client';
import { seedIfEmpty } from './db/seed';
import { EventBus } from './events/bus';
import { createAiRuntime } from './modules/ai/adapters';
import type { AnthropicFactory } from './modules/ai/adapters/anthropic';
import { seedAi } from './modules/ai/registry';
import { createLogger, createMetrics } from './observability';

/**
 * A fresh database per test app. With TEST_DATABASE_URL set (CI, or `docker compose
 * --profile test up -d db-test`) tests run against real PostgreSQL in a throwaway database;
 * without it they use PGlite, an in-process PostgreSQL, so `npm test` needs no Docker.
 */
async function makeDb(): Promise<{ handle: DbHandle; cleanup: () => Promise<void> }> {
  const base = process.env['TEST_DATABASE_URL'];
  if (!base) return { handle: await createDb('pglite:memory'), cleanup: async () => {} };
  const name = `asha_test_${randomUUID().replace(/-/g, '')}`;
  const withAdmin = async (sql: string): Promise<void> => {
    const admin = new pg.Client({ connectionString: base });
    await admin.connect();
    try {
      await admin.query(sql);
    } finally {
      await admin.end();
    }
  };
  await withAdmin(`create database ${name}`);
  const url = new URL(base);
  url.pathname = `/${name}`;
  return {
    handle: await createDb(url.toString()),
    cleanup: () => withAdmin(`drop database if exists ${name} with (force)`),
  };
}

export interface TestOptions {
  env?: Record<string, string>;
  now?: Date;
  /** Fake network for adapters (Wispr, health probes). */
  fetch?: typeof fetch;
  /** Fake Anthropic client for the Claude adapter. */
  anthropicFactory?: AnthropicFactory;
}

/**
 * A complete server with the demo seed, the seeded model registry and a fixed, movable
 * clock. No network, no keys unless a test supplies them.
 */
export async function createTestApp(opts: TestOptions = {}) {
  const config = loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'silent', ...opts.env });
  const { handle, cleanup } = await makeDb();
  await handle.migrate();
  // 10:30 in India on 28 Nov 2026.
  const clock = { now: opts.now ?? new Date('2026-11-28T05:00:00Z') };
  let n = 0;
  const ctx: AppContext = {
    config,
    db: handle.db,
    bus: new EventBus(),
    logger: createLogger('silent'),
    metrics: createMetrics(),
    ai: createAiRuntime({
      // The breaker follows the test clock so cooldowns can be stepped through.
      now: () => clock.now.getTime(),
      ...(opts.fetch ? { fetch: opts.fetch } : {}),
      ...(opts.anthropicFactory ? { anthropicFactory: opts.anthropicFactory } : {}),
    }),
    now: () => clock.now,
    newId: () => `id-${++n}`,
  };
  await seedIfEmpty(ctx);
  await seedAi(ctx);
  const app = createApp(ctx, handle);

  const login = async (userId: string): Promise<string> => {
    const r = await request(app).post('/api/auth/demo').send({ userId });
    return r.body.token as string;
  };
  const as = (token: string) => ({
    get: (path: string) => request(app).get(path).set('Authorization', `Bearer ${token}`),
    post: (path: string, body?: object) =>
      request(app).post(path).set('Authorization', `Bearer ${token}`).send(body),
    put: (path: string, body?: object) =>
      request(app).put(path).set('Authorization', `Bearer ${token}`).send(body),
    patch: (path: string, body?: object) =>
      request(app).patch(path).set('Authorization', `Bearer ${token}`).send(body),
    delete: (path: string) => request(app).delete(path).set('Authorization', `Bearer ${token}`),
  });
  return {
    app,
    ctx,
    handle,
    clock,
    login,
    as,
    close: async () => {
      await handle.close();
      await cleanup();
    },
  };
}

export type TestApp = Awaited<ReturnType<typeof createTestApp>>;

/** A valid pregnancy visit for Geeta (Rekha's beneficiary). Override fields per test. */
export function pregnancyVisit(
  clientId: string,
  fields: Record<string, number | boolean> = {},
  now = new Date('2026-11-28T05:00:00Z'),
) {
  return {
    clientId,
    beneficiaryId: 'ben-geeta',
    visitType: 'pregnancy',
    fields: { pregnancyMonths: 8, bpSystolic: 118, bpDiastolic: 76, weightKg: 60, ...fields },
    recordedAt: now.toISOString(),
  };
}
