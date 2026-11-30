import { desc, eq, gte, sql } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import {
  CAPABILITIES,
  Capability,
  ModelRegistryEntry,
  NetworkQuality,
  PRESETS,
  Preset,
  RoutingIntent,
  RoutingRule,
} from '@asha/domain';
import { PRESET_LABELS, decideRoute } from '@asha/voice-core';
import type { RoutingRequest } from '@asha/voice-core';
import type { AppContext } from '../../context';
import {
  modelRegistry,
  providerBudgets,
  providerKeys,
  providerUsage,
  routingDecisions,
  routingRules,
} from '../../db/schema';
import { AppError, badRequest, notFound, parse } from '../../errors';
import { actorOf, param, requireAdminPin, requireRole } from '../../middleware/core';
import { istDayStart } from '../../time';
import { recordAudit } from '../audit/audit';
import { currentSettings } from '../settings/service';
import { encryptSecret } from './crypto';
import { budgetState, buildRequest, routingState } from './orchestrator';
import { probeModel } from './probe';
import {
  deleteModelData,
  getModel,
  listModels,
  listRules,
  modelIdsExist,
  resolveApiKey,
} from './registry';

const PRESET_HELP: Record<Preset, string> = {
  cost_saver: 'Device and self-hosted models first; cloud only when confidence is low.',
  best_accuracy: 'Wispr and Claude first when their keys are set.',
  privacy_first: 'Only models that keep data on our own infrastructure.',
  low_network: 'On-device models and the rules engine; compact requests.',
};

const ModelCreate = ModelRegistryEntry.omit({ keySet: true, health: true, recentLatencyMs: true });
const ModelPatch = z
  .object({
    name: z.string().min(1).max(120),
    enabled: z.boolean(),
    languages: z.array(z.string()).min(1),
    baseUrl: z.url().nullable(),
    modelId: z.string().min(1).max(120).nullable(),
    costPerUnit: z.number().nonnegative().nullable(),
    timeoutMs: z.number().int().min(500).max(60_000),
    dataLeavesInfrastructure: z.boolean(),
    requiresKey: z.boolean(),
    worksOffline: z.boolean(),
  })
  .partial();
const KeyBody = z.object({ key: z.string().trim().min(8).max(500) });
const BudgetBody = z.object({ capPerDay: z.number().nonnegative().nullable() });
const ReorderBody = z.object({ capability: Capability, ids: z.array(z.string()).min(1) });
const SimulateBody = z.object({
  capability: Capability,
  intent: RoutingIntent.default('visit'),
  language: z.string().min(2).max(8).default('hi'),
  network: NetworkQuality.default('good'),
  previousConfidence: z.number().min(0).max(1).optional(),
  containsHealthData: z.boolean().default(true),
  /** Override the live settings to see what would happen. */
  districtAllowsCloud: z.boolean().optional(),
  preset: Preset.optional(),
  userId: z.string().max(64).optional(),
});

/**
 * Policy snapshot for clients: the registry (no base URLs, no model ids, no key material:
 * `keySet` is a boolean), rules, live preset and the data-residency setting. The device
 * evaluates the same `decideRoute` against this, so it can choose device-tier models
 * offline (docs/adr/0007).
 */
export function policyRouter(ctx: AppContext): Router {
  const r = Router();
  r.get('/ai/policy', async (_req, res) => {
    const [models, rules, settings, state] = await Promise.all([
      listModels(ctx),
      listRules(ctx),
      currentSettings(ctx),
      routingState(ctx),
    ]);
    res.json({
      // parse() drops the admin-only fields (keySource, healthCheckedAt).
      registry: models.map((m) => ModelRegistryEntry.parse({ ...m, baseUrl: null, modelId: null })),
      rules,
      state,
      preset: settings.values.privacy.routingPreset,
      districtAllowsCloud: settings.values.privacy.districtAllowsCloud,
    });
  });
  return r;
}

