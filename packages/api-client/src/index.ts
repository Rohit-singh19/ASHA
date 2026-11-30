import type {
  DangerSign,
  ModelRegistryEntry,
  NetworkQuality,
  RoutingIntent,
  RoutingRule,
  SettingsValues,
  VisitFields,
} from '@asha/domain';

/**
 * Typed client for the ASHA Saathi API, shared by the web app and (later) React Native.
 * `fetch` and the token source are injected, so it runs anywhere and tests need no network.
 */

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    /** True when the request never got an answer (offline, DNS, reset): safe to retry later. */
    readonly network = false,
  ) {
    super(message);
  }
}

export interface ApiClientOptions {
  baseUrl?: string;
  fetch?: typeof fetch;
  getToken: () => string | null;
  /** The admin PIN, sent on admin endpoints when the server requires one. */
  getAdminPin?: () => string | null;
  /** Called on 401 so the app can send the user back to sign in. */
  onUnauthorized?: () => void;
}

export interface SessionUser {
  id: string;
  name: string;
  role: string;
  language: string;
  orgPath: string[];
}
export interface DemoUser {
  id: string;
  name: string;
  role: string;
  language: string;
}
export interface PublicModel {
  name: string;
  capability: string;
  runsOn: string;
  requiresKey: boolean;
  keySet: boolean;
  dataLeavesInfrastructure: boolean;
}
export interface PublicConfig {
  settingsVersion: number;
  settings: SettingsValues;
  keys: Record<string, boolean>;
  models: PublicModel[];
}
export interface Policy {
  registry: ModelRegistryEntry[];
  rules: RoutingRule[];
  preset: SettingsValues['privacy']['routingPreset'];
  districtAllowsCloud: boolean;
}
export interface BeneficiaryDto {
  id: string;
  name: string;
  category: 'pregnant' | 'newborn' | 'child';
  village: string | null;
  husbandName: string | null;
  consentGiven: boolean;
  ashaUserId: string;
}
export interface DueItem {
  beneficiaryId: string;
  name: string;
  category: string;
  village: string | null;
  lastVisitAt: string | null;
  daysSinceLastVisit: number | null;
  overdue: boolean;
}
export interface IncentiveTaskDto {
  id: string;
  taskType: string;
  amountRupees: number;
  status: 'pending' | 'complete' | 'paid';
}
export interface IncentiveSummary {
  month: string;
  mock: boolean;
  tasks: IncentiveTaskDto[];
  completeRupees: number;
  paidRupees: number;
  pendingRupees: number;
  totalRupees: number;
}
export interface AshaProfile {
  userId: string;
  onboarded: boolean;
  shortPrompts: boolean;
  quietMode: boolean;
  speechRate: number;
  completedVisits: number;
}

export interface VisitPayload {
  clientId: string;
  beneficiaryId: string;
  visitType: string;
  fields: VisitFields;
  recordedAt: string;
  transcriptRef?: string;
  confidence?: number;
}
export interface EmergencyPayload {
  id: string;
  beneficiaryId?: string | null;
  problem?: string;
  landmark?: string;
  raisedAt?: string;
}
export interface ConsentPayload {
  id: string;
  beneficiaryId: string;
  purpose?: string;
  givenAt?: string;
}
export interface SyncBatch {
  visits: VisitPayload[];
  emergencies: EmergencyPayload[];
  consents: ConsentPayload[];
}
export interface ItemResult {
  id: string;
  status: 'created' | 'duplicate' | 'rejected';
  error?: { code: string; message: string };
}
export interface SyncResponse {
  results: { visits: ItemResult[]; emergencies: ItemResult[]; consents: ItemResult[] };
  refreshed: {
    beneficiaries: BeneficiaryDto[];
    dueList: DueItem[];
    alerts: { id: string; status: string; handledAt: string | null }[];
  };
}

export interface TranscribeRequest {
  /** Base64 of a 16 kHz mono 16-bit PCM WAV. */
  audio: string;
  language: string;
  hints?: string[];
  intent?: RoutingIntent;
  network?: NetworkQuality;
  previousConfidence?: number;
}
export type TranscribeResponse =
  | {
      text: string;
      confidence: number | null;
      language: string;
      modelId: string;
      decisionId: string;
    }
  | {
      text: null;
      fallback: 'device' | 'tap_input';
      deviceModels: string[];
      decisionId: string;
      reason: string;
    };

export interface TurnResponse {
  response: {
    extractedFields: VisitFields;
    nextUtterance: string | null;
    promptId: string | null;
    intent: string;
    confidence: number;
  };
  danger: DangerSign[];
  modelId: string;
}

// ---- ANM dashboard ---------------------------------------------------------------------------

