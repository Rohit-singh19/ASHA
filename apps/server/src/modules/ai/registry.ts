import { and, eq, isNull } from 'drizzle-orm';
import { ModelRegistryEntry, RoutingRule } from '@asha/domain';
import type { AdapterType } from '@asha/domain';
import { SEED_REGISTRY, SEED_RULES } from '@asha/voice-core';
import type { Config } from '../../config';
import type { AppContext } from '../../context';
import { modelRegistry, providerBudgets, providerKeys, routingRules } from '../../db/schema';
import { decryptSecret } from './crypto';

type Row = typeof modelRegistry.$inferSelect;

/** Which environment variable supplies the key for an adapter. */
const ENV_KEY: Partial<Record<AdapterType, keyof Config>> = {
  wispr: 'WISPR_API_KEY',
  anthropic: 'ANTHROPIC_API_KEY',
  'google-gemini': 'GEMINI_API_KEY',
  'whispercpp-server': 'WHISPER_API_KEY',
};

/** Base URLs for self-hosted services come from the environment on first seed. */
const ENV_URL: Record<string, keyof Config> = {
  'stt-indicconformer': 'LOCAL_STT_INDIC_URL',
  'stt-whispercpp-server': 'LOCAL_STT_WHISPER_URL',
  'conv-ollama': 'LOCAL_LLM_URL',
};

export type KeySource = 'env' | 'stored' | null;
export interface ModelView extends ModelRegistryEntry {
  keySource: KeySource;
  healthCheckedAt: Date | null;
}

function toEntry(row: Row, keySet: boolean): ModelRegistryEntry {
  return ModelRegistryEntry.parse({
    id: row.id,
    name: row.name,
    adapter: row.adapter,
    runsOn: row.runsOn,
    capability: row.capability,
    languages: row.languages,
    baseUrl: row.baseUrl,
    modelId: row.modelId,
    costPerUnit: row.costPerUnit,
    timeoutMs: row.timeoutMs,
    dataLeavesInfrastructure: row.dataLeavesInfrastructure,
    requiresKey: row.requiresKey,
    keySet,
    worksOffline: row.worksOffline,
    keyless: row.keyless,
    enabled: row.enabled,
    health: row.health,
    recentLatencyMs: row.recentLatencyMs,
  });
}

function envKeyFor(config: Config, adapter: AdapterType): string | undefined {
  const name = ENV_KEY[adapter];
  const v = name ? config[name] : undefined;
  return typeof v === 'string' ? v : undefined;
}

/**
 * The registry as routing sees it. `keySet` is true when the key is in the environment or
 * stored (encrypted) by an admin; the key itself never leaves this module's callers.
 */
export async function listModels(ctx: AppContext): Promise<ModelView[]> {
  const [rows, stored] = await Promise.all([
    ctx.db.select().from(modelRegistry),
    ctx.db.select({ modelId: providerKeys.modelId }).from(providerKeys),
  ]);
  const storedIds = new Set(stored.map((s) => s.modelId));
  return rows
    .sort((a, b) => a.capability.localeCompare(b.capability) || a.name.localeCompare(b.name))
    .map((row) => {
      const source: KeySource = envKeyFor(ctx.config, row.adapter as AdapterType)
        ? 'env'
        : storedIds.has(row.id) && ctx.config.APP_SECRET
          ? 'stored'
          : null;
      return {
        ...toEntry(row, source !== null),
        keySource: source,
        healthCheckedAt: row.healthCheckedAt,
      };
    });
}

export async function getModel(ctx: AppContext, id: string): Promise<ModelView | undefined> {
  return (await listModels(ctx)).find((m) => m.id === id);
}

/** The key to use for a model: environment first, then the encrypted store. */
export async function resolveApiKey(
  ctx: AppContext,
  entry: ModelRegistryEntry,
): Promise<string | undefined> {
  const env = envKeyFor(ctx.config, entry.adapter);
  if (env) return env;
  if (!ctx.config.APP_SECRET) return undefined;
  const [row] = await ctx.db
    .select()
    .from(providerKeys)
    .where(eq(providerKeys.modelId, entry.id))
    .limit(1);
  if (!row) return undefined;
  const plain = decryptSecret(row.ciphertext, ctx.config.APP_SECRET);
  if (plain === null)
    ctx.logger.warn(
      { modelId: entry.id },
      'stored key could not be decrypted (APP_SECRET changed?)',
    );
  return plain ?? undefined;
}

