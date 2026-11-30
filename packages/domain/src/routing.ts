import { z } from 'zod';

export const CAPABILITIES = ['stt', 'conversation', 'tts'] as const;
export const Capability = z.enum(CAPABILITIES);
export type Capability = z.infer<typeof Capability>;

export const ADAPTERS = [
  'browser-webspeech',
  'whispercpp-wasm',
  'whispercpp-server',
  'indicconformer-server',
  'wispr',
  'bhashini',
  'rules',
  'anthropic',
  'google-gemini',
  'openai-compatible-llm',
  'audio-pack',
  'browser-tts',
  'indic-tts-server',
] as const;
export const AdapterType = z.enum(ADAPTERS);
export type AdapterType = z.infer<typeof AdapterType>;

export const RUNS_ON = ['device', 'self-hosted', 'cloud'] as const;
export const RunsOn = z.enum(RUNS_ON);
export type RunsOn = z.infer<typeof RunsOn>;

export const HEALTH_STATUSES = ['healthy', 'degraded', 'down', 'unknown'] as const;
export const HealthStatus = z.enum(HEALTH_STATUSES);
export type HealthStatus = z.infer<typeof HealthStatus>;

/** `*` in `languages` means every language. */
export const ModelRegistryEntry = z.object({
  id: z.string(),
  name: z.string(),
  adapter: AdapterType,
  runsOn: RunsOn,
  capability: Capability,
  languages: z.array(z.string()).min(1),
  baseUrl: z.string().nullable().default(null),
  /** Provider model ID. Stored here, never hard-coded in adapters. */
  modelId: z.string().nullable().default(null),
  /** Cost per unit (audio second or 1k tokens). null = not yet verified; treated as 0 for ranking. */
  costPerUnit: z.number().nonnegative().nullable().default(null),
  timeoutMs: z.number().int().positive(),
  /** True for cloud APIs: health data would leave our infrastructure. */
  dataLeavesInfrastructure: z.boolean(),
  /** Needs an API key to work. */
  requiresKey: z.boolean().default(false),
  keySet: z.boolean().default(false),
  /** Works with no network at all (on-device models, rules, audio packs). */
  worksOffline: z.boolean().default(false),
  /** Always available without keys: the end of every fallback chain. */
  keyless: z.boolean().default(false),
  enabled: z.boolean().default(true),
  health: HealthStatus.default('unknown'),
  recentLatencyMs: z.number().nonnegative().nullable().default(null),
});
export type ModelRegistryEntry = z.infer<typeof ModelRegistryEntry>;

export const PRESETS = ['cost_saver', 'best_accuracy', 'privacy_first', 'low_network'] as const;
export const Preset = z.enum(PRESETS);
export type Preset = z.infer<typeof Preset>;

export const ROUTING_INTENTS = ['visit', 'emergency', 'help', 'onboarding'] as const;
export const RoutingIntent = z.enum(ROUTING_INTENTS);
export type RoutingIntent = z.infer<typeof RoutingIntent>;

export const NETWORK_QUALITIES = ['none', 'poor', 'good'] as const;
export const NetworkQuality = z.enum(NETWORK_QUALITIES);
export type NetworkQuality = z.infer<typeof NetworkQuality>;

export const RoutingConditions = z.object({
  intents: z.array(RoutingIntent).optional(),
  languages: z.array(z.string()).optional(),
  networks: z.array(NetworkQuality).optional(),
  /** Match only when the previous attempt's confidence was below this (escalation). */
  previousConfidenceBelow: z.number().min(0).max(1).optional(),
  /** Match only when the request does / does not contain health data. */
  containsHealthData: z.boolean().optional(),
  /** Match only these groups (ids of ASHA, ward or district). */
  userGroups: z.array(z.string()).optional(),
  /** A/B split: deterministic share (0-100) of users this rule applies to. */
  splitPercent: z.number().min(0).max(100).optional(),
});
export type RoutingConditions = z.infer<typeof RoutingConditions>;

export const RoutingRule = z.object({
  id: z.string(),
  name: z.string(),
  capability: Capability,
  /** Lower runs first. */
  priority: z.number().int(),
  enabled: z.boolean().default(true),
  /** Rule only applies under these presets. Omitted = every preset. */
  presets: z.array(Preset).optional(),
  conditions: RoutingConditions.default({}),
  primary: z.string(),
  fallbacks: z.array(z.string()).default([]),
});
export type RoutingRule = z.infer<typeof RoutingRule>;
