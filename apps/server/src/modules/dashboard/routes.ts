import { and, desc, eq, gte, lt } from 'drizzle-orm';
import { Router } from 'express';
import type { AppContext } from '../../context';
import { alerts, emergencies, visits } from '../../db/schema';
import { actorOf, requireRole } from '../../middleware/core';
import { orgScope } from '../../scope';
import { istDayEnd, istDayStart, istMonth } from '../../time';
import { dueList } from '../ashas/service';
import { incentiveSummary } from '../incentives/service';
import { visibleAshas } from '../org/service';

/** Visits below this speech-recognition confidence are flagged for the ANM to review. */
const LOW_CONFIDENCE = 0.6;

export function dashboardRouter(ctx: AppContext): Router {
  const r = Router();
  r.use('/dashboard', requireRole('anm', 'block_officer', 'district_officer', 'programme_admin'));

  r.get('/dashboard/summary', async (req, res) => {
    const actor = actorOf(req);
    const now = ctx.now();
    const [start, end, month] = [istDayStart(now), istDayEnd(now), istMonth(now)];
    const ashas = await visibleAshas(ctx.db, actor);

    const [openAlertRows, openEmergencyRows, lowConfidence, todayRows] = await Promise.all([
      ctx.db
        .select({ ashaUserId: visits.ashaUserId, urgent: alerts.urgent })
        .from(alerts)
        .innerJoin(visits, eq(alerts.visitClientId, visits.clientId))
        .where(and(orgScope(actor, alerts.orgPath), eq(alerts.status, 'open'))),
      ctx.db
        .select({ id: emergencies.id })
        .from(emergencies)
        .where(and(orgScope(actor, emergencies.orgPath), eq(emergencies.status, 'open'))),
      ctx.db
        .select({
          clientId: visits.clientId,
          beneficiaryId: visits.beneficiaryId,
          ashaUserId: visits.ashaUserId,
          confidence: visits.confidence,
          recordedAt: visits.recordedAt,
        })
        .from(visits)
        .where(and(orgScope(actor, visits.orgPath), lt(visits.confidence, LOW_CONFIDENCE)))
        .orderBy(desc(visits.recordedAt))
        .limit(50),
      ctx.db
        .select({ ashaUserId: visits.ashaUserId })
        .from(visits)
        .where(
          and(
            orgScope(actor, visits.orgPath),
            gte(visits.recordedAt, start),
            lt(visits.recordedAt, end),
          ),
        ),
    ]);

    const perAsha = await Promise.all(
      ashas.map(async (a) => {
        const due = await dueList(ctx, a.id);
        const inc = await incentiveSummary(ctx, a.id, month);
        return {
          id: a.id,
          name: a.name,
          visitsToday: todayRows.filter((v) => v.ashaUserId === a.id).length,
          dueToday: due.length,
          overdue: due.filter((d) => d.overdue).length,
          openAlerts: openAlertRows.filter((x) => x.ashaUserId === a.id).length,
          incentiveRupees: inc.totalRupees,
          incentivePendingRupees: inc.pendingRupees,
        };
      }),
    );
    ctx.metrics.openAlerts.set(openAlertRows.length);
    res.json({
      generatedAt: now.toISOString(),
      incentivesAreMock: true,
      openAlerts: openAlertRows.length,
      openUrgentAlerts: openAlertRows.filter((x) => x.urgent).length,
      openEmergencies: openEmergencyRows.length,
      ashas: perAsha,
      lowConfidenceVisits: lowConfidence,
    });
  });

  return r;
}
