import { desc, eq, inArray } from 'drizzle-orm';
import type { AppContext } from '../../context';
import { beneficiaries, visits } from '../../db/schema';
import { daysBetween, istDayEnd, istDayStart } from '../../time';
import { villageNames, villageOf } from '../org/service';

/**
 * Prototype visit rhythm per category (days between visits). These are NOT clinical
 * schedules; the state programme's real schedule must replace them.
 */
export const VISIT_INTERVAL_DAYS = { pregnant: 30, newborn: 3, child: 30 } as const;

export interface DueItem {
  beneficiaryId: string;
  name: string;
  category: string;
  village: string | null;
  lastVisitAt: string | null;
  daysSinceLastVisit: number | null;
  /** Past its due date (before today), not merely due today. */
  overdue: boolean;
}

/** Who this ASHA should visit today: never visited, or last visit older than the interval. */
export async function dueList(ctx: AppContext, ashaUserId: string): Promise<DueItem[]> {
  const people = await ctx.db
    .select()
    .from(beneficiaries)
    .where(eq(beneficiaries.ashaUserId, ashaUserId));
  if (people.length === 0) return [];
  const last = await ctx.db
    .select({ beneficiaryId: visits.beneficiaryId, recordedAt: visits.recordedAt })
    .from(visits)
    .where(
      inArray(
        visits.beneficiaryId,
        people.map((p) => p.id),
      ),
    )
    .orderBy(desc(visits.recordedAt));
  const lastBy = new Map<string, Date>();
  for (const v of last) if (!lastBy.has(v.beneficiaryId)) lastBy.set(v.beneficiaryId, v.recordedAt);

  const now = ctx.now();
  const todayStart = istDayStart(now);
  const todayEnd = istDayEnd(now);
  const villages = await villageNames(ctx.db);
  const items: DueItem[] = [];
  for (const p of people) {
    const lv = lastBy.get(p.id) ?? null;
    const interval = VISIT_INTERVAL_DAYS[p.category as keyof typeof VISIT_INTERVAL_DAYS] ?? 30;
    const dueAt = lv ? new Date(lv.getTime() + interval * 86_400_000) : todayStart;
    if (dueAt >= todayEnd) continue;
    items.push({
      beneficiaryId: p.id,
      name: p.name,
      category: p.category,
      village: villages.get(villageOf(p.orgPath)) ?? null,
      lastVisitAt: lv ? lv.toISOString() : null,
      daysSinceLastVisit: lv ? daysBetween(lv, now) : null,
      overdue: dueAt < todayStart,
    });
  }
  // Newborns first (their window is shortest), then most overdue.
  return items.sort(
    (a, b) =>
      Number(b.overdue) - Number(a.overdue) ||
      (b.daysSinceLastVisit ?? 9999) - (a.daysSinceLastVisit ?? 9999),
  );
}
