import { z } from 'zod';
import { LanguageCode } from './languages';
import { Role } from './org';
import { BeneficiaryCategory, VisitTypeId } from './visit-types';
import { DANGER_CODES } from './danger';
import { Capability } from './routing';

/** Every record is scoped to the hierarchy so one deployment can serve many districts. */
const scoped = { orgPath: z.array(z.string()).min(1) };
const id = z.string().min(1);
const isoDate = z.string().datetime();

export const User = z.object({
  id,
  name: z.string(),
  role: Role,
  language: LanguageCode.default('hi'),
  ...scoped,
});
export type User = z.infer<typeof User>;

export const AshaProfile = z.object({
  userId: id,
  anmUserId: id.nullable(),
  villageId: id,
  /** Shared phones: the app asks who is using it; null until onboarding completes. */
  onboardedAt: isoDate.nullable(),
  shortPrompts: z.boolean().default(false),
  quietMode: z.boolean().default(false),
  speechRate: z.number().min(0.5).max(1.5).default(1),
  completedVisits: z.number().int().nonnegative().default(0),
});
export type AshaProfile = z.infer<typeof AshaProfile>;

export const Household = z.object({
  id,
  headName: z.string(),
  landmark: z.string().optional(),
  ...scoped,
});
export type Household = z.infer<typeof Household>;

export const Beneficiary = z.object({
  id,
  name: z.string(),
  category: BeneficiaryCategory,
  householdId: id.nullable(),
  ashaUserId: id,
  husbandName: z.string().optional(),
  expectedDeliveryDate: isoDate.optional(),
  dateOfBirth: isoDate.optional(),
  /** DPDP Act: beneficiary consent recorded before data is collected. */
  consentGiven: z.boolean().default(false),
  ...scoped,
});
export type Beneficiary = z.infer<typeof Beneficiary>;

export const Visit = z.object({
  /** Client-generated UUID: makes sync idempotent. */
  clientId: id,
  /** Corrections create a new version; visits are append-only (docs/adr/0002). */
  version: z.number().int().positive().default(1),
  supersedes: id.nullable().default(null),
  beneficiaryId: id,
  ashaUserId: id,
  visitType: VisitTypeId,
  fields: z.record(z.string(), z.union([z.number(), z.boolean()])),
  /** Reference to the transcript, never the audio. */
  transcriptRef: z.string().nullable().default(null),
  confidence: z.number().min(0).max(1).nullable().default(null),
  recordedAt: isoDate,
  ...scoped,
});
export type Visit = z.infer<typeof Visit>;

export const Alert = z.object({
  id,
  visitClientId: id,
  beneficiaryId: id,
  codes: z.array(z.enum(DANGER_CODES)).min(1),
  urgent: z.boolean(),
  status: z.enum(['open', 'handled']).default('open'),
  createdAt: isoDate,
  handledAt: isoDate.nullable().default(null),
  handledBy: id.nullable().default(null),
  ...scoped,
});
export type Alert = z.infer<typeof Alert>;

export const Emergency = z.object({
  id,
  ashaUserId: id,
  beneficiaryId: id.nullable(),
  problem: z.string().optional(),
  landmark: z.string().optional(),
  status: z.enum(['open', 'handled']).default('open'),
  raisedAt: isoDate,
  ...scoped,
});
export type Emergency = z.infer<typeof Emergency>;

export const IncentiveTask = z.object({
  id,
  ashaUserId: id,
  taskType: z.string(),
  /** Mock rates in the prototype; real rates come from the state programme. */
  amountRupees: z.number().nonnegative(),
  status: z.enum(['pending', 'complete', 'paid']),
  visitClientId: id.nullable(),
  month: z.string().regex(/^\d{4}-\d{2}$/),
  ...scoped,
});
export type IncentiveTask = z.infer<typeof IncentiveTask>;

export const Consent = z.object({
  id,
  beneficiaryId: id,
  purpose: z.string(),
  givenAt: isoDate,
  recordedBy: id,
  withdrawnAt: isoDate.nullable().default(null),
});
export type Consent = z.infer<typeof Consent>;

export const SettingsVersion = z.object({
  version: z.number().int().positive(),
  values: z.record(z.string(), z.unknown()),
  changedBy: id,
  changedAt: isoDate,
});
export type SettingsVersion = z.infer<typeof SettingsVersion>;

export const ProviderUsage = z.object({
  id,
  modelId: id,
  capability: Capability,
  at: isoDate,
  latencyMs: z.number().nonnegative(),
  success: z.boolean(),
  audioSeconds: z.number().nonnegative().optional(),
  tokens: z.number().int().nonnegative().optional(),
  estimatedCost: z.number().nonnegative().optional(),
});
export type ProviderUsage = z.infer<typeof ProviderUsage>;

export const RoutingDecisionRecord = z.object({
  id,
  at: isoDate,
  capability: Capability,
  primary: z.string().nullable(),
  fallbacks: z.array(z.string()),
  ruleId: z.string().nullable(),
  /** Human-readable, e.g. "used IndicConformer: preset Privacy first, language or, network good". */
  reason: z.string(),
});
export type RoutingDecisionRecord = z.infer<typeof RoutingDecisionRecord>;

export const AuditLog = z.object({
  id,
  at: isoDate,
  actorId: id,
  action: z.string(),
  targetType: z.string(),
  targetId: z.string().nullable(),
  /** Never contains health values; ids and field names only. */
  detail: z.record(z.string(), z.unknown()).optional(),
});
export type AuditLog = z.infer<typeof AuditLog>;

export const REVIEW_STATUSES = ['draft', 'needs-native-review', 'approved'] as const;
export const ReviewStatus = z.enum(REVIEW_STATUSES);
export type ReviewStatus = z.infer<typeof ReviewStatus>;

export const PromptTemplate = z.object({
  promptId: z.string(),
  language: LanguageCode,
  version: z.number().int().positive(),
  long: z.string(),
  short: z.string(),
  review: ReviewStatus,
});
export type PromptTemplate = z.infer<typeof PromptTemplate>;

export const AudioPackItem = z.object({
  promptId: z.string(),
  language: LanguageCode,
  version: z.number().int().positive(),
  url: z.string(),
  review: ReviewStatus,
});
export type AudioPackItem = z.infer<typeof AudioPackItem>;

export const EvalRun = z.object({
  id,
  modelId: id,
  language: LanguageCode,
  at: isoDate,
  wer: z.number().min(0),
  fieldAccuracy: z.number().min(0).max(1),
  p50LatencyMs: z.number().nonnegative(),
});
export type EvalRun = z.infer<typeof EvalRun>;
