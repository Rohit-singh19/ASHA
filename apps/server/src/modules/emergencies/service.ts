import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { AppContext, AuthedActor } from '../../context';
import { beneficiaries, emergencies, users } from '../../db/schema';
import { badRequest, forbidden, notFound } from '../../errors';

export const EmergencyInput = z.object({
  /** Client-generated so an emergency raised offline and synced later is stored once. */
  id: z.string().min(1).max(64),
  beneficiaryId: z.string().min(1).max(64).nullable().optional(),
  problem: z.string().trim().max(500).optional(),
  landmark: z.string().trim().max(200).optional(),
  raisedAt: z.iso.datetime().optional(),
});
export type EmergencyInput = z.infer<typeof EmergencyInput>;

export const EmergencyUpdate = z.object({
  beneficiaryId: z.string().min(1).max(64).optional(),
  problem: z.string().trim().max(500).optional(),
  landmark: z.string().trim().max(200).optional(),
});

async function ownBeneficiary(ctx: AppContext, actor: AuthedActor, id: string): Promise<void> {
  const [b] = await ctx.db.select().from(beneficiaries).where(eq(beneficiaries.id, id)).limit(1);
  if (!b) throw badRequest('That beneficiary was not found.');
  if (b.ashaUserId !== actor.userId) throw forbidden();
}

/** Raise an emergency. Idempotent by client id. Emits `emergency.raised` for the live stream. */
export async function raiseEmergency(ctx: AppContext, actor: AuthedActor, input: EmergencyInput) {
  const [existing] = await ctx.db
    .select()
    .from(emergencies)
    .where(eq(emergencies.id, input.id))
    .limit(1);
  if (existing) {
    if (existing.ashaUserId !== actor.userId) throw forbidden();
    return { emergency: existing, created: false };
  }
  if (input.beneficiaryId) await ownBeneficiary(ctx, actor, input.beneficiaryId);
  const [user] = await ctx.db.select().from(users).where(eq(users.id, actor.userId)).limit(1);
  const orgPath = [...(user?.orgPath ?? actor.orgPath)];
  const [row] = await ctx.db
    .insert(emergencies)
    .values({
      id: input.id,
      ashaUserId: actor.userId,
      beneficiaryId: input.beneficiaryId ?? null,
      problem: input.problem ?? null,
      landmark: input.landmark ?? null,
      status: 'open',
      raisedAt: input.raisedAt ? new Date(input.raisedAt) : ctx.now(),
      orgPath,
    })
    .returning();
  if (!row) throw new Error('emergency insert returned no row');
  await ctx.bus.emit('emergency.raised', {
    emergencyId: row.id,
    ashaUserId: actor.userId,
    orgPath,
  });
  return { emergency: row, created: true };
}

export async function updateEmergency(
  ctx: AppContext,
  actor: AuthedActor,
  id: string,
  patch: z.infer<typeof EmergencyUpdate>,
) {
  const [e] = await ctx.db.select().from(emergencies).where(eq(emergencies.id, id)).limit(1);
  if (!e) throw notFound('No such emergency.');
  if (e.ashaUserId !== actor.userId) throw forbidden();
  if (patch.beneficiaryId) await ownBeneficiary(ctx, actor, patch.beneficiaryId);
  const [row] = await ctx.db
    .update(emergencies)
    .set({
      beneficiaryId: patch.beneficiaryId ?? e.beneficiaryId,
      problem: patch.problem ?? e.problem,
      landmark: patch.landmark ?? e.landmark,
    })
    .where(eq(emergencies.id, id))
    .returning();
  return row;
}
