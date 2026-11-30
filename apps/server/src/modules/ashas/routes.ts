import { eq } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { canAccess } from '@asha/domain';
import type { AppContext } from '../../context';
import { ashaProfiles, users } from '../../db/schema';
import { forbidden, notFound, parse } from '../../errors';
import { actorOf, param } from '../../middleware/core';
import { istMonth } from '../../time';
import { incentiveSummary } from '../incentives/service';
import { dueList } from './service';

export function ashasRouter(ctx: AppContext): Router {
  const r = Router();

  /** Load the ASHA and check the caller may see her: herself, or a supervisor whose scope covers her. */
  const loadAsha = async (id: string, actor: ReturnType<typeof actorOf>) => {
    const [u] = await ctx.db.select().from(users).where(eq(users.id, id)).limit(1);
    if (!u || u.role !== 'asha') throw notFound('No such ASHA.');
    if (!canAccess(actor, { orgPath: u.orgPath, ownerId: u.id })) throw forbidden();
    return u;
  };

  r.get('/ashas/:id/due-list', async (req, res) => {
    const u = await loadAsha(param(req, 'id'), actorOf(req));
    res.json({ dueList: await dueList(ctx, u.id) });
  });

  r.get('/ashas/:id/incentives', async (req, res) => {
    const u = await loadAsha(param(req, 'id'), actorOf(req));
    const q = req.query['month'];
    const month = typeof q === 'string' && /^\d{4}-\d{2}$/.test(q) ? q : istMonth(ctx.now());
    res.json(await incentiveSummary(ctx, u.id, month));
  });

  const PatchProfile = z.object({
    /** Only ever set to true: onboarding cannot be "un-done" from the app. */
    onboarded: z.literal(true).optional(),
    shortPrompts: z.boolean().optional(),
    quietMode: z.boolean().optional(),
    speechRate: z.number().min(0.5).max(1.5).optional(),
  });
  const view = (p: typeof ashaProfiles.$inferSelect) => ({
    userId: p.userId,
    onboarded: p.onboardedAt !== null,
    shortPrompts: p.shortPrompts,
    quietMode: p.quietMode,
    speechRate: p.speechRate,
    completedVisits: p.completedVisits,
  });

  r.get('/ashas/:id/profile', async (req, res) => {
    const u = await loadAsha(param(req, 'id'), actorOf(req));
    const [p] = await ctx.db
      .select()
      .from(ashaProfiles)
      .where(eq(ashaProfiles.userId, u.id))
      .limit(1);
    if (!p) throw notFound('No profile for this ASHA.');
    res.json(view(p));
  });

  /** Her own preferences only: a supervisor can read a profile but not change it. */
  r.patch('/ashas/:id/profile', async (req, res) => {
    const actor = actorOf(req);
    const u = await loadAsha(param(req, 'id'), actor);
    if (u.id !== actor.userId) throw forbidden();
    const patch = parse(PatchProfile, req.body);
    const set: Partial<typeof ashaProfiles.$inferInsert> = {};
    if (patch.onboarded) set.onboardedAt = ctx.now();
    if (patch.shortPrompts !== undefined) set.shortPrompts = patch.shortPrompts;
    if (patch.quietMode !== undefined) set.quietMode = patch.quietMode;
    if (patch.speechRate !== undefined) set.speechRate = patch.speechRate;
    if (Object.keys(set).length > 0)
      await ctx.db.update(ashaProfiles).set(set).where(eq(ashaProfiles.userId, u.id));
    const [p] = await ctx.db
      .select()
      .from(ashaProfiles)
      .where(eq(ashaProfiles.userId, u.id))
      .limit(1);
    if (!p) throw notFound('No profile for this ASHA.');
    res.json(view(p));
  });

  return r;
}
