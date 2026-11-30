import { and, eq } from 'drizzle-orm';
import type { AppContext } from '../../context';
import { incentiveTasks } from '../../db/schema';

/**
 * MOCK RATES for the prototype. Real task rates come from the state programme and must
 * be configured before any real use. Labelled "mock" wherever they are shown.
 */
export const MOCK_RATES: Record<string, { taskType: string; rupees: number }> = {
  pregnancy: { taskType: 'anc_visit', rupees: 100 },
  newborn: { taskType: 'hbnc_visit', rupees: 250 },
  child: { taskType: 'immunisation_followup', rupees: 100 },
};
export const RATES_ARE_MOCK = true;

/** A recorded visit with complete required fields earns its task (idempotent per visit). */
export function registerIncentiveListener(ctx: AppContext): void {
  ctx.bus.on('visit.recorded', async (e) => {
    const rate = MOCK_RATES[e.visitType];
    if (!rate) return;
    await ctx.db
      .insert(incentiveTasks)
      .values({
        id: `inc-${e.visitClientId}`,
        ashaUserId: e.ashaUserId,
        taskType: rate.taskType,
        amountRupees: rate.rupees,
        status: 'complete',
        visitClientId: e.visitClientId,
        month: e.recordedAt.slice(0, 7),
        orgPath: e.orgPath,
      })
      .onConflictDoNothing();
  });
}

export async function incentiveSummary(ctx: AppContext, ashaUserId: string, month: string) {
  const tasks = await ctx.db
    .select()
    .from(incentiveTasks)
    .where(and(eq(incentiveTasks.ashaUserId, ashaUserId), eq(incentiveTasks.month, month)));
  const sum = (status: string) =>
    tasks.filter((t) => t.status === status).reduce((a, t) => a + t.amountRupees, 0);
  return {
    month,
    mock: RATES_ARE_MOCK,
    tasks,
    completeRupees: sum('complete'),
    paidRupees: sum('paid'),
    pendingRupees: sum('pending'),
    /** What she has earned this month so far: complete plus already paid. */
    totalRupees: sum('complete') + sum('paid'),
  };
}
