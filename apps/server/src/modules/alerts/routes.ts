import { and, desc, eq } from 'drizzle-orm';
import { Router } from 'express';
import { canAccess } from '@asha/domain';
import type { DomainEventName } from '@asha/domain';
import type { AppContext } from '../../context';
import { alerts, beneficiaries, users, visits } from '../../db/schema';
import { forbidden, notFound } from '../../errors';
import { actorOf, param, requireRole } from '../../middleware/core';
import { orgScope } from '../../scope';
import { recordAudit } from '../audit/audit';
import { villageNames, villageOf } from '../org/service';

const SUPERVISORS = ['anm', 'block_officer', 'district_officer', 'programme_admin'] as const;
const LIVE_EVENTS: DomainEventName[] = ['alert.created', 'alert.handled', 'emergency.raised'];

export function alertsRouter(ctx: AppContext): Router {
  const r = Router();

  /** Supervisors see alerts in their scope; an ASHA sees alerts on her own visits (to hear "handled"). */
  r.get('/alerts', async (req, res) => {
    const actor = actorOf(req);
    const status =
      req.query['status'] === 'open' || req.query['status'] === 'handled'
        ? req.query['status']
        : undefined;
    const villages = await villageNames(ctx.db);
    const rows = await ctx.db
      .select({
        a: alerts,
        beneficiaryName: beneficiaries.name,
        category: beneficiaries.category,
        ashaName: users.name,
        // The readings behind the alert, so the ANM can triage without opening anything.
        fields: visits.fields,
        visitAt: visits.recordedAt,
      })
      .from(alerts)
      .innerJoin(visits, eq(alerts.visitClientId, visits.clientId))
      .innerJoin(beneficiaries, eq(alerts.beneficiaryId, beneficiaries.id))
      .innerJoin(users, eq(visits.ashaUserId, users.id))
      .where(
        and(
          orgScope(actor, alerts.orgPath),
          actor.role === 'asha' ? eq(visits.ashaUserId, actor.userId) : undefined,
          status ? eq(alerts.status, status) : undefined,
        ),
      )
      .orderBy(desc(alerts.createdAt))
      .limit(200);
    res.json({
      alerts: rows.map((x) => ({
        ...x.a,
        beneficiaryName: x.beneficiaryName,
        category: x.category,
        ashaName: x.ashaName,
        fields: x.fields,
        visitAt: x.visitAt,
        village: villages.get(villageOf(x.a.orgPath)) ?? null,
      })),
    });
  });

  r.post('/alerts/:id/handle', requireRole(...SUPERVISORS), async (req, res) => {
    const actor = actorOf(req);
    const [a] = await ctx.db
      .select()
      .from(alerts)
      .where(eq(alerts.id, param(req, 'id')))
      .limit(1);
    if (!a) throw notFound('No such alert.');
    if (!canAccess(actor, { orgPath: a.orgPath })) throw forbidden();
    if (a.status === 'handled') {
      res.json({ alert: a, changed: false });
      return;
    }
    const [row] = await ctx.db
      .update(alerts)
      .set({ status: 'handled', handledAt: ctx.now(), handledBy: actor.userId })
      .where(eq(alerts.id, a.id))
      .returning();
    await recordAudit(ctx, {
      actorId: actor.userId,
      action: 'alert.handle',
      targetType: 'alert',
      targetId: a.id,
    });
    await ctx.bus.emit('alert.handled', {
      alertId: a.id,
      handledBy: actor.userId,
      orgPath: a.orgPath,
    });
    res.json({ alert: row, changed: true });
  });

  /**
   * Live stream for the ANM dashboard (Server-Sent Events). It carries only ids and
   * flags, never health values: the dashboard refetches through the scoped API.
   */
  r.get('/alerts/stream', requireRole(...SUPERVISORS), (req, res) => {
    const actor = actorOf(req);
    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    res.write(': connected\n\n');
    const off = ctx.bus.onAny((name, payload) => {
      if (!LIVE_EVENTS.includes(name)) return;
      const p = payload as {
        orgPath?: string[];
        alertId?: string;
        emergencyId?: string;
        urgent?: boolean;
      };
      if (!p.orgPath || !canAccess(actor, { orgPath: p.orgPath })) return;
      const data = { id: p.alertId ?? p.emergencyId, urgent: p.urgent ?? true };
      res.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
    });
    const heartbeat = setInterval(() => res.write(': ping\n\n'), 25_000);
    req.on('close', () => {
      clearInterval(heartbeat);
      off();
    });
  });

  return r;
}
