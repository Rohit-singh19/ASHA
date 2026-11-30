import { and, desc, eq, gte } from 'drizzle-orm';
import { Router } from 'express';
import type { AppContext } from '../../context';
import { visits } from '../../db/schema';
import { parse } from '../../errors';
import { actorOf, requireRole } from '../../middleware/core';
import { orgScope } from '../../scope';
import { recordVisit, VisitInput } from './service';

export function visitsRouter(ctx: AppContext): Router {
  const r = Router();

  r.post('/visits', requireRole('asha'), async (req, res) => {
    const input = parse(VisitInput, req.body);
    const result = await recordVisit(ctx, actorOf(req), input);
    res.status(result.created ? 201 : 200).json(result);
  });

  r.get('/visits', async (req, res) => {
    const actor = actorOf(req);
    const beneficiaryId =
      typeof req.query['beneficiaryId'] === 'string' ? req.query['beneficiaryId'] : undefined;
    const since = typeof req.query['since'] === 'string' ? new Date(req.query['since']) : undefined;
    const rows = await ctx.db
      .select()
      .from(visits)
      .where(
        and(
          orgScope(actor, visits.orgPath),
          actor.role === 'asha' ? eq(visits.ashaUserId, actor.userId) : undefined,
          beneficiaryId ? eq(visits.beneficiaryId, beneficiaryId) : undefined,
          since && !Number.isNaN(since.getTime()) ? gte(visits.recordedAt, since) : undefined,
        ),
      )
      .orderBy(desc(visits.recordedAt))
      .limit(200);
    res.json({ visits: rows });
  });

  return r;
}
