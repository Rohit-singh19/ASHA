import { eq, gte, sql } from 'drizzle-orm';
import type { Capability, ModelRegistryEntry, NetworkQuality, RoutingIntent } from '@asha/domain';
import { decideRoute } from '@asha/voice-core';
import type { Budget, RoutingDecision, RoutingRequest, RoutingState } from '@asha/voice-core';
import type { AppContext } from '../../context';
import { modelRegistry, providerUsage, routingDecisions } from '../../db/schema';
import { istDayStart } from '../../time';
import { currentSettings } from '../settings/service';
import { budgetCaps, listModels, listRules, resolveApiKey } from './registry';
import { AdapterError } from './types';
import type { AdapterContext } from './types';

export interface RouteInput {
  capability: Capability;
  intent: RoutingIntent;
  language: string;
  network: NetworkQuality;
  previousConfidence?: number;
  userId?: string;
  userGroups?: string[];
  /** Speech and conversation about a visit always carry health data. */
  containsHealthData?: boolean;
}

export interface Attempt {
  modelId: string;
  outcome: 'ok' | 'failed' | 'skipped';
  ms?: number;
  /** Short code ("timeout", "http_500", "circuit_open", "runs_on_device"...). */
  code?: string;
}

export interface Route {
  decision: RoutingDecision;
  decisionId: string;
  registry: ModelRegistryEntry[];
}

/** Today's spend per model, from the usage log, against each model's daily cap. */
export async function budgetState(ctx: AppContext): Promise<Record<string, Budget>> {
  const [caps, spent] = await Promise.all([
    budgetCaps(ctx),
    ctx.db
      .select({
        modelId: providerUsage.modelId,
        total: sql<number>`coalesce(sum(${providerUsage.estimatedCost}), 0)`,
      })
      .from(providerUsage)
      .where(gte(providerUsage.at, istDayStart(ctx.now())))
      .groupBy(providerUsage.modelId),
  ]);
  const spentBy = new Map(spent.map((s) => [s.modelId, Number(s.total)]));
  const out: Record<string, Budget> = {};
  for (const [modelId, cap] of caps)
    out[modelId] = { capPerDay: cap, spentToday: spentBy.get(modelId) ?? 0 };
  return out;
}

export async function routingState(ctx: AppContext): Promise<RoutingState> {
  return { budgets: await budgetState(ctx), openCircuits: ctx.ai.breakers.openIds() };
}

/** Build the routing request from the request context plus the live settings. */
export async function buildRequest(ctx: AppContext, input: RouteInput): Promise<RoutingRequest> {
  const settings = await currentSettings(ctx);
  const req: RoutingRequest = {
    capability: input.capability,
    intent: input.intent,
    language: input.language,
    network: input.network,
    containsHealthData: input.containsHealthData ?? true,
    districtAllowsCloud: settings.values.privacy.districtAllowsCloud,
    preset: settings.values.privacy.routingPreset,
  };
  if (input.previousConfidence !== undefined) req.previousConfidence = input.previousConfidence;
  if (input.userId) req.userId = input.userId;
  if (input.userGroups) req.userGroups = input.userGroups;
  return req;
}

/** Decide, and write the decision (with its human-readable reason) to the log. */
export async function resolveRoute(ctx: AppContext, input: RouteInput): Promise<Route> {
  const [req, registry, rules, state] = await Promise.all([
    buildRequest(ctx, input),
    listModels(ctx),
    listRules(ctx),
    routingState(ctx),
  ]);
  const decision = decideRoute(req, rules, registry, state);
  const decisionId = ctx.newId();
  await ctx.db.insert(routingDecisions).values({
    id: decisionId,
    at: ctx.now(),
    capability: decision.capability,
    intent: req.intent,
    preset: decision.preset,
    primary: decision.primary,
    fallbacks: decision.fallbacks,
    ruleId: decision.ruleId,
    reason: decision.reason,
    rejected: decision.rejected,
  });
  return { decision, decisionId, registry };
}

const costOf = (
  m: ModelRegistryEntry,
  usage: { audioSeconds?: number; tokens?: number },
): number => {
  if (m.costPerUnit === null) return 0;
  return m.capability === 'stt'
    ? m.costPerUnit * (usage.audioSeconds ?? 0)
    : (m.costPerUnit * (usage.tokens ?? 0)) / 1000;
};

