import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  canAccess,
  evaluateDanger,
  hasUrgentSign,
  isValidFieldValue,
  visitTypeForCategory,
  VisitTypeId,
  FIELD_KEYS,
} from '@asha/domain';
import type { FieldKey } from '@asha/domain';
import type { AppContext, AuthedActor } from '../../context';
import { alerts, ashaProfiles, beneficiaries, visits } from '../../db/schema';
import { AppError, badRequest, forbidden, notFound } from '../../errors';

export const VisitInput = z.object({
  /** Client-generated UUID: the same visit sent twice is stored once. */
  clientId: z.string().min(1).max(64),
  beneficiaryId: z.string().min(1).max(64),
  visitType: VisitTypeId,
  fields: z.record(z.string(), z.union([z.number(), z.boolean()])),
  recordedAt: z.iso.datetime(),
  /** Set when this visit corrects an earlier one (append-only, docs/adr/0002). */
  supersedes: z.string().min(1).max(64).optional(),
  transcriptRef: z.string().max(200).optional(),
  confidence: z.number().min(0).max(1).optional(),
});
export type VisitInput = z.infer<typeof VisitInput>;

export interface RecordResult {
  clientId: string;
  created: boolean;
  dangerCodes: string[];
  alertId: string | null;
}

/**
 * Store one visit. The server recomputes danger signs from the saved fields and raises
 * the alert itself; it never trusts the client's own warning (docs/adr/0006).
 */
export async function recordVisit(
  ctx: AppContext,
  actor: AuthedActor,
  input: VisitInput,
): Promise<RecordResult> {
  const [existing] = await ctx.db
    .select()
    .from(visits)
    .where(eq(visits.clientId, input.clientId))
    .limit(1);
  if (existing) {
    if (existing.ashaUserId !== actor.userId) throw forbidden();
    const [al] = await ctx.db
      .select()
      .from(alerts)
      .where(eq(alerts.visitClientId, input.clientId))
      .limit(1);
    return {
      clientId: input.clientId,
      created: false,
      dangerCodes: existing.dangerCodes,
      alertId: al?.id ?? null,
    };
  }

  const [ben] = await ctx.db
    .select()
    .from(beneficiaries)
    .where(eq(beneficiaries.id, input.beneficiaryId))
    .limit(1);
  if (!ben) throw notFound('No such beneficiary.');
  if (!canAccess(actor, { orgPath: ben.orgPath, ownerId: ben.ashaUserId })) throw forbidden();
  const expectedType = visitTypeForCategory[ben.category as keyof typeof visitTypeForCategory];
  if (input.visitType !== expectedType) {
    throw badRequest(`A ${ben.category} beneficiary needs a ${expectedType} visit.`);
  }
  for (const [key, value] of Object.entries(input.fields)) {
    if (
      !(FIELD_KEYS as readonly string[]).includes(key) ||
      !isValidFieldValue(input.visitType, key as FieldKey, value)
    ) {
      throw badRequest(`Field "${key}" is not valid for a ${input.visitType} visit.`);
    }
  }

  let version = 1;
  if (input.supersedes) {
    const [prev] = await ctx.db
      .select()
      .from(visits)
      .where(eq(visits.clientId, input.supersedes))
      .limit(1);
    if (!prev || prev.beneficiaryId !== ben.id)
      throw badRequest('The visit being corrected was not found.');
    version = prev.version + 1;
  }

  const signs = evaluateDanger(input.fields);
  const dangerCodes = signs.map((s) => s.code);
  const alertId = signs.length > 0 ? `alert-${input.clientId}` : null;

  // One transaction: a visit never exists without its alert.
  await ctx.db.transaction(async (tx) => {
    await tx.insert(visits).values({
      clientId: input.clientId,
      version,
      supersedes: input.supersedes ?? null,
      beneficiaryId: ben.id,
      ashaUserId: actor.userId,
      visitType: input.visitType,
      fields: input.fields,
      transcriptRef: input.transcriptRef ?? null,
      confidence: input.confidence ?? null,
      recordedAt: new Date(input.recordedAt),
      receivedAt: ctx.now(),
      dangerCodes,
      orgPath: ben.orgPath,
    });
    if (alertId) {
      await tx.insert(alerts).values({
        id: alertId,
        visitClientId: input.clientId,
        beneficiaryId: ben.id,
        codes: dangerCodes,
        urgent: hasUrgentSign(signs),
        status: 'open',
        createdAt: ctx.now(),
        orgPath: ben.orgPath,
      });
    }
    await tx
      .update(ashaProfiles)
      .set({ completedVisits: sql`${ashaProfiles.completedVisits} + 1` })
      .where(eq(ashaProfiles.userId, actor.userId));
  });

  await ctx.bus.emit('visit.recorded', {
    visitClientId: input.clientId,
    beneficiaryId: ben.id,
    ashaUserId: actor.userId,
    visitType: input.visitType,
    recordedAt: input.recordedAt,
    orgPath: ben.orgPath,
  });
  if (alertId) {
    await ctx.bus.emit('danger.detected', {
      visitClientId: input.clientId,
      beneficiaryId: ben.id,
      signs,
    });
    await ctx.bus.emit('alert.created', {
      alertId,
      urgent: hasUrgentSign(signs),
      orgPath: ben.orgPath,
    });
  }
  return { clientId: input.clientId, created: true, dangerCodes, alertId };
}

export function asAppError(err: unknown): { code: string; message: string } {
  if (err instanceof AppError) return { code: err.code, message: err.message };
  return { code: 'INTERNAL', message: 'Something went wrong on our side.' };
}
