import { and, eq } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import type { AppContext } from '../../context';
import { alerts, beneficiaries, visits } from '../../db/schema';
import { parse } from '../../errors';
import { actorOf, requireRole } from '../../middleware/core';
import { dueList } from '../ashas/service';
import { ConsentInput, recordConsent } from '../consent/routes';
import { EmergencyInput, raiseEmergency } from '../emergencies/service';
import { asAppError, recordVisit, VisitInput } from '../visits/service';

const MAX_BATCH = 200;
const SyncBatch = z.object({
  visits: z.array(VisitInput).max(MAX_BATCH).default([]),
  emergencies: z.array(EmergencyInput).max(MAX_BATCH).default([]),
  consents: z.array(ConsentInput).max(MAX_BATCH).default([]),
});

interface ItemResult {
  id: string;
  status: 'created' | 'duplicate' | 'rejected';
  error?: { code: string; message: string };
}

/**
 * Batch upload from the device outbox. Every item is idempotent by its client id, so a
 * retry after a dropped connection is always safe. One bad item never blocks the rest.
 * Order matters: consents and emergencies first (time-critical), then visits.
 * The response also refreshes server-authoritative master data (beneficiaries, due
 * list) and the handled-status of her alerts.
 */
export function syncRouter(ctx: AppContext): Router {
  const r = Router();

  r.post('/sync', requireRole('asha'), async (req, res) => {
    const actor = actorOf(req);
    const batch = parse(SyncBatch, req.body);
    const results: { emergencies: ItemResult[]; consents: ItemResult[]; visits: ItemResult[] } = {
      emergencies: [],
      consents: [],
      visits: [],
    };
    const run = async <T extends { id?: string; clientId?: string }>(
      items: T[],
      into: ItemResult[],
      fn: (item: T) => Promise<{ created: boolean }>,
    ) => {
      for (const item of items) {
        const id = item.id ?? item.clientId ?? '';
        try {
          const out = await fn(item);
          into.push({ id, status: out.created ? 'created' : 'duplicate' });
        } catch (err) {
          into.push({ id, status: 'rejected', error: asAppError(err) });
        }
      }
    };
    await run(batch.emergencies, results.emergencies, (e) => raiseEmergency(ctx, actor, e));
    await run(batch.consents, results.consents, (c) => recordConsent(ctx, actor, c));
    await run(batch.visits, results.visits, (v) => recordVisit(ctx, actor, v));

    const created = [...results.emergencies, ...results.consents, ...results.visits].filter(
      (x) => x.status === 'created',
    ).length;
    ctx.metrics.syncBacklog.set(created);

    const [people, due, myAlerts] = await Promise.all([
      ctx.db.select().from(beneficiaries).where(eq(beneficiaries.ashaUserId, actor.userId)),
      dueList(ctx, actor.userId),
      ctx.db
        .select({ id: alerts.id, status: alerts.status, handledAt: alerts.handledAt })
        .from(alerts)
        .innerJoin(visits, eq(alerts.visitClientId, visits.clientId))
        .where(and(eq(visits.ashaUserId, actor.userId))),
    ]);
    res.json({ results, refreshed: { beneficiaries: people, dueList: due, alerts: myAlerts } });
  });

  return r;
}
