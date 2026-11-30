import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

/**
 * Every record that belongs to a place carries `org_path` (state..village ids), so
 * hierarchy scoping is a prefix comparison (packages/domain `canAccess`).
 */
const orgPath = () => text('org_path').array().notNull();
const ts = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });

export const orgUnits = pgTable('org_units', {
  id: text('id').primaryKey(),
  level: text('level').notNull(),
  parentId: text('parent_id'),
  name: text('name').notNull(),
});

export const users = pgTable('users', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  role: text('role').notNull(),
  language: text('language').notNull().default('hi'),
  orgPath: orgPath(),
});

export const ashaProfiles = pgTable('asha_profiles', {
  userId: text('user_id').primaryKey(),
  anmUserId: text('anm_user_id'),
  villageId: text('village_id').notNull(),
  onboardedAt: ts('onboarded_at'),
  shortPrompts: boolean('short_prompts').notNull().default(false),
  quietMode: boolean('quiet_mode').notNull().default(false),
  speechRate: real('speech_rate').notNull().default(1),
  completedVisits: integer('completed_visits').notNull().default(0),
});

export const households = pgTable('households', {
  id: text('id').primaryKey(),
  headName: text('head_name').notNull(),
  landmark: text('landmark'),
  orgPath: orgPath(),
});

export const beneficiaries = pgTable(
  'beneficiaries',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    category: text('category').notNull(),
    householdId: text('household_id'),
    ashaUserId: text('asha_user_id').notNull(),
    husbandName: text('husband_name'),
    expectedDeliveryDate: ts('expected_delivery_date'),
    dateOfBirth: ts('date_of_birth'),
    consentGiven: boolean('consent_given').notNull().default(false),
    orgPath: orgPath(),
  },
  (t) => [index('beneficiaries_asha_idx').on(t.ashaUserId)],
);

/** Append-only: a correction is a new row with `supersedes` set (docs/adr/0002). */
export const visits = pgTable(
  'visits',
  {
    clientId: text('client_id').primaryKey(),
    version: integer('version').notNull().default(1),
    supersedes: text('supersedes'),
    beneficiaryId: text('beneficiary_id').notNull(),
    ashaUserId: text('asha_user_id').notNull(),
    visitType: text('visit_type').notNull(),
    fields: jsonb('fields').$type<Record<string, number | boolean>>().notNull(),
    transcriptRef: text('transcript_ref'),
    confidence: real('confidence'),
    recordedAt: ts('recorded_at').notNull(),
    receivedAt: ts('received_at').notNull().defaultNow(),
    /** Computed by the server's own danger rules, never copied from the client. */
    dangerCodes: text('danger_codes').array().notNull().default([]),
    orgPath: orgPath(),
  },
  (t) => [
    index('visits_beneficiary_idx').on(t.beneficiaryId, t.recordedAt),
    index('visits_asha_idx').on(t.ashaUserId, t.recordedAt),
  ],
);

export const alerts = pgTable(
  'alerts',
  {
    id: text('id').primaryKey(),
    visitClientId: text('visit_client_id').notNull(),
    beneficiaryId: text('beneficiary_id').notNull(),
    codes: text('codes').array().notNull(),
    urgent: boolean('urgent').notNull(),
    status: text('status').notNull().default('open'),
    createdAt: ts('created_at').notNull().defaultNow(),
    handledAt: ts('handled_at'),
    handledBy: text('handled_by'),
    orgPath: orgPath(),
  },
  (t) => [uniqueIndex('alerts_visit_idx').on(t.visitClientId)],
);

export const emergencies = pgTable('emergencies', {
  id: text('id').primaryKey(),
  ashaUserId: text('asha_user_id').notNull(),
  beneficiaryId: text('beneficiary_id'),
  problem: text('problem'),
  landmark: text('landmark'),
  status: text('status').notNull().default('open'),
  raisedAt: ts('raised_at').notNull(),
  handledAt: ts('handled_at'),
  handledBy: text('handled_by'),
  orgPath: orgPath(),
});

export const incentiveTasks = pgTable(
  'incentive_tasks',
  {
    id: text('id').primaryKey(),
    ashaUserId: text('asha_user_id').notNull(),
    taskType: text('task_type').notNull(),
    amountRupees: real('amount_rupees').notNull(),
    status: text('status').notNull(),
    visitClientId: text('visit_client_id'),
    month: text('month').notNull(),
    orgPath: orgPath(),
  },
  (t) => [uniqueIndex('incentive_visit_task_idx').on(t.visitClientId, t.taskType)],
);

