import { and, desc, eq } from 'drizzle-orm';
import { Router } from 'express';
import { canAccess } from '@asha/domain';
import type { AppContext } from '../../context';
import { beneficiaries, emergencies, users } from '../../db/schema';
import { forbidden, notFound, parse } from '../../errors';
import { actorOf, param, requireRole } from '../../middleware/core';
import { orgScope } from '../../scope';
import { recordAudit } from '../audit/audit';
import { villageNames, villageOf } from '../org/service';
import { EmergencyInput, EmergencyUpdate, raiseEmergency, updateEmergency } from './service';

export function emergenciesRouter(ctx: AppContext): Router {
  const r = Router();

  r.post('/emergencies', requireRole('asha'), async (req, res) => {
    const result = await raiseEmergency(ctx, actorOf(req), parse(EmergencyInput, req.body));
    res.status(result.created ? 201 : 200).json(result);
  });

  r.patch('/emergencies/:id', requireRole('asha'), async (req, res) => {
    const emergency = await updateEmergency(
      ctx,
      actorOf(req),
      param(req, 'id'),
      parse(EmergencyUpdate, req.body),
    );
    res.json({ emergency });
  });

  r.get('/emergencies', async (req, res) => {
    const actor = actorOf(req);
    const [villages, rows] = await Promise.all([
      villageNames(ctx.db),
      ctx.db
        .select({ e: emergencies, ashaName: users.name, beneficiaryName: beneficiaries.name })
        .from(emergencies)
        .innerJoin(users, eq(emergencies.ashaUserId, users.id))
        .leftJoin(beneficiaries, eq(emergencies.beneficiaryId, beneficiaries.id))
        .where(
          and(
            orgScope(actor, emergencies.orgPath),
            actor.role === 'asha' ? eq(emergencies.ashaUserId, actor.userId) : undefined,
          ),
        )
        .orderBy(desc(emergencies.raisedAt))
        .limit(100),
    ]);
    res.json({
      emergencies: rows.map((x) => ({
        ...x.e,
        ashaName: x.ashaName,
        beneficiaryName: x.beneficiaryName,
        village: villages.get(villageOf(x.e.orgPath)) ?? null,
      })),
    });
  });

  r.post(
    '/emergencies/:id/handle',
    requireRole('anm', 'block_officer', 'district_officer', 'programme_admin'),
    async (req, res) => {
      const actor = actorOf(req);
      const [e] = await ctx.db
        .select()
        .from(emergencies)
        .where(eq(emergencies.id, param(req, 'id')))
        .limit(1);
      if (!e) throw notFound('No such emergency.');
      if (!canAccess(actor, { orgPath: e.orgPath })) throw forbidden();
      const [row] = await ctx.db
        .update(emergencies)
        .set({ status: 'handled', handledAt: ctx.now(), handledBy: actor.userId })
        .where(eq(emergencies.id, e.id))
        .returning();
      await recordAudit(ctx, {
        actorId: actor.userId,
        action: 'emergency.handle',
        targetType: 'emergency',
        targetId: e.id,
      });
      res.json({ emergency: row });
    },
  );

  return r;
}