async function recordUsage(
  ctx: AppContext,
  m: ModelRegistryEntry,
  r: { ms: number; success: boolean; code?: string; audioSeconds?: number; tokens?: number },
): Promise<void> {
  ctx.metrics.providerLatency.observe({ provider: m.id }, r.ms / 1000);
  if (!r.success) ctx.metrics.providerErrors.inc({ provider: m.id });
  await ctx.db.insert(providerUsage).values({
    id: ctx.newId(),
    modelId: m.id,
    capability: m.capability,
    at: ctx.now(),
    latencyMs: Math.round(r.ms),
    success: r.success,
    audioSeconds: r.audioSeconds ?? null,
    tokens: r.tokens ?? null,
    estimatedCost: r.success ? costOf(m, r) : 0,
    errorCode: r.code ?? null,
  });
  if (r.success) {
    // Smooth the latency so routing's "fastest healthy" choice is not driven by one slow call.
    const next = m.recentLatencyMs === null ? r.ms : m.recentLatencyMs * 0.7 + r.ms * 0.3;
    await ctx.db
      .update(modelRegistry)
      .set({ recentLatencyMs: next })
      .where(eq(modelRegistry.id, m.id));
  }
}

export type ChainResult<T> =
  { ok: true; value: T; modelId: string; attempts: Attempt[] } | { ok: false; attempts: Attempt[] };

/**
 * Try the decided models in order. A model is skipped if it has no server adapter (a
 * device-only model is the client's to run) or its circuit is open. Each call has a timeout
 * and is recorded in usage; failures feed the circuit breaker and move to the next model.
 */
export async function executeChain<T>(
  ctx: AppContext,
  route: Route,
  run: (
    entry: ModelRegistryEntry,
    c: AdapterContext,
  ) => Promise<{ value: T; audioSeconds?: number; tokens?: number }>,
  hasAdapter: (entry: ModelRegistryEntry) => boolean,
): Promise<ChainResult<T>> {
  const attempts: Attempt[] = [];
  const chain = [route.decision.primary, ...route.decision.fallbacks].filter(
    (x): x is string => x !== null,
  );
  const byId = new Map(route.registry.map((m) => [m.id, m]));
  let tried = 0;

  for (const id of chain) {
    const entry = byId.get(id);
    if (!entry) continue;
    // A model with a server adapter runs here even if it can also run on the device (the
    // rules engine does both). One without is the client's to run, or has no adapter yet.
    if (!hasAdapter(entry)) {
      attempts.push({
        modelId: id,
        outcome: 'skipped',
        code: entry.runsOn === 'device' ? 'runs_on_device' : 'no_adapter',
      });
      continue;
    }
    if (!ctx.ai.breakers.allow(id)) {
      attempts.push({ modelId: id, outcome: 'skipped', code: 'circuit_open' });
      continue;
    }
    if (tried > 0) ctx.metrics.fallbacks.inc({ capability: entry.capability });
    tried++;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), entry.timeoutMs);
    const started = Date.now();
    try {
      const apiKey = await resolveApiKey(ctx, entry);
      const c: AdapterContext = { entry, apiKey, signal: controller.signal, fetch: ctx.ai.fetch };
      // Race the adapter against the timeout so an adapter that ignores the signal cannot hang a request.
      const out = await Promise.race([
        run(entry, c),
        new Promise<never>((_, reject) =>
          controller.signal.addEventListener('abort', () =>
            reject(new AdapterError('timeout', 'Timed out.')),
          ),
        ),
      ]);
      const ms = Date.now() - started;
      ctx.ai.breakers.success(id);
      await recordUsage(ctx, entry, { ms, success: true, ...out });
      attempts.push({ modelId: id, outcome: 'ok', ms });
      return { ok: true, value: out.value, modelId: id, attempts };
    } catch (err) {
      const ms = Date.now() - started;
      const code = err instanceof AdapterError ? err.code : 'error';
      // A bad key or bad request is a configuration problem, not provider flakiness, but a
      // circuit that stays closed would retry it on every request, so it counts too.
      ctx.ai.breakers.failure(id);
      await recordUsage(ctx, entry, { ms, success: false, code });
      attempts.push({ modelId: id, outcome: 'failed', ms, code });
    } finally {
      clearTimeout(timer);
    }
  }
  return { ok: false, attempts };
}

/** Save which models were tried for a decision, so the decision log tells the whole story. */
export async function recordAttempts(
  ctx: AppContext,
  decisionId: string,
  attempts: Attempt[],
): Promise<void> {
  await ctx.db
    .update(routingDecisions)
    .set({ attempts })
    .where(eq(routingDecisions.id, decisionId));
}