export interface AlertDto {
  id: string;
  visitClientId: string;
  beneficiaryId: string;
  beneficiaryName: string;
  category: string;
  ashaName: string;
  village: string | null;
  codes: string[];
  urgent: boolean;
  status: 'open' | 'handled';
  createdAt: string;
  handledAt: string | null;
  handledBy: string | null;
  /** The readings behind the alert, so it can be triaged at a glance. */
  fields: VisitFields;
  visitAt: string;
}
export interface EmergencyDto {
  id: string;
  ashaName: string;
  beneficiaryName: string | null;
  village: string | null;
  problem: string | null;
  landmark: string | null;
  status: 'open' | 'handled';
  raisedAt: string;
}
export interface AshaSummary {
  id: string;
  name: string;
  visitsToday: number;
  dueToday: number;
  overdue: number;
  openAlerts: number;
  incentiveRupees: number;
  incentivePendingRupees: number;
}
export interface DashboardSummary {
  generatedAt: string;
  incentivesAreMock: boolean;
  openAlerts: number;
  openUrgentAlerts: number;
  openEmergencies: number;
  ashas: AshaSummary[];
  lowConfidenceVisits: {
    clientId: string;
    beneficiaryId: string;
    ashaUserId: string;
    confidence: number | null;
    recordedAt: string;
  }[];
}
export interface VisitRow {
  clientId: string;
  version: number;
  visitType: string;
  fields: VisitFields;
  recordedAt: string;
  dangerCodes: string[];
  confidence: number | null;
}
export interface BeneficiaryDetail {
  beneficiary: BeneficiaryDto & { expectedDeliveryDate: string | null };
  visits: VisitRow[];
}

// ---- Admin -----------------------------------------------------------------------------------

export interface AdminModel extends ModelRegistryEntry {
  keySource: 'env' | 'stored' | null;
  healthCheckedAt: string | null;
  budget: { capPerDay?: number; spentToday: number } | null;
  adapterAvailable: boolean;
}
export interface RoutingDecisionView {
  capability: string;
  primary: string | null;
  fallbacks: string[];
  ruleId: string | null;
  preset: string;
  reason: string;
  rejected: { modelId: string; why: string }[];
}
export interface SimulateInput {
  capability: 'stt' | 'conversation' | 'tts';
  intent?: RoutingIntent;
  language?: string;
  network?: NetworkQuality;
  previousConfidence?: number;
  containsHealthData?: boolean;
  districtAllowsCloud?: boolean;
  preset?: 'cost_saver' | 'best_accuracy' | 'privacy_first' | 'low_network';
}
export interface DecisionRow {
  id: string;
  at: string;
  capability: string;
  intent: string;
  preset: string;
  primary: string | null;
  fallbacks: string[];
  reason: string;
  attempts: { modelId: string; outcome: string; ms?: number; code?: string }[] | null;
}
export interface UsageReport {
  days: number;
  costsAreEstimates: boolean;
  byModel: {
    modelId: string;
    calls: number;
    failures: number;
    avgLatencyMs: number;
    audioSeconds: number;
    tokens: number;
    estimatedCost: number;
  }[];
  byDay: { day: string; modelId: string; calls: number; failures: number; estimatedCost: number }[];
  budgets: Record<string, { capPerDay?: number; spentToday: number }>;
}
export interface SettingsVersionRow {
  version: number;
  values: SettingsValues;
  changedBy: string;
  changedAt: string;
  note: string | null;
}
export interface AuditEntry {
  id: string;
  at: string;
  actorId: string;
  action: string;
  targetType: string;
  targetId: string | null;
  detail: Record<string, unknown> | null;
}

