import { desc } from 'drizzle-orm';
import type { AppContext } from '../../context';
import { auditLogs } from '../../db/schema';

/**
 * Every admin change and every read of a sensitive record is logged. `detail` holds ids
 * and field names only, never health values.
 */
export async function recordAudit(
  ctx: AppContext,
  entry: {
    actorId: string;
    action: string;
    targetType: string;
    targetId?: string | null;
    detail?: Record<string, unknown>;
  },
): Promise<void> {
  await ctx.db.insert(auditLogs).values({
    id: ctx.newId(),
    at: ctx.now(),
    actorId: entry.actorId,
    action: entry.action,
    targetType: entry.targetType,
    targetId: entry.targetId ?? null,
    detail: entry.detail ?? null,
  });
}

export async function listAudit(ctx: AppContext, limit = 100) {
  return ctx.db.select().from(auditLogs).orderBy(desc(auditLogs.at)).limit(Math.min(limit, 500));
}
