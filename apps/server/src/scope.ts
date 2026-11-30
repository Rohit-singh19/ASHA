import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import type { Actor } from '@asha/domain';

/**
 * SQL form of `canAccess` for list queries: keep rows whose `org_path` starts with the
 * actor's own path. Returns undefined (no filter) for super admins.
 */
export function orgScope(actor: Actor, column: PgColumn): SQL | undefined {
  if (actor.role === 'super_admin') return undefined;
  const n = actor.orgPath.length;
  const path = sql.join(
    actor.orgPath.map((p) => sql`${p}`),
    sql`, `,
  );
  return sql`(${column})[1:${sql.raw(String(n))}] = ARRAY[${path}]::text[]`;
}