export const consents = pgTable('consents', {
  id: text('id').primaryKey(),
  beneficiaryId: text('beneficiary_id').notNull(),
  purpose: text('purpose').notNull(),
  givenAt: ts('given_at').notNull(),
  recordedBy: text('recorded_by').notNull(),
  withdrawnAt: ts('withdrawn_at'),
});

export const settingsVersions = pgTable('settings_versions', {
  version: integer('version').primaryKey(),
  values: jsonb('values').$type<Record<string, unknown>>().notNull(),
  changedBy: text('changed_by').notNull(),
  changedAt: ts('changed_at').notNull().defaultNow(),
  note: text('note'),
});

export const sessions = pgTable('sessions', {
  token: text('token').primaryKey(),
  userId: text('user_id').notNull(),
  createdAt: ts('created_at').notNull().defaultNow(),
});

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: text('id').primaryKey(),
    at: ts('at').notNull().defaultNow(),
    actorId: text('actor_id').notNull(),
    action: text('action').notNull(),
    targetType: text('target_type').notNull(),
    targetId: text('target_id'),
    /** Ids and field names only. Never health values. */
    detail: jsonb('detail').$type<Record<string, unknown>>(),
  },
  (t) => [index('audit_at_idx').on(t.at)],
);

// ---- AI layer (Phase 3) --------------------------------------------------------------

/** Model registry, edited in admin. Keys are NOT here: see provider_keys and the environment. */
export const modelRegistry = pgTable('model_registry', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  adapter: text('adapter').notNull(),
  runsOn: text('runs_on').notNull(),
  capability: text('capability').notNull(),
  languages: text('languages').array().notNull(),
  baseUrl: text('base_url'),
  modelId: text('model_id'),
  costPerUnit: real('cost_per_unit'),
  timeoutMs: integer('timeout_ms').notNull(),
  dataLeavesInfrastructure: boolean('data_leaves_infrastructure').notNull(),
  requiresKey: boolean('requires_key').notNull().default(false),
  worksOffline: boolean('works_offline').notNull().default(false),
  keyless: boolean('keyless').notNull().default(false),
  enabled: boolean('enabled').notNull().default(true),
  health: text('health').notNull().default('unknown'),
  healthCheckedAt: ts('health_checked_at'),
  recentLatencyMs: real('recent_latency_ms'),
});

export const routingRules = pgTable('routing_rules', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  capability: text('capability').notNull(),
  priority: integer('priority').notNull(),
  enabled: boolean('enabled').notNull().default(true),
  presets: text('presets').array(),
  conditions: jsonb('conditions').$type<Record<string, unknown>>().notNull(),
  primary: text('primary_model').notNull(),
  fallbacks: text('fallbacks').array().notNull().default([]),
});

export const providerBudgets = pgTable('provider_budgets', {
  modelId: text('model_id').primaryKey(),
  /** Daily spend cap in the registry's cost unit. */
  capPerDay: real('cap_per_day').notNull(),
});

/** API keys stored by an admin, encrypted with APP_SECRET (AES-256-GCM). Never returned. */
export const providerKeys = pgTable('provider_keys', {
  modelId: text('model_id').primaryKey(),
  ciphertext: text('ciphertext').notNull(),
  updatedBy: text('updated_by').notNull(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
});

export const providerUsage = pgTable(
  'provider_usage',
  {
    id: text('id').primaryKey(),
    modelId: text('model_id').notNull(),
    capability: text('capability').notNull(),
    at: ts('at').notNull().defaultNow(),
    latencyMs: integer('latency_ms').notNull(),
    success: boolean('success').notNull(),
    audioSeconds: real('audio_seconds'),
    tokens: integer('tokens'),
    estimatedCost: real('estimated_cost'),
    /** A short code like "timeout" or "http_500". Never provider text, which may echo user data. */
    errorCode: text('error_code'),
  },
  (t) => [index('usage_model_at_idx').on(t.modelId, t.at)],
);

export const routingDecisions = pgTable(
  'routing_decisions',
  {
    id: text('id').primaryKey(),
    at: ts('at').notNull().defaultNow(),
    capability: text('capability').notNull(),
    intent: text('intent').notNull(),
    preset: text('preset').notNull(),
    primary: text('primary_model'),
    fallbacks: text('fallbacks').array().notNull().default([]),
    ruleId: text('rule_id'),
    reason: text('reason').notNull(),
    rejected: jsonb('rejected').$type<{ modelId: string; why: string }[]>().notNull(),
    attempts: jsonb('attempts').$type<unknown[]>(),
  },
  (t) => [index('decisions_at_idx').on(t.at)],
);
