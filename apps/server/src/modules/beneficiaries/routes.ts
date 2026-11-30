import { and, desc, eq } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { BeneficiaryCategory, canAccess } from '@asha/domain';
import type { AppContext } from '../../context';
import { beneficiaries, users, visits } from '../../db/schema';
import { forbidden, notFound, parse } from '../../errors';
import { actorOf, param, requireRole } from '../../middleware/core';
import { orgScope } from '../../scope';
import { recordAudit } from '../audit/audit';
import { villageNames, villageOf } from '../org/service';

const CreateBeneficiary = z.object({
  /** Client-generated so offline registration is idempotent. */
  id: z.string().min(1).max(64).optional(),
  name: z.string().trim().min(1).max(120),
  category: BeneficiaryCategory,
  husbandName: z.string().trim().max(120).optional(),
  expectedDeliveryDate: z.iso.datetime().optional(),
  dateOfBirth: z.iso.datetime().optional(),
});

export function beneficiariesRouter(ctx: AppContext): Router {
  const r = Router();

  r.get('/beneficiaries', async (req, res) => {
    const actor = actorOf(req);
    const where = and(
      orgScope(actor, beneficiaries.orgPath),
      actor.role === 'asha' ? eq(beneficiaries.ashaUserId, actor.userId) : undefined,
    );
    const [rows, villages] = await Promise.all([
      ctx.db.select().from(beneficiaries).where(where),
      villageNames(ctx.db),
    ]);
    res.json({
      beneficiaries: rows.map((b) => ({
        ...b,
        village: villages.get(villageOf(b.orgPath)) ?? null,
      })),
    });
  });

  r.get('/beneficiaries/:id', async (req, res) => {
    const actor = actorOf(req);
    const [b] = await ctx.db
      .select()
      .from(beneficiaries)
      .where(eq(beneficiaries.id, param(req, 'id')))
      .limit(1);
    if (!b) throw notFound('No such beneficiary.');
    if (!canAccess(actor, { orgPath: b.orgPath, ownerId: b.ashaUserId })) throw forbidden();
    // Reading a woman's health history is a sensitive access: always audit it.
    await recordAudit(ctx, {
      actorId: actor.userId,
      action: 'beneficiary.read',
      targetType: 'beneficiary',
      targetId: b.id,
    });
    const history = await ctx.db
      .select()
      .from(visits)
      .where(eq(visits.beneficiaryId, b.id))
      .orderBy(desc(visits.recordedAt))
      .limit(100);
    const villages = await villageNames(ctx.db);
    res.json({
      beneficiary: { ...b, village: villages.get(villageOf(b.orgPath)) ?? null },
      visits: history,
    });
  });

  r.post('/beneficiaries', requireRole('asha'), async (req, res) => {
    const actor = actorOf(req);
    const input = parse(CreateBeneficiary, req.body);
    const id = input.id ?? ctx.newId();
    const [existing] = await ctx.db
      .select()
      .from(beneficiaries)
      .where(eq(beneficiaries.id, id))
      .limit(1);
    if (existing) {
      if (existing.ashaUserId !== actor.userId) throw forbidden();
      res.status(200).json({ beneficiary: existing, created: false });
      return;
    }
    const [asha] = await ctx.db.select().from(users).where(eq(users.id, actor.userId)).limit(1);
    const [row] = await ctx.db
      .insert(beneficiaries)
      .values({
        id,
        name: input.name,
        category: input.category,
        ashaUserId: actor.userId,
        husbandName: input.husbandName ?? null,
        expectedDeliveryDate: input.expectedDeliveryDate
          ? new Date(input.expectedDeliveryDate)
          : null,
        dateOfBirth: input.dateOfBirth ? new Date(input.dateOfBirth) : null,
        consentGiven: false,
        orgPath: [...(asha?.orgPath ?? actor.orgPath)],
      })
      .returning();
    await recordAudit(ctx, {
      actorId: actor.userId,
      action: 'beneficiary.create',
      targetType: 'beneficiary',
      targetId: id,
    });
    res.status(201).json({ beneficiary: row, created: true });
  });

  return r;
}
