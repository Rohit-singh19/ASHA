import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type {
  AuditEntry,
  DecisionRow,
  RoutingDecisionView,
  SimulateInput,
  UsageReport,
} from '@asha/api-client';
import { ApiError } from '@asha/api-client';
import { CLINICAL_REVIEW_STATUS, DANGER_THRESHOLDS } from '@asha/domain';
import type { RoutingRule, SettingsValues } from '@asha/domain';
import { BarList } from '../../components/charts/BarList';
import { DeskFrame, useGuard } from '../../components/desk/DeskFrame';
import { Icon } from '../../components/ui/Icon';
import { api, setAdminPin } from '../../session';
import { ModelCard } from './ModelCard';
import { InfoTooltip } from './InfoTooltip';
import { LANGUAGE_REGISTRY, CLINICAL_CONTEXT } from './constants';

type Tab = 'models' | 'routing' | 'decisions' | 'usage' | 'settings' | 'safety' | 'audit';

/** The programme admin's console. Everything here is also enforced by the server. */
export default function Admin() {
  const session = useGuard(['programme_admin']);
  const [tab, setTab] = useState<Tab>('models');
  const [gate, setGate] = useState<'checking' | 'pin' | 'open'>('checking');

  const check = useCallback(async () => {
    try {
      await api.adminModels();
      setGate('open');
    } catch (e) {
      if (e instanceof ApiError && e.code === 'ADMIN_PIN_REQUIRED') {
        setAdminPin(null);
        setGate('pin');
      } else setGate('open'); // other errors show inside the page
    }
  }, []);

  useEffect(() => {
    if (session) void check();
  }, [session, check]);

  if (!session) return null;
  if (gate === 'checking') return null;
  if (gate === 'pin') return <PinGate onDone={() => void check()} />;

  return (
    <DeskFrame
      title="Admin"
      subtitle="Models, routing, safety and settings"
      session={session}
      active={tab}
      onSelect={(id) => setTab(id as Tab)}
      items={[
        { id: 'models', label: 'Models', icon: 'key' },
        { id: 'routing', label: 'Routing', icon: 'route' },
        { id: 'decisions', label: 'Decisions', icon: 'list' },
        { id: 'usage', label: 'Usage', icon: 'chart' },
        { id: 'settings', label: 'Settings', icon: 'settings' },
        { id: 'safety', label: 'Safety', icon: 'shield' },
        { id: 'audit', label: 'Audit log', icon: 'log' },
      ]}
    >
      {tab === 'models' && <Models />}
      {tab === 'routing' && <Routing />}
      {tab === 'decisions' && <Decisions />}
      {tab === 'usage' && <Usage />}
      {tab === 'settings' && <Settings />}
      {tab === 'safety' && <Safety />}
      {tab === 'audit' && <Audit />}
    </DeskFrame>
  );
}

function PinGate({ onDone }: { onDone: () => void }) {
  const [pin, setPin] = useState('');
  const [bad, setBad] = useState(false);
  return (
    <form
      className="pin-box"
      onSubmit={(e) => {
        e.preventDefault();
        setAdminPin(pin);
        setBad(false);
        api
          .adminModels()
          .then(onDone)
          .catch(() => {
            setAdminPin(null);
            setBad(true);
          });
      }}
    >
      <Icon name="shield" size={40} />
      <h1>Admin PIN</h1>
      <p className="muted">
        This console changes how health data is processed, so it asks for a second code. The PIN
        stays in this tab only.
      </p>
      <label className="field">
        PIN
        <input type="password" autoFocus value={pin} onChange={(e) => setPin(e.target.value)} />
      </label>
      {bad && <div className="banner-warn">That PIN was not accepted.</div>}
      <button type="submit" className="btn primary" disabled={!pin}>
        Unlock
      </button>
    </form>
  );
}

/** Loads once, keeps the error visible, and gives the child a reload. */
function useLoad<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(() => {
    load()
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed to load.'));
  }, []);
  useEffect(reload, [reload]);
  return { data, error, reload };
}

function Section({ title, children, note }: { title: string; children: ReactNode; note?: string }) {
  return (
    <section className="card">
      <div className="card-head">
        <h2>{title}</h2>
      </div>
      {note && <p className="muted">{note}</p>}
      {children}
    </section>
  );
}

