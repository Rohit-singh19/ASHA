import { useState } from 'react';
import type { ReactNode } from 'react';
import type { AdminModel } from '@asha/api-client';
import { Icon } from '../../components/ui/Icon';
import { api } from '../../session';
import { InfoTooltip } from './InfoTooltip';
import { LANGUAGE_REGISTRY, MODEL_METADATA } from './constants';

/**
 * Plain-language setup help for providers that need configuration guidance.
 * Formatted for health administrators and IT personnel.
 */
function hint(m: AdminModel): { tone: 'info' | 'warn'; title: string; body: ReactNode } | null {
  if (m.adapter === 'whispercpp-server') {
    return {
      tone: 'info',
      title: 'Local High-Privacy Speech Setup',
      body: (
        <>
          <strong>Regional speech on your local hardware.</strong> Beneficiary health conversations
          never leave your network. Launch the local container using{' '}
          <code>npm run docker:up:ai</code> (first start downloads the ~181 MB quantized model), or
          specify a custom server address below. An API key is optional: whisper.cpp does not
          require authentication unless placed behind an API reverse proxy.
        </>
      ),
    };
  }
  if (m.adapter === 'google-gemini') {
    return {
      tone: 'warn',
      title: 'Google AI Studio Guidance & Data Privacy',
      body: (
        <>
          <strong>Tier & Clinical Governance:</strong> Obtain your API key at Google AI Studio. Note
          that on Google’s free tier, prompts may be logged to improve products; use a paid-tier key
          for live beneficiary healthcare data. Only patient clinical turn text and vitals are
          transmitted—raw voice audio is never sent.
        </>
      ),
    };
  }
  return null;
}

/**
 * One AI or Speech model engine card.
 * Redesigned for senior product engineering standards: clear purpose, visual hierarchy,
 * accessibility, multi-language coverage, and clinical data sovereignty context.
 */