export function aiAdminRouter(ctx: AppContext): Router {
  const r = Router();
  r.use('/admin', requireRole('programme_admin'), requireAdminPin(ctx));

  // ---- Models -----------------------------------------------------------------------

  r.get('/admin/models', async (_req, res) => {
    const [models, budgets] = await Promise.all([listModels(ctx), budgetState(ctx)]);
    res.json({
      models: models.map((m) => ({
        ...m,
        // Secrets stay server-side; admins only see whether a key exists and where it comes from.
        budget: budgets[m.id] ?? null,
        adapterAvailable:
          ctx.ai.stt[m.adapter] !== undefined ||
          ctx.ai.conversation[m.adapter] !== undefined ||
          m.runsOn === 'device',
      })),
      appSecretSet: ctx.config.APP_SECRET !== undefined,
    });
  });

  r.post('/admin/models', async (req, res) => {
    const m = parse(ModelCreate, req.body);
    if ((await getModel(ctx, m.id)) !== undefined)
      throw new AppError(409, 'CONFLICT', 'A model with this id already exists.');
    await ctx.db.insert(modelRegistry).values({ ...m, health: 'unknown' });
    await recordAudit(ctx, {
      actorId: actorOf(req).userId,
      action: 'model.create',
      targetType: 'model',
      targetId: m.id,
    });
    res.status(201).json({ model: await getModel(ctx, m.id) });
  });

  /** Never leave a capability without a keyless model: that is what keeps the app working. */
  const assertKeylessRemains = async (id: string, after: { enabled: boolean }): Promise<void> => {
    const models = await listModels(ctx);
    const target = models.find((m) => m.id === id);
    if (!target?.keyless) return;
    const others = models.filter(
      (m) => m.capability === target.capability && m.keyless && m.enabled && m.id !== id,
    );
    if (!after.enabled && others.length === 0) {
      throw badRequest(
        `Keep at least one keyless ${target.capability} model enabled so the app always works.`,
      );
    }
  };

  r.patch('/admin/models/:id', async (req, res) => {
    const id = param(req, 'id');
    const patch = parse(ModelPatch, req.body);
    const existing = await getModel(ctx, id);
    if (!existing) throw notFound('No such model.');
    if (patch.enabled === false) await assertKeylessRemains(id, { enabled: false });
    if (Object.keys(patch).length > 0)
      await ctx.db.update(modelRegistry).set(patch).where(eq(modelRegistry.id, id));
    await recordAudit(ctx, {
      actorId: actorOf(req).userId,
      action: 'model.update',
      targetType: 'model',
      targetId: id,
      detail: { fields: Object.keys(patch) },
    });
    res.json({ model: await getModel(ctx, id) });
  });

  r.delete('/admin/models/:id', async (req, res) => {
    const id = param(req, 'id');
    const existing = await getModel(ctx, id);
    if (!existing) throw notFound('No such model.');
    if (existing.keyless)
      throw badRequest(
        'Keyless models are the safety net and cannot be deleted. Disable one instead.',
      );
    await deleteModelData(ctx, id);
    await recordAudit(ctx, {
      actorId: actorOf(req).userId,
      action: 'model.delete',
      targetType: 'model',
      targetId: id,
    });
    res.status(204).end();
  });

  r.post('/admin/models/:id/test', async (req, res) => {
    const id = param(req, 'id');
    const live = req.query['live'] === 'true';
    const m = await getModel(ctx, id);
    if (!m) throw notFound('No such model.');
    const started = Date.now();
    const adapter = ctx.ai.stt[m.adapter] ?? ctx.ai.conversation[m.adapter];
    let result: { ok: boolean; detail: string };
    if (adapter?.check) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), m.timeoutMs);
      try {
        result = await adapter.check(
          {
            entry: m,
            apiKey: await resolveApiKey(ctx, m),
            signal: controller.signal,
            fetch: ctx.ai.fetch,
          },
          live,
        );
      } finally {
        clearTimeout(timer);
      }
    } else if (m.runsOn === 'self-hosted') {
      result = await probeModel(ctx, m);
    } else {
      result = {
        ok: m.runsOn === 'device',
        detail:
          m.runsOn === 'device'
            ? 'Runs on the device; tested there.'
            : 'No adapter is available yet.',
      };
    }
    if (m.runsOn !== 'device') {
      await ctx.db
        .update(modelRegistry)
        .set({ health: result.ok ? 'healthy' : 'down', healthCheckedAt: ctx.now() })
        .where(eq(modelRegistry.id, id));
    }
    await recordAudit(ctx, {
      actorId: actorOf(req).userId,
      action: 'model.test',
      targetType: 'model',
      targetId: id,
      detail: { live, ok: result.ok },
    });
    res.json({ ...result, latencyMs: Date.now() - started });
  });

  // ---- Keys (encrypted at rest with APP_SECRET) -------------------------------------

  r.put('/admin/models/:id/key', async (req, res) => {
    const id = param(req, 'id');
    const secret = ctx.config.APP_SECRET;
    if (!secret) {
      throw new AppError(
        409,
        'APP_SECRET_NOT_SET',
        'Storing keys here is switched off because APP_SECRET is not set. Set the key as an environment variable instead.',
      );
    }
    const { key } = parse(KeyBody, req.body);
    const m = await getModel(ctx, id);
    if (!m) throw notFound('No such model.');
    const ciphertext = encryptSecret(key, secret);
    await ctx.db
      .insert(providerKeys)
      .values({ modelId: id, ciphertext, updatedBy: actorOf(req).userId, updatedAt: ctx.now() })
      .onConflictDoUpdate({
        target: providerKeys.modelId,
        set: { ciphertext, updatedBy: actorOf(req).userId, updatedAt: ctx.now() },
      });
    // The audit entry records that a key changed, never the key.
    await recordAudit(ctx, {
      actorId: actorOf(req).userId,
      action: 'model.key.set',
      targetType: 'model',
      targetId: id,
    });
    res.json({ keySet: true, keySource: (await getModel(ctx, id))?.keySource ?? null });
  });

  r.delete('/admin/models/:id/key', async (req, res) => {
    const id = param(req, 'id');
    await ctx.db.delete(providerKeys).where(eq(providerKeys.modelId, id));
    await recordAudit(ctx, {
      actorId: actorOf(req).userId,
      action: 'model.key.remove',
      targetType: 'model',
      targetId: id,
    });
    res.status(204).end();
  });

  // ---- Routing rules ----------------------------------------------------------------

  r.get('/admin/routing', async (_req, res) => {
    const [rules, settings] = await Promise.all([listRules(ctx), currentSettings(ctx)]);
    res.json({
      rules,
      presets: PRESETS.map((id) => ({
        id,
        label: PRESET_LABELS[id],
        description: PRESET_HELP[id],
      })),
      activePreset: settings.values.privacy.routingPreset,
      capabilities: CAPABILITIES,
    });
  });

  /** A rule may only point at models that exist and match its capability. */
  const validateRule = async (rule: RoutingRule): Promise<void> => {
    const ids = [rule.primary, ...rule.fallbacks];
    const { missing, byId } = await modelIdsExist(ctx, ids);
    if (missing.length > 0) throw badRequest(`Unknown model: ${missing.join(', ')}.`);
    const wrong = ids.filter((i) => byId.get(i)?.capability !== rule.capability);
    if (wrong.length > 0)
      throw badRequest(`Model ${wrong.join(', ')} is not a ${rule.capability} model.`);
  };

  r.post('/admin/routing/rules', async (req, res) => {
    const rule = parse(RoutingRule, req.body);
    await validateRule(rule);
    const [dup] = await ctx.db
      .select()
      .from(routingRules)
      .where(eq(routingRules.id, rule.id))
      .limit(1);
    if (dup) throw new AppError(409, 'CONFLICT', 'A rule with this id already exists.');
    await ctx.db.insert(routingRules).values({
      ...rule,
      presets: rule.presets ?? null,
      conditions: rule.conditions as Record<string, unknown>,
    });
    await recordAudit(ctx, {
      actorId: actorOf(req).userId,
      action: 'routing.rule.create',
      targetType: 'routing_rule',
      targetId: rule.id,
    });
    res.status(201).json({ rule });
  });

  r.put('/admin/routing/rules/:id', async (req, res) => {
    const id = param(req, 'id');
    const rule = parse(RoutingRule, { ...req.body, id });
    const [existing] = await ctx.db
      .select()
      .from(routingRules)
      .where(eq(routingRules.id, id))
      .limit(1);
    if (!existing) throw notFound('No such rule.');
    await validateRule(rule);
    await ctx.db
      .update(routingRules)
      .set({
        ...rule,
        presets: rule.presets ?? null,
        conditions: rule.conditions as Record<string, unknown>,
      })
      .where(eq(routingRules.id, id));
    await recordAudit(ctx, {
      actorId: actorOf(req).userId,
      action: 'routing.rule.update',
      targetType: 'routing_rule',
      targetId: id,
    });
    res.json({ rule });
  });

  r.delete('/admin/routing/rules/:id', async (req, res) => {
    const id = param(req, 'id');
    const deleted = await ctx.db
      .delete(routingRules)
      .where(eq(routingRules.id, id))
      .returning({ id: routingRules.id });
    if (deleted.length === 0) throw notFound('No such rule.');
    await recordAudit(ctx, {
      actorId: actorOf(req).userId,
      action: 'routing.rule.delete',
      targetType: 'routing_rule',
      targetId: id,
    });
    res.status(204).end();
  });

  r.post('/admin/routing/reorder', async (req, res) => {
    const { capability, ids } = parse(ReorderBody, req.body);
    const rules = (await listRules(ctx)).filter((x) => x.capability === capability);
    const known = new Set(rules.map((x) => x.id));
    if (ids.some((i) => !known.has(i)) || new Set(ids).size !== ids.length) {
      throw badRequest(`Reorder needs ${capability} rule ids, each once.`);
    }
    // Spread by 10 so a rule can later be slotted between two others without renumbering.
    await Promise.all(
      ids.map((id, i) =>
        ctx.db
          .update(routingRules)
          .set({ priority: (i + 1) * 10 })
          .where(eq(routingRules.id, id)),
      ),
    );
    await recordAudit(ctx, {
      actorId: actorOf(req).userId,
      action: 'routing.reorder',
      targetType: 'routing_rule',
      detail: { capability },
    });
    res.json({ rules: (await listRules(ctx)).filter((x) => x.capability === capability) });
  });

  /** "Pick a situation, see the chosen model and why." Not written to the decision log. */
  r.post('/admin/routing/simulate', async (req, res) => {
    const body = parse(SimulateBody, req.body);
    const [live, registry, rules, state] = await Promise.all([
      buildRequest(ctx, {
        capability: body.capability,
        intent: body.intent,
        language: body.language,
        network: body.network,
      }),
      listModels(ctx),
      listRules(ctx),
      routingState(ctx),
    ]);
    const request: RoutingRequest = {
      ...live,
      containsHealthData: body.containsHealthData,
      districtAllowsCloud: body.districtAllowsCloud ?? live.districtAllowsCloud,
      preset: body.preset ?? live.preset,
      ...(body.previousConfidence !== undefined
        ? { previousConfidence: body.previousConfidence }
        : {}),
      ...(body.userId ? { userId: body.userId } : {}),
    };
    res.json({ request, decision: decideRoute(request, rules, registry, state) });
  });

  r.get('/admin/routing/decisions', async (req, res) => {
    const limit = Math.min(Number(req.query['limit']) || 50, 200);
    const cap = typeof req.query['capability'] === 'string' ? req.query['capability'] : undefined;
    const rows = await ctx.db
      .select()
      .from(routingDecisions)
      .where(cap ? eq(routingDecisions.capability, cap) : undefined)
      .orderBy(desc(routingDecisions.at))
      .limit(limit);
    res.json({ decisions: rows });
  });

  // ---- Usage and budgets ------------------------------------------------------------

  r.get('/admin/usage', async (req, res) => {
    const days = Math.min(Math.max(Number(req.query['days']) || 7, 1), 90);
    const since = new Date(istDayStart(ctx.now()).getTime() - (days - 1) * 86_400_000);
    const day = sql<string>`to_char((${providerUsage.at} at time zone 'Asia/Kolkata'), 'YYYY-MM-DD')`;
    const [byModel, byDay, budgets] = await Promise.all([
      ctx.db
        .select({
          modelId: providerUsage.modelId,
          calls: sql<number>`count(*)::int`,
          failures: sql<number>`count(*) filter (where not ${providerUsage.success})::int`,
          avgLatencyMs: sql<number>`coalesce(avg(${providerUsage.latencyMs}), 0)::float`,
          audioSeconds: sql<number>`coalesce(sum(${providerUsage.audioSeconds}), 0)::float`,
          tokens: sql<number>`coalesce(sum(${providerUsage.tokens}), 0)::int`,
          estimatedCost: sql<number>`coalesce(sum(${providerUsage.estimatedCost}), 0)::float`,
        })
        .from(providerUsage)
        .where(gte(providerUsage.at, since))
        .groupBy(providerUsage.modelId),
      ctx.db
        .select({
          day,
          modelId: providerUsage.modelId,
          calls: sql<number>`count(*)::int`,
          failures: sql<number>`count(*) filter (where not ${providerUsage.success})::int`,
          estimatedCost: sql<number>`coalesce(sum(${providerUsage.estimatedCost}), 0)::float`,
        })
        .from(providerUsage)
        .where(gte(providerUsage.at, since))
        .groupBy(day, providerUsage.modelId)
        .orderBy(day),
      budgetState(ctx),
    ]);
    res.json({ days, byModel, byDay, budgets, costsAreEstimates: true });
  });

  r.put('/admin/budgets/:modelId', async (req, res) => {
    const modelId = param(req, 'modelId');
    const { capPerDay } = parse(BudgetBody, req.body);
    if (!(await getModel(ctx, modelId))) throw notFound('No such model.');
    if (capPerDay === null)
      await ctx.db.delete(providerBudgets).where(eq(providerBudgets.modelId, modelId));
    else {
      await ctx.db
        .insert(providerBudgets)
        .values({ modelId, capPerDay })
        .onConflictDoUpdate({ target: providerBudgets.modelId, set: { capPerDay } });
    }
    await recordAudit(ctx, {
      actorId: actorOf(req).userId,
      action: 'budget.set',
      targetType: 'model',
      targetId: modelId,
    });
    res.json({ modelId, capPerDay });
  });

  return r;
}
