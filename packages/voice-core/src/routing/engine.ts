import type {
  Capability,
  ModelRegistryEntry,
  NetworkQuality,
  Preset,
  RoutingIntent,
  RoutingRule,
} from '@asha/domain';

/**
 * Pure routing policy: request context + rules + registry => decision with a reason.
 * It is shared by client (device-tier choices) and server (self-hosted and cloud
 * choices), so both evaluate the same policy (docs/adr/0007).
 */

export interface RoutingRequest {
  capability: Capability;
  intent: RoutingIntent;
  /** Language the user chose. */
  language: string;
  /** Language actually detected, if different. */
  detectedLanguage?: string;
  network: NetworkQuality;
  /** Confidence of the previous attempt, for escalation to a stronger model. */
  previousConfidence?: number;
  /** Does this request carry health data (audio of a visit, names, readings)? */
  containsHealthData: boolean;
  /** District setting: may health data leave our infrastructure? */
  districtAllowsCloud: boolean;
  preset: Preset;
  userId?: string;
  /** Ids of the user's ASHA, ward, district, for group-targeted rules. */
  userGroups?: string[];
}

export interface Budget {
  /** Daily spend cap in the registry's cost unit. Absent = unlimited. */
  capPerDay?: number;
  spentToday: number;
}

export interface RoutingState {
  /** modelId -> budget. */
  budgets?: Record<string, Budget>;
  /** modelIds whose circuit breaker is currently open. */
  openCircuits?: string[];
}

export interface Rejection {
  modelId: string;
  why: string;
}

export interface RoutingDecision {
  capability: Capability;
  /** null = nothing usable right now: the UI should fall back to tap or text input. */
  primary: string | null;
  fallbacks: string[];
  ruleId: string | null;
  preset: Preset;
  /** Human-readable, logged for every decision. */
  reason: string;
  rejected: Rejection[];
}

export const PRESET_LABELS: Record<Preset, string> = {
  cost_saver: 'Cost saver',
  best_accuracy: 'Best accuracy',
  privacy_first: 'Privacy first',
  low_network: 'Low network',
};