export async function listRules(ctx: AppContext): Promise<RoutingRule[]> {
  const rows = await ctx.db.select().from(routingRules);
  return rows
    .sort((a, b) => a.priority - b.priority)
    .map((r) =>
      RoutingRule.parse({
        id: r.id,
        name: r.name,
        capability: r.capability,
        priority: r.priority,
        enabled: r.enabled,
        ...(r.presets ? { presets: r.presets } : {}),
        conditions: r.conditions,
        primary: r.primary,
        fallbacks: r.fallbacks,
      }),
    );
}

export async function budgetCaps(ctx: AppContext): Promise<Map<string, number>> {
  const rows = await ctx.db.select().from(providerBudgets);
  return new Map(rows.map((r) => [r.modelId, r.capPerDay]));
}

/**
 * Seed the registry and preset rules on startup. Only ids that do not exist yet are
 * added, so an admin's edits survive restarts. Self-hosted base URLs are filled from the
 * environment when they are still empty.
 */
export async function seedAi(ctx: AppContext): Promise<void> {
  const have = new Set(
    (await ctx.db.select({ id: modelRegistry.id }).from(modelRegistry)).map((r) => r.id),
  );
  const newModels = SEED_REGISTRY.filter((m) => !have.has(m.id));
  if (newModels.length > 0) {
    await ctx.db.insert(modelRegistry).values(
      newModels.map((m) => ({
        id: m.id,
        name: m.name,
        adapter: m.adapter,
        runsOn: m.runsOn,
        capability: m.capability,
        languages: m.languages,
        baseUrl: m.baseUrl,
        modelId: m.modelId,
        costPerUnit: m.costPerUnit,
        timeoutMs: m.timeoutMs,
        dataLeavesInfrastructure: m.dataLeavesInfrastructure,
        requiresKey: m.requiresKey,
        worksOffline: m.worksOffline,
        keyless: m.keyless,
        enabled: m.enabled,
        health: m.health,
        recentLatencyMs: m.recentLatencyMs,
      })),
    );
  }
  for (const [modelId, envName] of Object.entries(ENV_URL)) {
    const url = ctx.config[envName];
    if (typeof url === 'string' && modelId !== 'stt-whispercpp-server') {
      await ctx.db
        .update(modelRegistry)
        .set({ baseUrl: url })
        .where(and(eq(modelRegistry.id, modelId), isNull(modelRegistry.baseUrl)));
    }
  }
  // Pointing the app at a whisper.cpp server is an explicit choice by whoever runs it, so the
  // model is switched on once, when its address is first filled in. After that the admin decides.
  const whisperUrl = ctx.config.LOCAL_STT_WHISPER_URL;
  if (whisperUrl) {
    const [w] = await ctx.db
      .select({ baseUrl: modelRegistry.baseUrl })
      .from(modelRegistry)
      .where(eq(modelRegistry.id, 'stt-whispercpp-server'))
      .limit(1);
    if (w && w.baseUrl === null) {
      await ctx.db
        .update(modelRegistry)
        .set({ baseUrl: whisperUrl, enabled: true })
        .where(eq(modelRegistry.id, 'stt-whispercpp-server'));
    }
  }

  const haveRules = new Set(
    (await ctx.db.select({ id: routingRules.id }).from(routingRules)).map((r) => r.id),
  );
  const newRules = SEED_RULES.filter((r) => !haveRules.has(r.id));
  if (newRules.length > 0) {
    await ctx.db.insert(routingRules).values(
      newRules.map((r) => ({
        id: r.id,
        name: r.name,
        capability: r.capability,
        priority: r.priority,
        enabled: r.enabled,
        presets: r.presets ?? null,
        conditions: r.conditions as Record<string, unknown>,
        primary: r.primary,
        fallbacks: r.fallbacks,
      })),
    );
  }
}

/** Remove everything tied to a model (key, budget). Used when a custom model is deleted. */
export async function deleteModelData(ctx: AppContext, id: string): Promise<void> {
  await ctx.db.delete(providerKeys).where(eq(providerKeys.modelId, id));
  await ctx.db.delete(providerBudgets).where(eq(providerBudgets.modelId, id));
  await ctx.db.delete(modelRegistry).where(eq(modelRegistry.id, id));
}

export async function modelIdsExist(
  ctx: AppContext,
  ids: string[],
): Promise<{ missing: string[]; byId: Map<string, ModelRegistryEntry> }> {
  const all = await listModels(ctx);
  const byId = new Map(all.map((m) => [m.id, m]));
  return { missing: ids.filter((i) => !byId.has(i)), byId };
}