export function ModelCard({
  m,
  appSecretSet,
  onChanged,
}: {
  m: AdminModel;
  appSecretSet: boolean;
  onChanged: () => void;
}) {
  const [key, setKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [address, setAddress] = useState(m.baseUrl ?? '');
  const [modelId, setModelId] = useState(m.modelId ?? '');
  const [showAllLanguages, setShowAllLanguages] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const [testResult, setTestResult] = useState<{
    status: 'idle' | 'running' | 'ok' | 'err';
    message: string;
    latencyMs?: number;
  }>({ status: 'idle', message: '' });

  const h = hint(m);
  const metadata = MODEL_METADATA[m.id];
  const keyAllowed = m.requiresKey || m.adapter === 'whispercpp-server';
  const editsAddress = m.runsOn === 'self-hosted' && m.adapter !== 'rules';
  const editsModel = m.runsOn === 'cloud' && m.capability === 'conversation';
  const ok = m.health === 'healthy';

  const run = async (fn: () => Promise<unknown>, doneMsg: string): Promise<void> => {
    setIsSaving(true);
    try {
      await fn();
      setTestResult({ status: 'ok', message: doneMsg });
      onChanged();
    } catch (e) {
      setTestResult({
        status: 'err',
        message: e instanceof Error ? e.message : 'Operation failed.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const test = async (live: boolean): Promise<void> => {
    setTestResult({ status: 'running', message: 'Testing endpoint connectivity and latency…' });
    try {
      const r = await api.testModel(m.id, live);
      setTestResult({
        status: r.ok ? 'ok' : 'err',
        message: `${r.ok ? 'Verified Online' : 'Check Failed'}: ${r.detail}`,
        latencyMs: r.latencyMs,
      });
      onChanged();
    } catch (e) {
      setTestResult({
        status: 'err',
        message: e instanceof Error ? e.message : 'Diagnostic test failed.',
      });
    }
  };

  // Language mapping
  const isUniversal = m.languages.includes('*');
  const languageList = isUniversal
    ? [LANGUAGE_REGISTRY['*'] ?? { code: '*', name: 'Universal', native: 'All Languages', region: 'All' }]
    : m.languages.map(
        (code) =>
          LANGUAGE_REGISTRY[code] ?? {
            code,
            name: code.toUpperCase(),
            native: code,
            region: 'Regional',
          },
      );

  const visibleLanguages = showAllLanguages ? languageList : languageList.slice(0, 5);
  const remainingCount = languageList.length - visibleLanguages.length;

  return (
    <article className={`model-card${m.enabled ? '' : ' is-off'}`}>
      {/* 1. Header & Quick Switch */}
      <header className="model-card-header">
        <div className="model-card-title-col">
          <span
            className={`model-pulse-dot ${m.health}`}
            title={`Health status: ${m.health}`}
            aria-hidden="true"
          />
          <div className="model-card-heading-wrap">
            <h3>
              {m.name}
              <span className="model-adapter-tag">{m.adapter}</span>
            </h3>
            <p className="model-purpose-text">
              {metadata?.summary ??
                `${m.capability.toUpperCase()} processing provider running on ${m.runsOn}.`}
            </p>
          </div>
        </div>

        {/* Accessible Switch Toggle */}
        <button
          type="button"
          role="switch"
          aria-checked={m.enabled}
          className="modern-switch"
          disabled={isSaving}
          title={m.enabled ? 'Click to disable model' : 'Click to enable model'}
          onClick={() =>
            void run(
              () => api.patchModel(m.id, { enabled: !m.enabled }),
              m.enabled ? 'Model deactivated.' : 'Model activated and available in routing.',
            )
          }
        >
          <span className="modern-switch-track">
            <span className="modern-switch-thumb" />
          </span>
          <span className="modern-switch-label">{m.enabled ? 'Active' : 'Disabled'}</span>
        </button>
      </header>

      {/* 2. Semantic Badges & Privacy Status */}
      <div className="model-badges-row">
        {/* Hosting Type */}
        <span
          className={`semantic-badge host-${m.runsOn}`}
          title={`Runs on ${m.runsOn} infrastructure`}
        >
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            {m.runsOn === 'self-hosted' && <path d="M4 6h16M4 12h16M4 18h16M7 6v.01M7 12v.01M7 18v.01" />}
            {m.runsOn === 'device' && <rect x="5" y="2" width="14" height="20" rx="3" />}
            {m.runsOn === 'cloud' && <path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z" />}
          </svg>
          {m.runsOn === 'self-hosted'
            ? 'Self-Hosted'
            : m.runsOn === 'device'
              ? 'On-Device (Edge)'
              : 'Cloud Service'}
          <InfoTooltip
            title="Hosting Environment"
            content={
              m.runsOn === 'self-hosted'
                ? 'Runs in a local Docker container or dedicated clinic server. Health data remains fully controlled on-premise.'
                : m.runsOn === 'device'
                  ? 'Runs directly in the ASHA worker’s browser using WebAssembly. Requires zero server compute.'
                  : 'Processed by an external cloud API. Requires internet access and district data governance clearance.'
            }
          />
        </span>

        {/* Data Sovereignty & Privacy Badge */}
        {!m.dataLeavesInfrastructure ? (
          <span className="semantic-badge data-safe">
            <Icon name="shield" size={13} />
            Stays on our servers
            <InfoTooltip
              title="Data Sovereignty: In-Network"
              content="Patient conversations and clinical symptoms remain inside your local server cluster. Meets DPDP Act & ABDM standards for confidential health records."
            />
          </span>
        ) : (
          <span className="semantic-badge data-cloud">
            <Icon name="warning" size={13} />
            Data leaves our servers
            <InfoTooltip
              title="Data Sovereignty: Cloud Transit"
              content="Audio or clinical text is sent across external provider APIs. The router excludes this model if 'District allows cloud' is turned off."
            />
          </span>
        )}

        {/* Offline Capability */}
        {m.worksOffline && (
          <span className="semantic-badge offline-yes">
            <Icon name="sync" size={13} />
            Works offline
            <InfoTooltip
              title="Offline Resilience"
              content="Enables ASHA workers to capture clinical visits and triage danger signs even in remote tribal or rural villages with zero mobile network."
            />
          </span>
        )}

        {/* Health status */}
        <span
          className={`semantic-badge health-${ok ? 'ok' : m.health === 'down' ? 'danger' : m.health === 'degraded' ? 'warn' : 'muted'}`}
        >
          Status: {m.health}
        </span>

        {/* Adapter Ready */}
        {!m.adapterAvailable && (
          <span className="semantic-badge health-muted">
            Adapter not built yet
            <InfoTooltip
              title="Engineering Status"
              content="This engine is registered in the architecture catalog, but the runtime driver is scheduled in an upcoming software update."
            />
          </span>
        )}
      </div>

      {/* 3. Multi-Language Coverage Widget */}
      <div className="model-lang-card">
        <div className="model-lang-head">
          <div className="model-lang-title">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="10" />
              <line x1="2" y1="12" x2="22" y2="12" />
              <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
            </svg>
            <span>Language Coverage</span>
            <InfoTooltip
              title="Why Multi-Language Support Matters"
              content="ASHA workers serve diverse communities speaking distinct regional Indian languages and code-mixed clinical vocabulary. The routing engine verifies language support before dispatching voice audio to this model."
            />
          </div>
          <span className="model-lang-count">
            {isUniversal ? 'Universal Dialect Support' : `${languageList.length} Indian Languages`}
          </span>
        </div>

        <div className="model-lang-grid">
          {visibleLanguages.map((lang) => (
            <span key={lang.code} className="model-lang-chip" title={`${lang.name} (${lang.region})`}>
              <strong>{lang.name}</strong>
              <span className="script">{lang.native}</span>
            </span>
          ))}

          {remainingCount > 0 && !showAllLanguages && (
            <button
              type="button"
              className="model-lang-toggle-btn"
              onClick={() => setShowAllLanguages(true)}
            >
              +{remainingCount} more dialects
            </button>
          )}

          {showAllLanguages && languageList.length > 5 && (
            <button
              type="button"
              className="model-lang-toggle-btn"
              onClick={() => setShowAllLanguages(false)}
            >
              Show less
            </button>
          )}
        </div>
      </div>

      {/* 4. Operational Metrics Strip */}
      <div className="model-metrics-strip">
        <div className="model-metric-item">
          <Icon name="clock" size={14} />
          <span>
            Timeout: <strong>{(m.timeoutMs / 1000).toFixed(1)}s</strong>
          </span>
        </div>
        <span className="model-metric-divider" />
        <div className="model-metric-item">
          <Icon name="chart" size={14} />
          <span>
            Recent Latency:{' '}
            <strong>{m.recentLatencyMs ? `${m.recentLatencyMs} ms` : 'Not tested yet'}</strong>
          </span>
        </div>
        <span className="model-metric-divider" />
        <div className="model-metric-item">
          <Icon name="rupee-coin" size={14} />
          <span>
            Estimated Cost:{' '}
            <strong>
              {m.costPerUnit !== null
                ? `₹${m.costPerUnit.toFixed(4)} / unit`
                : m.runsOn === 'self-hosted' || m.runsOn === 'device'
                  ? 'Free (Self-Hosted)'
                  : 'Pending verification'}
            </strong>
          </span>
        </div>
      </div>

      {/* 5. Setup Guidance Hints (Docker / AI Studio) */}
      {h && (
        <div className={`model-guidance-banner ${h.tone}`}>
          <div style={{ flexShrink: 0, marginTop: 2 }}>
            <Icon name={h.tone === 'warn' ? 'warning' : 'shield'} size={18} />
          </div>
          <div>
            <strong style={{ display: 'block', marginBottom: 2 }}>{h.title}</strong>
            {h.body}
          </div>
        </div>
      )}

      {/* 6. Editable Server Address & Model ID Form */}
      {(editsAddress || editsModel) && (
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
          {editsAddress && (
            <div className="admin-field-group">
              <label>
                Server Address (Base URL)
                <InfoTooltip
                  title="Local Endpoint URL"
                  content="The HTTP endpoint where the service container listens (e.g., http://localhost:8080 or http://whisper:8080). Leave empty to turn off."
                />
              </label>
              <div className="admin-field-input-wrap">
                <input
                  type="text"
                  placeholder="http://whisper:8080"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  onBlur={() => {
                    if (address !== (m.baseUrl ?? '')) {
                      void run(
                        () => api.patchModel(m.id, { baseUrl: address || null }),
                        'Server address updated.',
                      );
                    }
                  }}
                />
              </div>
              <span className="admin-field-helper">
                Local microservice listener. Changes take effect on next call without server restart.
              </span>
            </div>
          )}

          {editsModel && (
            <div className="admin-field-group">
              <label>
                Model Identifier
                <InfoTooltip
                  title="Provider Model Tag"
                  content="Exact model identifier specified by the cloud provider (e.g., gemini-1.5-flash-8b). Update when new efficient versions release."
                />
              </label>
              <div className="admin-field-input-wrap">
                <input
                  type="text"
                  placeholder="gemini-1.5-flash"
                  value={modelId}
                  onChange={(e) => setModelId(e.target.value)}
                  onBlur={() => {
                    if (modelId && modelId !== (m.modelId ?? '')) {
                      void run(() => api.patchModel(m.id, { modelId }), 'Model identifier saved.');
                    }
                  }}
                />
              </div>
              <span className="admin-field-helper">
                Matches provider’s catalog. No code changes or container redeployment needed.
              </span>
            </div>
          )}
        </div>
      )}

      {/* 7. API Key Credential Management */}
      {keyAllowed && (
        <div className="model-key-container">
          <div className="model-key-meta-row">
            <label style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink)' }}>
              API Authentication Key {m.requiresKey ? '(Required)' : '(Optional)'}
            </label>
            <span
              className={`model-key-status-badge ${
                m.keySource === 'env' ? 'env' : m.keySource === 'stored' ? 'stored' : 'missing'
              }`}
            >
              {m.keySource === 'env' && 'Loaded from Environment Variable'}
              {m.keySource === 'stored' && 'Encrypted in Database Vault (AES-256)'}
              {!m.keySource && 'No Key Configured'}
            </span>
          </div>

          <div className="model-key-controls">
            <div className="model-key-input-wrapper">
              <input
                type={showKey ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder={m.keySource ? '••••••••••••••••••••••••' : 'Paste API Key here…'}
                value={key}
                onChange={(e) => setKey(e.target.value)}
              />
              <button
                type="button"
                className="model-key-toggle-eye"
                aria-label={showKey ? 'Hide key' : 'Show key'}
                onClick={() => setShowKey((v) => !v)}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  {showKey ? (
                    <>
                      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                      <circle cx="12" cy="12" r="3" />
                    </>
                  ) : (
                    <>
                      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
                      <line x1="1" y1="1" x2="23" y2="23" />
                    </>
                  )}
                </svg>
              </button>
            </div>

            <button
              type="button"
              className="btn primary small"
              disabled={!key || !appSecretSet || isSaving}
              title={
                !appSecretSet
                  ? 'APP_SECRET is not configured on the server. Cannot encrypt keys in database.'
                  : 'Save key encrypted'
              }
              onClick={() =>
                void run(async () => {
                  await api.setModelKey(m.id, key);
                  setKey('');
                }, 'Key securely encrypted and stored. It will never be displayed in plaintext.')
              }
            >
              <Icon name="key" size={14} /> Save Key
            </button>

            {m.keySource === 'stored' && (
              <button
                type="button"
                className="btn small"
                disabled={isSaving}
                onClick={() => void run(() => api.removeModelKey(m.id), 'Key purged from vault.')}
              >
                Remove Key
              </button>
            )}
          </div>

          {!appSecretSet && (
            <small style={{ color: 'var(--pending-bg)', fontSize: 12 }}>
              ⚠ APP_SECRET is unset. Provide this key via environment variable instead.
            </small>
          )}
        </div>
      )}

      {/* 8. Diagnostics & Live Testing Toolbar */}
      <footer className="model-actions-row">
        <div className="model-test-buttons">
          <button
            type="button"
            className="btn small"
            disabled={testResult.status === 'running'}
            onClick={() => void test(false)}
          >
            <Icon name="check" size={15} /> Check Setup (Ping)
          </button>

          {(m.requiresKey || m.adapter === 'whispercpp-server') && (
            <button
              type="button"
              className="btn small"
              disabled={testResult.status === 'running'}
              onClick={() => void test(true)}
            >
              <Icon name="microphone" size={15} />
              {m.capability === 'stt' ? 'Live Speech Probe (Silent Audio)' : 'Live Inference Test'}
            </button>
          )}
        </div>

        {/* Dynamic Diagnostics Banner */}
        {testResult.status !== 'idle' && (
          <div
            className={`model-test-feedback ${
              testResult.status === 'running'
                ? 'pending'
                : testResult.status === 'ok'
                  ? 'working'
                  : 'failed'
            }`}
            role="status"
          >
            {testResult.status === 'running' && (
              <Icon name="sync" size={15} />
            )}
            {testResult.status === 'ok' && (
              <Icon name="check" size={15} />
            )}
            {testResult.status === 'err' && (
              <Icon name="warning" size={15} />
            )}
            <span>
              {testResult.message}
              {testResult.latencyMs !== undefined && ` (${testResult.latencyMs} ms)`}
            </span>
          </div>
        )}
      </footer>
    </article>
  );
}
