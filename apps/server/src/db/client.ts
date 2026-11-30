import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres';
import { migrate as migratePg } from 'drizzle-orm/node-postgres/migrator';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import pg from 'pg';
import { fileURLToPath } from 'node:url';
import * as schema from './schema';

/** One type for both drivers: PostgreSQL in production, in-process PGlite in some tests. */
export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

export interface DbHandle {
  db: Db;
  /** Cheap liveness probe for /api/ready. */
  ping(): Promise<void>;
  migrate(): Promise<void>;
  close(): Promise<void>;
}

/**
 * Where the SQL migrations live. In the Docker image the server is one bundled file, so
 * the folder is passed in with MIGRATIONS_DIR; from source it is `apps/server/drizzle`.
 */
function migrationsFolder(): string {
  return process.env['MIGRATIONS_DIR'] ?? fileURLToPath(new URL('../../drizzle', import.meta.url));
}

/**
 * `postgres://...` connects to PostgreSQL (production, Docker, CI). `pglite:memory` gives
 * an isolated in-memory PostgreSQL for fast tests that need no Docker. PGlite is loaded
 * only for that case, so it is not part of the production image.
 */
export async function createDb(url: string): Promise<DbHandle> {
  if (url.startsWith('pglite:')) {
    const [{ PGlite }, { drizzle }, { migrate }] = await Promise.all([
      import('@electric-sql/pglite'),
      import('drizzle-orm/pglite'),
      import('drizzle-orm/pglite/migrator'),
    ]);
    const client = new PGlite();
    const db = drizzle(client, { schema });
    return {
      // Both drivers extend PgDatabase; only the result-HKT differs, which we never touch.
      db: db as unknown as Db,
      ping: async () => void (await client.query('select 1')),
      migrate: () => migrate(db, { migrationsFolder: migrationsFolder() }),
      close: () => client.close(),
    };
  }
  const pool = new pg.Pool({ connectionString: url, max: 10, connectionTimeoutMillis: 5000 });
  // An idle client erroring (database restarted) must not crash the process.
  pool.on('error', () => {});
  const db = drizzlePg(pool, { schema });
  return {
    db: db as unknown as Db,
    ping: async () => void (await pool.query('select 1')),
    migrate: () => migratePg(db, { migrationsFolder: migrationsFolder() }),
    close: () => pool.end(),
  };
}

/** Compose starts the app and database together; retry until the database accepts connections. */
export async function waitForDb(
  handle: DbHandle,
  opts: { attempts?: number; delayMs?: number; onRetry?: (n: number, err: unknown) => void } = {},
): Promise<void> {
  const attempts = opts.attempts ?? 30;
  for (let n = 1; ; n++) {
    try {
      await handle.ping();
      return;
    } catch (err) {
      if (n >= attempts) throw err;
      opts.onRetry?.(n, err);
      await new Promise((r) => setTimeout(r, opts.delayMs ?? 1000));
    }
  }
}
