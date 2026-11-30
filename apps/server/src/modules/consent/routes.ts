import { eq } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import type { AppContext, AuthedActor } from '../../context';
import { beneficiaries, consents } from '../../db/schema';
import { forbidden, notFound, parse } from '../../errors';
import { actorOf, requireRole } from '../../middleware/core';
import { recordAudit } from '../audit/audit';

export const ConsentInput = z.object({
  id: z.string().min(1).max(64),
  beneficiaryId: z.string().min(1).max(64),
  /** What the woman agreed to, in a few words ("home-visit records"). */
  purpose: z.string().trim().min(1).max(200).default('home-visit health records'),
  givenAt: z.iso.datetime().optional(),
});
export type ConsentInput = z.infer<typeof ConsentInput>;

/**
 * Record that the beneficiary heard the spoken consent and agreed (DPDP Act purpose
 * limitation). Idempotent by id. Full consent management (withdrawal, review) is P2.
 */
export async function recordConsent(ctx: AppContext, actor: AuthedActor, input: ConsentInput) {
  const [b] = await ctx.db
    .select()
    .from(beneficiaries)
    .where(eq(beneficiaries.id, input.beneficiaryId))
    .limit(1);
  if (!b) throw notFound('No such beneficiary.');
  if (b.ashaUserId !== actor.userId) throw forbidden();
  const [existing] = await ctx.db.select().from(consents).where(eq(consents.id, input.id)).limit(1);
  if (existing) return { consent: existing, created: false };
  const [row] = await ctx.db
    .insert(consents)
    .values({
      id: input.id,
      beneficiaryId: b.id,
      purpose: input.purpose,
      givenAt: input.givenAt ? new Date(input.givenAt) : ctx.now(),
      recordedBy: actor.userId,
    })
    .returning();
  await ctx.db.update(beneficiaries).set({ consentGiven: true }).where(eq(beneficiaries.id, b.id));
  await recordAudit(ctx, {
    actorId: actor.userId,
    action: 'consent.record',
    targetType: 'beneficiary',
    targetId: b.id,
  });
  return { consent: row, created: true };
}

export function consentRouter(ctx: AppContext): Router {
  const r = Router();
  r.post('/consents', requireRole('asha'), async (req, res) => {
    const result = await recordConsent(ctx, actorOf(req), parse(ConsentInput, req.body));
    res.status(result.created ? 201 : 200).json(result);
  });
  return r;
}