export class ApiClient {
  private f: typeof fetch;
  constructor(private opts: ApiClientOptions) {
    // Bind: calling a detached `window.fetch` throws "Illegal invocation" in browsers.
    this.f = opts.fetch ?? ((...args) => fetch(...args));
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const token = this.opts.getToken();
    const pin = path.startsWith('/admin') ? this.opts.getAdminPin?.() : null;
    let res: Response;
    try {
      res = await this.f(`${this.opts.baseUrl ?? ''}/api${path}`, {
        method,
        headers: {
          ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
          ...(token ? { authorization: `Bearer ${token}` } : {}),
          ...(pin ? { 'x-admin-pin': pin } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
    } catch {
      throw new ApiError(0, 'NETWORK', 'No network.', true);
    }
    if (res.status === 204) return undefined as T;
    const data: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      const err = (data as { error?: { code?: string; message?: string } } | null)?.error;
      if (res.status === 401) this.opts.onUnauthorized?.();
      // A gateway error from a proxy or restarting server is the network's fault, not the request's.
      const transient = res.status === 502 || res.status === 503 || res.status === 504;
      throw new ApiError(
        res.status,
        err?.code ?? `HTTP_${res.status}`,
        err?.message ?? 'Request failed.',
        transient,
      );
    }
    return data as T;
  }

  config = () => this.request<PublicConfig>('GET', '/config');
  demoUsers = () => this.request<{ users: DemoUser[] }>('GET', '/auth/demo-users');
  demoLogin = (userId: string) =>
    this.request<{ token: string; user: SessionUser }>('POST', '/auth/demo', { userId });
  me = () => this.request<{ user: SessionUser }>('GET', '/auth/me');
  logout = () => this.request<void>('POST', '/auth/logout');
  orgTree = () =>
    this.request<{ units: { id: string; level: string; name: string }[] }>('GET', '/org/tree');
  policy = () => this.request<Policy>('GET', '/ai/policy');
  beneficiaries = () => this.request<{ beneficiaries: BeneficiaryDto[] }>('GET', '/beneficiaries');
  dueList = (ashaId: string) =>
    this.request<{ dueList: DueItem[] }>('GET', `/ashas/${ashaId}/due-list`);
  incentives = (ashaId: string, month?: string) =>
    this.request<IncentiveSummary>(
      'GET',
      `/ashas/${ashaId}/incentives${month ? `?month=${month}` : ''}`,
    );
  profile = (ashaId: string) => this.request<AshaProfile>('GET', `/ashas/${ashaId}/profile`);
  patchProfile = (
    ashaId: string,
    patch: Partial<Omit<AshaProfile, 'userId' | 'completedVisits'>>,
  ) => this.request<AshaProfile>('PATCH', `/ashas/${ashaId}/profile`, patch);
  sync = (batch: SyncBatch) => this.request<SyncResponse>('POST', '/sync', batch);
  patchEmergency = (
    id: string,
    patch: { beneficiaryId?: string; problem?: string; landmark?: string },
  ) => this.request<unknown>('PATCH', `/emergencies/${id}`, patch);
  transcribe = (req: TranscribeRequest) =>
    this.request<TranscribeResponse>('POST', '/voice/transcribe', req);
  conversationTurn = (body: unknown) =>
    this.request<TurnResponse>('POST', '/conversation/turn', body);

  // ---- ANM dashboard
  dashboardSummary = () => this.request<DashboardSummary>('GET', '/dashboard/summary');
  alerts = (status?: 'open' | 'handled') =>
    this.request<{ alerts: AlertDto[] }>('GET', `/alerts${status ? `?status=${status}` : ''}`);
  handleAlert = (id: string) => this.request<unknown>('POST', `/alerts/${id}/handle`);
  emergencies = () => this.request<{ emergencies: EmergencyDto[] }>('GET', '/emergencies');
  handleEmergency = (id: string) => this.request<unknown>('POST', `/emergencies/${id}/handle`);
  beneficiary = (id: string) => this.request<BeneficiaryDetail>('GET', `/beneficiaries/${id}`);

  // ---- Admin
  adminSession = () => this.request<{ pinRequired: boolean }>('GET', '/admin/session');
  adminModels = () =>
    this.request<{ models: AdminModel[]; appSecretSet: boolean }>('GET', '/admin/models');
  patchModel = (
    id: string,
    patch: Partial<
      Pick<
        ModelRegistryEntry,
        'enabled' | 'timeoutMs' | 'costPerUnit' | 'name' | 'baseUrl' | 'modelId'
      >
    >,
  ) => this.request<{ model: AdminModel }>('PATCH', `/admin/models/${id}`, patch);
  testModel = (id: string, live = false) =>
    this.request<{ ok: boolean; detail: string; latencyMs: number }>(
      'POST',
      `/admin/models/${id}/test${live ? '?live=true' : ''}`,
    );
  setModelKey = (id: string, key: string) =>
    this.request<{ keySet: boolean; keySource: string | null }>('PUT', `/admin/models/${id}/key`, {
      key,
    });
  removeModelKey = (id: string) => this.request<void>('DELETE', `/admin/models/${id}/key`);
  setBudget = (modelId: string, capPerDay: number | null) =>
    this.request<unknown>('PUT', `/admin/budgets/${modelId}`, { capPerDay });
  adminRouting = () =>
    this.request<{
      rules: RoutingRule[];
      presets: { id: string; label: string; description: string }[];
      activePreset: string;
    }>('GET', '/admin/routing');
  saveRule = (rule: RoutingRule) =>
    this.request<unknown>('PUT', `/admin/routing/rules/${rule.id}`, rule);
  reorderRules = (capability: string, ids: string[]) =>
    this.request<unknown>('POST', '/admin/routing/reorder', { capability, ids });
  simulate = (input: SimulateInput) =>
    this.request<{ request: unknown; decision: RoutingDecisionView }>(
      'POST',
      '/admin/routing/simulate',
      input,
    );
  decisions = (limit = 50) =>
    this.request<{ decisions: DecisionRow[] }>('GET', `/admin/routing/decisions?limit=${limit}`);
  usage = (days = 7) => this.request<UsageReport>('GET', `/admin/usage?days=${days}`);
  adminSettings = () =>
    this.request<{
      current: { version: number; values: SettingsValues };
      versions: SettingsVersionRow[];
    }>('GET', '/admin/settings');
  saveSettings = (values: SettingsValues, note?: string) =>
    this.request<{ version: number }>('PUT', '/admin/settings', {
      values,
      ...(note ? { note } : {}),
    });
  rollbackSettings = (version: number) =>
    this.request<{ version: number }>('POST', '/admin/settings/rollback', { version });
  auditLog = (limit = 100) =>
    this.request<{ entries: AuditEntry[] }>('GET', `/admin/audit-log?limit=${limit}`);
}