function Err({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <div className="admin-vault-banner warning" style={{ marginBottom: 16 }}>
      <div className="admin-vault-icon">
        <Icon name="warning" size={20} />
      </div>
      <div className="admin-vault-content">
        <div className="admin-vault-header">
          <strong>System Message</strong>
        </div>
        <p className="admin-vault-desc">{text}</p>
      </div>
    </div>
  );
}

function Toggle({
  on,
  label,
  onChange,
}: {
  on: boolean;
  label: string;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      className="modern-switch"
      onClick={() => onChange(!on)}
    >
      <span className="modern-switch-track">
        <span className="modern-switch-thumb" />
      </span>
      <span className="modern-switch-label">{label}</span>
    </button>
  );
}

// ---- Models ----------------------------------------------------------------------------------

function Models() {
  const { data, error, reload } = useLoad(() => api.adminModels());
  const [selectedLanguage, setSelectedLanguage] = useState<string>('all');

  const groups: {
    title: string;
    capability: string;
    icon: 'microphone' | 'list' | 'speaker';
    purpose: string;
  }[] = [
    {
      title: 'Listening (Speech to Text)',
      capability: 'stt',
      icon: 'microphone',
      purpose:
        'Converts spoken regional dialects and medical loanwords into clinical text during home visits.',
    },
    {
      title: 'Conversation (Clinical Extraction & Reasoning)',
      capability: 'conversation',
      icon: 'list',
      purpose:
        'Extracts vital readings (BP, hemoglobin, infant weight), flags triage danger signs, and summarizes visits.',
    },
    {
      title: 'Speaking (Text to Speech)',
      capability: 'tts',
      icon: 'speaker',
      purpose:
        'Synthesizes spoken guidance, voice confirmations, and alerts back to the health worker in her native dialect.',
    },
  ];

  const allModels = data?.models ?? [];
  const activeCount = allModels.filter((m) => m.enabled).length;
  const privateCount = allModels.filter((m) => !m.dataLeavesInfrastructure).length;
  const offlineCount = allModels.filter((m) => m.worksOffline).length;

  // Filter models by language
  const filterByLanguage = (m: (typeof allModels)[0]) => {
    if (selectedLanguage === 'all') return true;
    return m.languages.includes('*') || m.languages.includes(selectedLanguage);
  };

  // Top Indian launch languages for quick filter
  const filterLanguages = [
    { code: 'all', name: 'All Languages', native: 'सभी भाषाएं' },
    { code: 'hi', name: 'Hindi', native: 'हिन्दी' },
    { code: 'mr', name: 'Marathi', native: 'मराठी' },
    { code: 'bn', name: 'Bengali', native: 'বাংলা' },
    { code: 'te', name: 'Telugu', native: 'తెలుగు' },
    { code: 'ta', name: 'Tamil', native: 'தமிழ்' },
    { code: 'en', name: 'English', native: 'English' },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      <Err text={error} />

      {/* 1. Executive Fleet Overview Card */}
      <section className="admin-hero">
        <div className="admin-hero-top">
          <div className="admin-hero-title-group">
            <h2>
              <Icon name="key" size={22} /> AI & Voice Infrastructure Fleet
            </h2>
            <p>
              Manage speech-to-text, clinical reasoning, and synthesis engines for frontline ASHA
              workers. The routing engine dispatches traffic across local clinic servers, on-device
              engines, and cloud APIs to balance high regional accuracy with patient data
              sovereignty.
            </p>
          </div>
          <div className="admin-hero-badge">
            <Icon name="shield" size={14} /> DPDP Act & ABDM Aligned
          </div>
        </div>

        {/* Fleet KPI Grid */}
        <div className="admin-kpi-grid">
          <div className="admin-kpi-card">
            <div className="admin-kpi-icon brand">
              <Icon name="sliders" size={20} />
            </div>
            <div className="admin-kpi-meta">
              <span className="admin-kpi-value">{allModels.length}</span>
              <span className="admin-kpi-label">Registered Engines</span>
            </div>
          </div>

          <div className="admin-kpi-card">
            <div className="admin-kpi-icon success">
              <Icon name="check" size={20} />
            </div>
            <div className="admin-kpi-meta">
              <span className="admin-kpi-value">
                {activeCount} / {allModels.length}
              </span>
              <span className="admin-kpi-label">Active in Router</span>
            </div>
          </div>

          <div className="admin-kpi-card">
            <div className="admin-kpi-icon brand">
              <Icon name="shield" size={20} />
            </div>
            <div className="admin-kpi-meta">
              <span className="admin-kpi-value">{privateCount}</span>
              <span className="admin-kpi-label">Data Sovereign (Local)</span>
            </div>
          </div>

          <div className="admin-kpi-card">
            <div className="admin-kpi-icon pending">
              <Icon name="sync" size={20} />
            </div>
            <div className="admin-kpi-meta">
              <span className="admin-kpi-value">{offlineCount}</span>
              <span className="admin-kpi-label">Offline Capable</span>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Key Encryption Vault Banner (APP_SECRET) */}
      {data && !data.appSecretSet ? (
        <section className="admin-vault-banner warning" role="alert">
          <div className="admin-vault-icon">
            <Icon name="key" size={22} />
          </div>
          <div className="admin-vault-content">
            <div className="admin-vault-header">
              <strong>Master Encryption Key (<code>APP_SECRET</code>) Is Not Configured</strong>
              <span className="admin-vault-badge">Database Key Vault Inactive</span>
            </div>
            <p className="admin-vault-desc">
              External model keys pasted into this dashboard cannot be stored securely in the database
              because no encryption secret was detected. To protect your credentials, manual entry is
              temporarily locked. <strong>Why is this required?</strong> The server encrypts keys with
              AES-256-GCM before writing them to disk.
            </p>
            <p className="admin-vault-desc" style={{ marginTop: 6 }}>
              <strong>Remediation:</strong> Set <code>APP_SECRET=&lt;secure-random-phrase&gt;</code> in
              your server <code>.env</code> file and restart the service, or pass provider keys directly
              via system environment variables (e.g., <code>GEMINI_API_KEY</code>,{' '}
              <code>BHASHINI_API_KEY</code>). Self-hosted models like IndicConformer and whisper.cpp do
              not require API keys.
            </p>
          </div>
        </section>
      ) : data?.appSecretSet ? (
        <section className="admin-vault-banner success">
          <div className="admin-vault-icon">
            <Icon name="shield" size={20} />
          </div>
          <div className="admin-vault-content">
            <div className="admin-vault-header">
              <strong>Hardware-Grade Credential Vault Active</strong>
              <span className="admin-vault-badge">AES-256-GCM Enabled</span>
            </div>
            <p className="admin-vault-desc">
              The <code>APP_SECRET</code> encryption master key is loaded. Provider API keys saved
              through this console are securely encrypted at rest.
            </p>
          </div>
        </section>
      ) : null}

      {/* 3. Multi-Language Filter Toolbar */}
      <section className="admin-lang-toolbar">
        <div className="admin-lang-toolbar-label">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="12" cy="12" r="10" />
            <line x1="2" y1="12" x2="22" y2="12" />
            <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
          </svg>
          <span>Filter Engines by Language:</span>
          <InfoTooltip
            title="Why Multi-Language Support Matters"
            content={CLINICAL_CONTEXT.multilingualWhy}
          />
        </div>

        <div className="admin-lang-pills">
          {filterLanguages.map((fl) => {
            const isActive = selectedLanguage === fl.code;
            return (
              <button
                key={fl.code}
                type="button"
                className={`admin-lang-pill${isActive ? ' is-active' : ''}`}
                onClick={() => setSelectedLanguage(fl.code)}
              >
                <span>{fl.name}</span>
                <span className="pill-native">{fl.native}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* 4. Categorized Model Groups */}
      {groups.map((g) => {
        const groupModels = allModels.filter((m) => m.capability === g.capability);
        const filteredList = groupModels.filter(filterByLanguage);

        return groupModels.length === 0 ? null : (
          <section key={g.capability} className="admin-model-group">
            <div className="admin-model-group-head">
              <div>
                <div className="admin-group-title-row">
                  <span className="admin-group-icon-badge">
                    <Icon name={g.icon} size={18} />
                  </span>
                  <h2>{g.title}</h2>
                  <span className="admin-group-count">
                    {filteredList.length} of {groupModels.length} providers
                  </span>
                </div>
                <p className="admin-group-subtitle">{g.purpose}</p>
              </div>
            </div>

            {filteredList.length === 0 ? (
              <div
                style={{
                  padding: 24,
                  background: 'var(--card)',
                  borderRadius: 'var(--r-md)',
                  border: '1px dashed var(--line)',
                  color: 'var(--muted)',
                  textAlign: 'center',
                  fontSize: 14,
                }}
              >
                No {g.title.toLowerCase()} models currently configure explicit support for{' '}
                <strong>
                  {LANGUAGE_REGISTRY[selectedLanguage]?.name ?? selectedLanguage.toUpperCase()}
                </strong>
                . Clear the filter above to view all providers.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                {filteredList.map((m) => (
                  <ModelCard
                    key={m.id}
                    m={m}
                    appSecretSet={data?.appSecretSet ?? false}
                    onChanged={reload}
                  />
                ))}
              </div>
            )}
          </section>
        );
      })}

      {/* 5. Clinical Architecture & Data Governance FAQ Accordion */}
      <details className="admin-info-card">
        <summary>
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Icon name="shield" size={16} />
            <span>Clinical Architecture, Data Sovereignty & Routing FAQ</span>
          </span>
          <span style={{ fontSize: 12, color: 'var(--brand)' }}>Expand Guide ▾</span>
        </summary>
        <div className="admin-info-card-body">
          <div className="admin-info-col">
            <h4>
              <Icon name="shield" size={16} /> Patient Data Sovereignty (DPDP Act)
            </h4>
            <p>{CLINICAL_CONTEXT.privacyWhy}</p>
          </div>

          <div className="admin-info-col">
            <h4>
              <Icon name="route" size={16} /> Dynamic Multi-Model Routing
            </h4>
            <p>{CLINICAL_CONTEXT.routingWhy}</p>
          </div>

          <div className="admin-info-col">
            <h4>
              <Icon name="sync" size={16} /> Rural Offline Voice Resilience
            </h4>
            <p>
              When an ASHA worker travels to tribal or remote hamlets where 4G signals drop, the
              offline speech pack (WASM Whisper) activates automatically to record audio and triage
              danger signs locally. Visit drafts sync back safely once back in cellular range.
            </p>
          </div>
        </div>
      </details>
    </div>
  );
}

// ---- Routing ---------------------------------------------------------------------------------

function Routing() {
  const { data, error, reload } = useLoad(() => api.adminRouting());
  const [sim, setSim] = useState<SimulateInput>({
    capability: 'stt',
    intent: 'visit',
    language: 'hi',
    network: 'good',
    containsHealthData: true,
  });
  const [result, setResult] = useState<RoutingDecisionView | null>(null);
  const [simErr, setSimErr] = useState<string | null>(null);

  const run = () =>
    api
      .simulate(sim)
      .then((r) => {
        setResult(r.decision);
        setSimErr(null);
      })
      .catch((e: unknown) => setSimErr(e instanceof Error ? e.message : 'Simulation failed.'));

  const move = async (rule: RoutingRule, dir: -1 | 1) => {
    const same = (data?.rules ?? [])
      .filter((r) => r.capability === rule.capability)
      .sort((a, b) => a.priority - b.priority);
    const i = same.findIndex((r) => r.id === rule.id);
    const j = i + dir;
    if (j < 0 || j >= same.length) return;
    const ids = same.map((r) => r.id);
    [ids[i], ids[j]] = [ids[j] as string, ids[i] as string];
    await api.reorderRules(rule.capability, ids);
    reload();
  };

  return (
    <>
      <Err text={error} />
      <Section
        title="Routing simulator"
        note="Ask the router what it would do, with no real call made. Change one input at a time and watch the choice change."
      >
        <div className="form-grid">
          <Sel
            label="Capability"
            value={sim.capability}
            options={['stt', 'conversation', 'tts']}
            onChange={(v) => setSim({ ...sim, capability: v as SimulateInput['capability'] })}
          />
          <Sel
            label="Intent"
            value={sim.intent ?? 'visit'}
            options={['visit', 'emergency', 'help', 'onboarding']}
            onChange={(v) => setSim({ ...sim, intent: v as SimulateInput['intent'] })}
          />
          <Sel
            label="Language"
            value={sim.language ?? 'hi'}
            options={['hi', 'mr', 'en']}
            onChange={(v) => setSim({ ...sim, language: v })}
          />
          <Sel
            label="Network"
            value={sim.network ?? 'good'}
            options={['good', 'poor', 'none']}
            onChange={(v) => setSim({ ...sim, network: v as SimulateInput['network'] })}
          />
          <Sel
            label="Preset"
            value={sim.preset ?? data?.activePreset ?? 'cost_saver'}
            options={(data?.presets ?? []).map((p) => p.id)}
            onChange={(v) => setSim({ ...sim, preset: v as SimulateInput['preset'] })}
          />
        </div>
        <div className="row-flex" style={{ gap: 16, margin: '12px 0', flexWrap: 'wrap' }}>
          <Toggle
            on={sim.containsHealthData ?? true}
            label="Contains health data"
            onChange={(v) => setSim({ ...sim, containsHealthData: v })}
          />
          <Toggle
            on={sim.districtAllowsCloud ?? true}
            label="District allows cloud"
            onChange={(v) => setSim({ ...sim, districtAllowsCloud: v })}
          />
          <button type="button" className="btn primary" onClick={() => void run()}>
            <Icon name="route" size={18} /> Simulate
          </button>
        </div>
        <Err text={simErr} />
        {result && (
          <div className="rule-card" role="status">
            <strong>{result.primary ?? 'No model available'}</strong>
            <p>{result.reason}</p>
            {result.fallbacks.length > 0 && (
              <p className="muted">Then: {result.fallbacks.join(' → ')}</p>
            )}
            {result.rejected.length > 0 && (
              <ul className="muted">
                {result.rejected.map((r) => (
                  <li key={r.modelId}>
                    {r.modelId}: {r.why}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Section>

      <Section
        title="Rules"
        note={`Active preset: ${data?.activePreset ?? '…'}. Rules run top to bottom; the first match wins. Emergencies ignore the preset.`}
      >
        {(['stt', 'conversation', 'tts'] as const).map((cap) => (
          <div key={cap}>
            <h3>{cap.toUpperCase()}</h3>
            {(data?.rules ?? [])
              .filter((r) => r.capability === cap)
              .sort((a, b) => a.priority - b.priority)
              .map((r) => (
                <div key={r.id} className="rule-card">
                  <div
                    className="row-flex"
                    style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}
                  >
                    <strong>{r.name}</strong>
                    <span className="row-flex" style={{ gap: 8 }}>
                      <button
                        type="button"
                        className="btn small"
                        aria-label={`Move ${r.name} up`}
                        onClick={() => void move(r, -1)}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className="btn small"
                        aria-label={`Move ${r.name} down`}
                        onClick={() => void move(r, 1)}
                      >
                        ↓
                      </button>
                      <Toggle
                        on={r.enabled}
                        label={r.enabled ? 'On' : 'Off'}
                        onChange={(v) => void api.saveRule({ ...r, enabled: v }).then(reload)}
                      />
                    </span>
                  </div>
                  <p className="muted">
                    {r.primary}
                    {r.fallbacks.length ? ` → ${r.fallbacks.join(' → ')}` : ''}
                    {r.presets ? ` · presets: ${r.presets.join(', ')}` : ''}
                  </p>
                </div>
              ))}
          </div>
        ))}
      </Section>
    </>
  );
}

function Sel({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (v: string) => void;
}) {
  return (
    <label className="field">
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </label>
  );
}

// ---- Decisions, usage ------------------------------------------------------------------------

function Decisions() {
  const { data, error } = useLoad(() => api.decisions(50));
  return (
    <Section
      title="Recent routing decisions"
      note="Every real call records which model was chosen and why, with each attempt."
    >
      <Err text={error} />
      {data?.decisions.length === 0 && (
        <p className="muted">No decisions yet. They appear after the first voice turn.</p>
      )}
      <div className="scroll-x">
        <table className="tbl">
          <thead>
            <tr>
              <th>When</th>
              <th>Capability</th>
              <th>Intent</th>
              <th>Chosen</th>
              <th>Outcome</th>
            </tr>
          </thead>
          <tbody>
            {data?.decisions.map((d: DecisionRow) => (
              <tr key={d.id}>
                <td>{new Date(d.at).toLocaleTimeString()}</td>
                <td>{d.capability}</td>
                <td>{d.intent}</td>
                <td>{d.primary ?? 'none'}</td>
                <td className="muted">
                  {d.attempts?.map((a) => `${a.modelId}: ${a.outcome}`).join(' → ') ?? d.reason}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

function Usage() {
  const [days, setDays] = useState(7);
  const [data, setData] = useState<UsageReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api
      .usage(days)
      .then(setData)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Failed.'));
  }, [days]);
  return (
    <>
      <Err text={error} />
      <Section
        title="Calls per model"
        note={
          data?.costsAreEstimates
            ? 'Costs are estimates from unit prices that have not been verified against invoices.'
            : undefined
        }
      >
        <div className="row-flex" style={{ gap: 8, marginBottom: 12 }}>
          {[1, 7, 30].map((d) => (
            <button
              key={d}
              type="button"
              className="btn small"
              aria-pressed={days === d}
              onClick={() => setDays(d)}
            >
              {d === 1 ? 'Today' : `${d} days`}
            </button>
          ))}
        </div>
        {data && data.byModel.length === 0 && <p className="muted">No calls in this period.</p>}
        {data && data.byModel.length > 0 && (
          <BarList
            ariaLabel="Calls per model"
            items={data.byModel.map((m) => ({
              id: m.modelId,
              label: m.modelId,
              value: m.calls,
              sub: `${m.failures} failed · avg ${m.avgLatencyMs} ms · est. cost ${m.estimatedCost.toFixed(2)}`,
            }))}
          />
        )}
      </Section>
      <Section
        title="Daily budgets"
        note="A model that reaches its cap for the day is skipped and the next one in the chain takes over."
      >
        {Object.entries(data?.budgets ?? {}).map(([id, b]) => (
          <Budget key={id} id={id} cap={b.capPerDay} spent={b.spentToday} />
        ))}
        {data && Object.keys(data.budgets).length === 0 && <p className="muted">No budgets set.</p>}
      </Section>
    </>
  );
}

function Budget({ id, cap, spent }: { id: string; cap?: number; spent: number }) {
  const [v, setV] = useState(cap?.toString() ?? '');
  return (
    <div className="row-flex" style={{ gap: 12, flexWrap: 'wrap', marginBottom: 8 }}>
      <strong style={{ minWidth: 160 }}>{id}</strong>
      <span className="muted">spent today {spent.toFixed(2)}</span>
      <input
        aria-label={`Daily cap for ${id}`}
        type="number"
        min={0}
        value={v}
        onChange={(e) => setV(e.target.value)}
        style={{ width: 100 }}
      />
      <button
        type="button"
        className="btn small"
        onClick={() => void api.setBudget(id, v === '' ? null : Number(v))}
      >
        Save cap
      </button>
    </div>
  );
}

// ---- Settings, safety, audit -----------------------------------------------------------------

function Settings() {
  const { data, error, reload } = useLoad(() => api.adminSettings());
  const [draft, setDraft] = useState<SettingsValues | null>(null);
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    if (data) setDraft(structuredClone(data.current.values));
  }, [data]);

  if (!draft) return <Err text={error} />;
  const dirty = JSON.stringify(draft) !== JSON.stringify(data?.current.values);
  const set = (fn: (d: SettingsValues) => void) => {
    const next = structuredClone(draft);
    fn(next);
    setDraft(next);
  };

  return (
    <>
      <Err text={error} />
      <Section title="Privacy">
        <Toggle
          on={draft.privacy.districtAllowsCloud}
          label="Health data may go to cloud models"
          onChange={(v) => set((d) => (d.privacy.districtAllowsCloud = v))}
        />
        {!draft.privacy.districtAllowsCloud && (
          <div className="banner-warn">
            With cloud off, speech needs a self-hosted model. Until one is set up, the app falls
            back to typed input and on-device rules.
          </div>
        )}
        <Sel
          label="Routing preset"
          value={draft.privacy.routingPreset}
          options={['cost_saver', 'best_accuracy', 'privacy_first', 'low_network']}
          onChange={(v) =>
            set((d) => (d.privacy.routingPreset = v as SettingsValues['privacy']['routingPreset']))
          }
        />
      </Section>
      <Section
        title="Voice"
        note="These shape how patient the assistant is. Slower speakers may need a longer end-of-turn silence."
      >
        <div className="form-grid">
          <Num
            label="End-of-turn silence (ms)"
            value={draft.voice.endSilenceMs}
            min={500}
            max={5000}
            onChange={(n) => set((d) => (d.voice.endSilenceMs = n))}
          />
          <Num
            label="Speech threshold"
            value={draft.voice.speechThreshold}
            min={0.1}
            max={0.95}
            step={0.05}
            onChange={(n) => set((d) => (d.voice.speechThreshold = n))}
          />
          <Num
            label="Longest turn (ms)"
            value={draft.voice.maxTurnMs}
            min={5000}
            max={60000}
            step={1000}
            onChange={(n) => set((d) => (d.voice.maxTurnMs = n))}
          />
          <Num
            label="Speech rate"
            value={draft.voice.speechRate}
            min={0.5}
            max={1.5}
            step={0.1}
            onChange={(n) => set((d) => (d.voice.speechRate = n))}
          />
          <Num
            label="Shorter prompts after N visits"
            value={draft.voice.shortPromptAfterVisits}
            min={0}
            max={100}
            onChange={(n) => set((d) => (d.voice.shortPromptAfterVisits = n))}
          />
        </div>
      </Section>
      <Section title="Save">
        <label className="field">
          Note for the history (optional)
          <input type="text" value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <div className="row-flex" style={{ gap: 8, marginTop: 12 }}>
          <button
            type="button"
            className="btn primary"
            disabled={!dirty}
            onClick={() =>
              void api
                .saveSettings(draft, note || undefined)
                .then((r) => {
                  setMsg(`Saved as version ${r.version}.`);
                  setNote('');
                  reload();
                })
                .catch((e: unknown) => setMsg(e instanceof Error ? e.message : 'Could not save.'))
            }
          >
            Save changes
          </button>
          {dirty && (
            <button
              type="button"
              className="btn"
              onClick={() => setDraft(structuredClone(data?.current.values ?? draft))}
            >
              Discard
            </button>
          )}
        </div>
        {msg && <p role="status">{msg}</p>}
      </Section>
      <Section
        title="Version history"
        note="Every save is kept. Restoring creates a new version, so nothing is lost."
      >
        <table className="tbl">
          <tbody>
            {data?.versions.map((v) => (
              <tr key={v.version}>
                <td>v{v.version}</td>
                <td>{new Date(v.changedAt).toLocaleString()}</td>
                <td className="muted">{v.note ?? ''}</td>
                <td>
                  {v.version !== data.current.version && (
                    <button
                      type="button"
                      className="btn small"
                      onClick={() => void api.rollbackSettings(v.version).then(reload)}
                    >
                      Restore
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
    </>
  );
}

function Num({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (n: number) => void;
}) {
  return (
    <label className="field">
      {label}
      <input
        type="number"
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(e) => e.target.value !== '' && onChange(Number(e.target.value))}
      />
    </label>
  );
}

function Safety() {
  return (
    <>
      <div className="banner-warn">
        <strong>Clinical review status: {CLINICAL_REVIEW_STATUS}.</strong> The danger-sign rules
        below are a prototype. A qualified clinician must review them before any real use. They are
        code, not settings, so changing them goes through review.
      </div>
      <Section title="Blood pressure thresholds">
        <table className="tbl">
          <tbody>
            <tr>
              <td>Systolic at or above</td>
              <td className="num">{DANGER_THRESHOLDS.systolicHigh}</td>
            </tr>
            <tr>
              <td>Diastolic at or above</td>
              <td className="num">{DANGER_THRESHOLDS.diastolicHigh}</td>
            </tr>
          </tbody>
        </table>
      </Section>
      <Section
        title="Other signs checked on every visit"
        note="Each sign is matched on the phone and again on the server, so an offline visit still raises the same alert."
      >
        <ul>
          <li>Bleeding</li>
          <li>Fits</li>
          <li>Swelling together with high blood pressure</li>
          <li>Newborn not feeding</li>
          <li>High fever</li>
        </ul>
      </Section>
    </>
  );
}

function Audit() {
  const { data, error } = useLoad(() => api.auditLog(100));
  return (
    <Section
      title="Audit log"
      note="Who changed what. Entries cannot be edited or turned off from here."
    >
      <Err text={error} />
      <div className="scroll-x">
        <table className="tbl">
          <thead>
            <tr>
              <th>When</th>
              <th>Action</th>
              <th>Target</th>
              <th>Detail</th>
            </tr>
          </thead>
          <tbody>
            {data?.entries.map((e: AuditEntry) => (
              <tr key={e.id}>
                <td>{new Date(e.at).toLocaleString()}</td>
                <td>{e.action}</td>
                <td>{e.targetId ?? e.targetType}</td>
                <td className="mono muted">
                  {e.detail ? JSON.stringify(e.detail).slice(0, 80) : ''}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}