/** Deterministic 0-99 bucket so an A/B split sends the same user to the same arm every time. */
export function splitBucket(userId: string, ruleId: string): number {
  let h = 2166136261;
  for (const ch of `${ruleId}:${userId}`) {
    h ^= ch.codePointAt(0) ?? 0;
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 100;
}

function supportsLanguage(m: ModelRegistryEntry, lang: string): boolean {
  return m.languages.includes('*') || m.languages.includes(lang);
}

/** Why a model cannot be used for this request, or null if it can. */
function ineligibleReason(
  m: ModelRegistryEntry,
  req: RoutingRequest,
  state: RoutingState,
): string | null {
  if (m.capability !== req.capability) return `not a ${req.capability} model`;
  if (!m.enabled) return 'disabled';
  if (m.requiresKey && !m.keySet) return 'key not set';
  if (m.health === 'down') return 'unhealthy';
  if (state.openCircuits?.includes(m.id)) return 'circuit open';
  if (!supportsLanguage(m, req.language)) return `no ${req.language} support`;
  if (req.network === 'none' && !m.worksOffline) return 'needs network';
  const budget = state.budgets?.[m.id];
  if (budget?.capPerDay !== undefined && budget.spentToday >= budget.capPerDay)
    return 'budget used up';
  if (m.dataLeavesInfrastructure) {
    if (req.preset === 'privacy_first' && req.intent !== 'emergency') {
      return 'preset Privacy first keeps data on our infrastructure';
    }
    if (req.containsHealthData && !req.districtAllowsCloud) {
      return 'district does not allow data to leave our infrastructure';
    }
  }
  return null;
}

function conditionsMatch(rule: RoutingRule, req: RoutingRequest): boolean {
  const c = rule.conditions;
  if (c.intents && !c.intents.includes(req.intent)) return false;
  if (c.languages && !c.languages.includes(req.language)) return false;
  if (c.networks && !c.networks.includes(req.network)) return false;
  if (c.containsHealthData !== undefined && c.containsHealthData !== req.containsHealthData)
    return false;
  if (c.previousConfidenceBelow !== undefined) {
    if (req.previousConfidence === undefined || req.previousConfidence >= c.previousConfidenceBelow)
      return false;
  }
  if (c.userGroups && !c.userGroups.some((g) => req.userGroups?.includes(g))) return false;
  if (c.splitPercent !== undefined) {
    if (!req.userId) return false;
    if (splitBucket(req.userId, rule.id) >= c.splitPercent) return false;
  }
  return true;
}

const latency = (m: ModelRegistryEntry): number => m.recentLatencyMs ?? Number.POSITIVE_INFINITY;

function describe(m: ModelRegistryEntry, req: RoutingRequest, via: string): string {
  const lang =
    req.detectedLanguage && req.detectedLanguage !== req.language
      ? `${req.language} (heard ${req.detectedLanguage})`
      : req.language;
  return `used ${m.name}: ${via}, language ${lang}, network ${req.network === 'good' ? 'good' : req.network}`;
}

/**
 * Decide which model handles this request.
 *
 * - Emergencies ignore the preset and rules: they take the fastest healthy eligible
 *   model. The district's data-residency setting still applies, because that is a
 *   legal boundary and not a tuning preference.
 * - Otherwise the first enabled rule (by priority) whose conditions match and which
 *   has at least one eligible model wins.
 * - Every chain ends with a keyless model when one is eligible, so the app always works.
 */
export function decideRoute(
  req: RoutingRequest,
  rules: readonly RoutingRule[],
  registry: readonly ModelRegistryEntry[],
  state: RoutingState = {},
): RoutingDecision {
  const byId = new Map(registry.map((m) => [m.id, m]));
  const rejected: Rejection[] = [];
  const seen = new Set<string>();
  const check = (m: ModelRegistryEntry): boolean => {
    const why = ineligibleReason(m, req, state);
    if (why && !seen.has(m.id)) {
      seen.add(m.id);
      rejected.push({ modelId: m.id, why });
    }
    return why === null;
  };
  const keylessTail = (exclude: string[]): string[] =>
    registry
      .filter(
        (m) => m.keyless && !exclude.includes(m.id) && m.capability === req.capability && check(m),
      )
      .map((m) => m.id);

  const done = (chain: string[], ruleId: string | null, via: string): RoutingDecision => {
    const [first, ...rest] = chain;
    const primary = first ? byId.get(first) : undefined;
    return {
      capability: req.capability,
      primary: first ?? null,
      fallbacks: rest,
      ruleId,
      preset: req.preset,
      reason: primary
        ? describe(primary, req, via) + (rest.length ? `; fallbacks ${rest.join(', ')}` : '')
        : `no ${req.capability} model available (${via}); use tap or text input`,
      rejected,
    };
  };

  if (req.intent === 'emergency') {
    const fastest = registry
      .filter((m) => m.capability === req.capability && check(m))
      .sort((a, b) => latency(a) - latency(b) || (a.keyless ? 1 : 0) - (b.keyless ? 1 : 0));
    const chain = fastest.map((m) => m.id);
    return done(chain, null, 'emergency: fastest healthy model, preset ignored');
  }

  const ordered = rules
    .filter((r) => r.enabled && r.capability === req.capability)
    .filter((r) => !r.presets || r.presets.includes(req.preset))
    .sort((a, b) => a.priority - b.priority);

  for (const rule of ordered) {
    if (!conditionsMatch(rule, req)) continue;
    const chain: string[] = [];
    for (const id of [rule.primary, ...rule.fallbacks]) {
      const m = byId.get(id);
      if (m && !chain.includes(id) && check(m)) chain.push(id);
    }
    if (chain.length === 0) continue;
    const full = [...chain, ...keylessTail(chain)];
    return done(full, rule.id, `rule "${rule.name}", preset ${PRESET_LABELS[req.preset]}`);
  }

  const tail = keylessTail([]);
  return done(tail, null, `no rule matched, preset ${PRESET_LABELS[req.preset]}; keyless default`);
}
