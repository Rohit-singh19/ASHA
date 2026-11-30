import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { AlertDto, AshaSummary, BeneficiaryDetail, EmergencyDto } from '@asha/api-client';
import type { IconName } from '@asha/design-tokens';
import { DANGER_THRESHOLDS } from '@asha/domain';
import { Icon } from '../../components/ui/Icon';
import { LineChart } from '../../components/charts/LineChart';
import type { Series } from '../../components/charts/LineChart';
import { DeskFrame, useGuard } from '../../components/desk/DeskFrame';
import { api } from '../../session';
import { ageLabel, isLate, minutesSince, triageOrder } from './live';
import { useDashboard } from './useDashboard';

type Tab = 'triage' | 'ashas' | 'review';

const DANGER_TEXT: Record<string, string> = {
  high_bp: 'High blood pressure',
  swelling_with_high_bp: 'Swelling with high BP',
  bleeding: 'Maternal bleeding',
  fits: 'Eclampsia / Fits',
  newborn_not_feeding: 'Newborn not feeding',
  high_fever: 'High fever',
};

/** The ANM's clinical command desk: high-risk triage, maternal vitals and ASHA team supervision. */
export default function Dashboard() {
  const session = useGuard(['anm', 'programme_admin']);
  const { data, live, error, fresh, handleAlert, handleEmergency } = useDashboard(!!session);
  const [tab, setTab] = useState<Tab>('triage');
  const [now, setNow] = useState(() => new Date());
  const [openId, setOpenId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Ages tick every 30 s without another fetch
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(t);
  }, []);

  if (!session) return null;

  const openAlerts = triageOrder(data?.open ?? []);
  const openEm = (data?.emergencies ?? []).filter((e) => e.status === 'open');

  const act = async (a: AlertDto) => {
    const ok = await handleAlert(a.id);
    setToast(
      ok
        ? `Alert acknowledged: ${a.beneficiaryName} marked as handled.`
        : 'Network error. The alert was restored to active triage.',
    );
    window.setTimeout(() => setToast(null), 4000);
  };

  return (
    <DeskFrame
      title="ANM Clinical Desk"
      subtitle={
        data
          ? `Sub-Centre Rajpur · Telemetry synced ${data.loadedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`
          : 'Connecting to facility stream…'
      }
      session={session}
      active={tab}
      onSelect={(id) => setTab(id as Tab)}
      items={[
        {
          id: 'triage',
          label: 'Danger Triage',
          icon: 'bell',
          count: openAlerts.length + openEm.length,
        },
        { id: 'ashas', label: 'Field Staff (ASHAs)', icon: 'users' },
        {
          id: 'review',
          label: 'Audio Audit',
          icon: 'list',
          count: data?.summary.lowConfidenceVisits.length,
        },
      ]}
      extraLinks={
        session.user.role === 'anm' ? [] : [{ label: 'Admin Console', icon: 'settings', to: '/admin' }]
      }
      right={
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span className={`live ${live === 'live' ? 'on' : 'off'}`} role="status">
            <i />
            {live === 'live'
              ? 'Real-Time SSE'
              : live === 'connecting'
                ? 'Connecting…'
                : 'Offline (Checking every 30s)'}
          </span>
        </div>
      }
    >
      {error && (
        <div className="banner-warn" style={{ padding: 12, borderRadius: 'var(--r-md)', background: 'var(--pending-soft)', border: '1px solid var(--pending-soft-border)', color: 'var(--pending-bg)' }}>
          {error}
        </div>
      )}

      {!data ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="skeleton" style={{ height: 110, borderRadius: 'var(--r-lg)' }} />
          <div className="skeleton" style={{ height: 260, borderRadius: 'var(--r-lg)' }} />
        </div>
      ) : (
        <>
          {/* Executive Clinical KPIs */}
          <div className="kpis">
            <Kpi
              label="Open Danger Alerts"
              icon="bell"
              value={data.summary.openAlerts}
              hot={data.summary.openUrgentAlerts > 0}
              note={
                data.summary.openUrgentAlerts
                  ? `${data.summary.openUrgentAlerts} critical priority`
                  : 'All conditions stable'
              }
            />
            <Kpi
              label="Emergencies"
              icon="warning"
              value={data.summary.openEmergencies}
              hot={data.summary.openEmergencies > 0}
              note={data.summary.openEmergencies > 0 ? 'Requires immediate action' : 'None active'}
            />
            <Kpi
              label="Visits Logged Today"
              icon="check"
              value={data.summary.ashas.reduce((n, a) => n + a.visitsToday, 0)}
              note={`Across ${data.summary.ashas.length} field ASHAs`}
            />
            <Kpi
              label="Protocol Overdue"
              icon="clock"
              value={data.summary.ashas.reduce((n, a) => n + a.overdue, 0)}
              note="Scheduled maternal checks"
            />
          </div>

          {/* Animated Tab Content */}
          <AnimatePresence mode="wait">
            <motion.div
              key={tab}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
            >
              {tab === 'triage' && (
                <Triage
                  alerts={openAlerts}
                  emergencies={openEm}
                  handled={data.handled}
                  fresh={fresh}
                  now={now}
                  onHandle={act}
                  onEmergency={handleEmergency}
                  onOpen={setOpenId}
                />
              )}
              {tab === 'ashas' && (
                <Ashas rows={data.summary.ashas} mock={data.summary.incentivesAreMock} />
              )}
              {tab === 'review' && (
                <Review rows={data.summary.lowConfidenceVisits} onOpen={setOpenId} />
              )}
            </motion.div>
          </AnimatePresence>
        </>
      )}

      {/* Slide-over Beneficiary Clinical History Drawer */}
      <AnimatePresence>
        {openId && (
          <BeneficiaryDrawer id={openId} onClose={() => setOpenId(null)} />
        )}
      </AnimatePresence>

      {/* Toast notifications */}
      {toast && (
        <div className="toast" role="status">
          <Icon name="check" size={16} />
          <span>{toast}</span>
        </div>
      )}
    </DeskFrame>
  );
}

function Kpi({
  label,
  value,
  note,
  hot,
  icon,
}: {
  label: string;
  value: number;
  note: string;
  hot?: boolean;
  icon: IconName;
}) {
  return (
    <motion.div
      className={`kpi${hot ? ' is-hot' : ''}`}
      whileHover={{ y: -2 }}
      transition={{ duration: 0.15 }}
    >
      <div className="k-head">
        <span className="k-label">{label}</span>
        <span className="k-icon" aria-hidden="true">
          <Icon name={icon} size={18} />
        </span>
      </div>
      <div className="k-value">{value}</div>
      <div className="k-note">{note}</div>
    </motion.div>
  );
}

function Triage({
  alerts,
  emergencies,
  handled,
  fresh,
  now,
  onHandle,
  onEmergency,
  onOpen,
}: {
  alerts: AlertDto[];
  emergencies: EmergencyDto[];
  handled: AlertDto[];
  fresh: ReadonlySet<string>;
  now: Date;
  onHandle: (a: AlertDto) => void;
  onEmergency: (id: string) => Promise<boolean>;
  onOpen: (beneficiaryId: string) => void;
}) {
  const [showHandled, setShowHandled] = useState(false);
  const [allEmergencies, setAllEmergencies] = useState(false);
  const shownEmergencies = allEmergencies ? emergencies : emergencies.slice(0, 2);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Active Emergencies Strip */}
      <AnimatePresence>
        {shownEmergencies.map((e) => (
          <motion.div
            key={e.id}
            className="emergency-strip"
            role="alert"
            initial={{ opacity: 0, scale: 0.98, y: -6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95 }}
          >
            <Icon name="warning" size={26} />
            <div style={{ flex: 1 }}>
              <strong>CRITICAL SOS ESCALATION: {e.ashaName}</strong>
              <div style={{ fontSize: 14, opacity: 0.95, marginTop: 2 }}>
                {[e.beneficiaryName, e.village, e.problem, e.landmark && `Landmark: ${e.landmark}`]
                  .filter(Boolean)
                  .join(' · ') || 'Urgent transport / clinical assistance requested'}
              </div>
              <div style={{ fontSize: 12, opacity: 0.85, marginTop: 4 }}>
                Reported {ageLabel(minutesSince(e.raisedAt, now))} ago
              </div>
            </div>
            <button
              type="button"
              className="btn"
              onClick={() => void onEmergency(e.id)}
            >
              <Icon name="check" size={16} /> I am dispatching help
            </button>
          </motion.div>
        ))}
      </AnimatePresence>

      {emergencies.length > 2 && (
        <button
          type="button"
          className="btn small"
          aria-expanded={allEmergencies}
          onClick={() => setAllEmergencies((v) => !v)}
        >
          {allEmergencies
            ? 'Show fewer emergencies'
            : `Show ${emergencies.length - 2} more active emergencies`}
        </button>
      )}

      {/* Empty State */}
      {alerts.length === 0 && emergencies.length === 0 && (
        <div className="empty">
          <span className="tick">
            <Icon name="check" size={24} />
          </span>
          <h2 style={{ fontSize: 18, color: 'var(--navy)', fontWeight: 700 }}>
            Triage Desk All Clear
          </h2>
          <p style={{ maxWidth: 440, fontSize: 14 }}>
            No pending danger-sign escalations. As soon as an ASHA records a home visit with an
            abnormal BP reading or maternal danger symptom, it appears here in real time.
          </p>
        </div>
      )}

      {/* Active Alerts Feed */}
      <div className="alerts">
        <AnimatePresence mode="popLayout">
          {alerts.map((a) => (
            <motion.div
              key={a.id}
              layout
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, transition: { duration: 0.2 } }}
            >
              <AlertCard
                a={a}
                now={now}
                isNew={fresh.has(a.id)}
                onHandle={() => onHandle(a)}
                onOpen={() => onOpen(a.beneficiaryId)}
              />
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      {/* Recently Handled Section */}
      {handled.length > 0 && (
        <div style={{ marginTop: 8 }}>
          <button
            type="button"
            className="btn small"
            aria-expanded={showHandled}
            onClick={() => setShowHandled((v) => !v)}
          >
            {showHandled ? 'Hide' : 'Show'} Handled Records ({handled.length})
          </button>
          {showHandled && (
            <div className="alerts" style={{ marginTop: 12 }}>
              {handled.map((a) => (
                <AlertCard key={a.id} a={a} now={now} onOpen={() => onOpen(a.beneficiaryId)} />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function AlertCard({
  a,
  now,
  isNew,
  onHandle,
  onOpen,
}: {
  a: AlertDto;
  now: Date;
  isNew?: boolean;
  onHandle?: () => void;
  onOpen: () => void;
}) {
  const mins = minutesSince(a.createdAt, now);
  const late = isLate(a.urgent, mins, a.status);
  const f = a.fields;

  return (
    <article
      className={`alert-card${a.urgent ? ' urgent' : ''}${isNew ? ' is-new' : ''}${a.status === 'handled' ? ' is-handled' : ''}`}
    >
      <div style={{ flex: 1 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button type="button" className="a-who" onClick={onOpen}>
            {a.beneficiaryName} <Icon name="chevron" size={14} />
          </button>
          <span className="chip muted" style={{ fontSize: 11 }}>
            {a.category}
          </span>
          <span style={{ fontSize: 13, color: 'var(--muted)' }}>
            · {a.village ?? 'Village not set'}
          </span>
        </div>

        <div className="a-chips">
          {a.codes.map((c) => (
            <span key={c} className="chip danger">
              <Icon name="warning" size={12} /> {DANGER_TEXT[c] ?? c}
            </span>
          ))}
          {a.urgent && (
            <span className="chip danger" style={{ fontWeight: 800 }}>
              P1 URGENT
            </span>
          )}
        </div>

        <div className="readings" style={{ marginTop: 8 }}>
          {typeof f.bpSystolic === 'number' && (
            <span>
              Blood Pressure:{' '}
              <b style={{ color: f.bpSystolic >= 140 ? 'var(--danger-bg)' : 'inherit' }}>
                {f.bpSystolic}/{f.bpDiastolic ?? '?'} mmHg
              </b>
            </span>
          )}
          {typeof f.weightKg === 'number' && (
            <span>
              Weight: <b>{f.weightKg} kg</b>
            </span>
          )}
          {(f.highFever === true || f.fever === true) && (
            <span style={{ color: 'var(--danger-bg)' }}>
              <b>High Fever</b>
            </span>
          )}
          {f.swelling === true && (
            <span>
              <b>Edema / Swelling</b>
            </span>
          )}
        </div>

        <div className="a-meta" style={{ marginTop: 6 }}>
          Recorded by ASHA <b>{a.ashaName}</b>
          {a.handledBy ? ` · Handled by ${a.handledBy}` : ''}
        </div>
      </div>

      <div className="a-side">
        <span className={`age${late ? ' late' : ''}`}>
          <Icon name="clock" size={14} /> {ageLabel(mins)}
          {late ? ' · Response SLA Exceeded' : ''}
        </span>
        {onHandle && (
          <button type="button" className="btn primary small" onClick={onHandle}>
            <Icon name="check" size={16} /> Mark Handled
          </button>
        )}
      </div>
    </article>
  );
}

function Ashas({ rows, mock }: { rows: AshaSummary[]; mock: boolean }) {
  const max = Math.max(1, ...rows.map((r) => r.visitsToday + r.dueToday));

  return (
    <section className="card">
      <div className="card-head">
        <h2>Sub-Centre ASHA Field Team ({rows.length})</h2>
      </div>
      {mock && (
        <div style={{ padding: '8px 12px', background: 'var(--pending-soft)', border: '1px solid var(--pending-soft-border)', borderRadius: 'var(--r-sm)', fontSize: 13, color: 'var(--pending-bg)', marginBottom: 16 }}>
          Incentive payout estimates are simulated based on verified National Health Mission rates.
        </div>
      )}
      {rows.length === 0 && <p className="muted">No ASHA workers assigned to this facility scope.</p>}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {rows.map((r) => {
          const pct = Math.round((r.visitsToday / max) * 100);
          return (
            <div
              key={r.id}
              style={{
                display: 'grid',
                gridTemplateColumns: '1.2fr 1fr 1fr',
                gap: 16,
                padding: '14px 16px',
                border: '1px solid var(--line)',
                borderRadius: 'var(--r-md)',
                alignItems: 'center',
                background: '#fff',
              }}
            >
              <div>
                <strong style={{ fontSize: 16, color: 'var(--navy)' }}>{r.name}</strong>
                <div style={{ fontSize: 13, color: 'var(--muted)', marginTop: 2 }}>
                  {r.visitsToday} completed · {r.dueToday} due ·{' '}
                  <span style={{ color: r.overdue > 0 ? 'var(--danger-bg)' : 'inherit', fontWeight: r.overdue > 0 ? 700 : 400 }}>
                    {r.overdue} overdue
                  </span>
                </div>
              </div>

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4, color: 'var(--muted)' }}>
                  <span>Daily Target</span>
                  <span>{pct}%</span>
                </div>
                <div style={{ height: 6, background: 'var(--line)', borderRadius: 3, overflow: 'hidden' }}>
                  <div style={{ height: '100%', width: `${pct}%`, background: 'var(--brand)' }} />
                </div>
              </div>

              <div style={{ textAlign: 'right' }}>
                <div>
                  {r.openAlerts > 0 ? (
                    <span className="chip danger">{r.openAlerts} alerts</span>
                  ) : (
                    <span className="chip ok">No Alerts</span>
                  )}
                </div>
                <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4 }}>
                  ₹{r.incentiveRupees} earned · ₹{r.incentivePendingRupees} pending
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function Review({
  rows,
  onOpen,
}: {
  rows: {
    clientId: string;
    beneficiaryId: string;
    confidence: number | null;
    recordedAt: string;
  }[];
  onOpen: (id: string) => void;
}) {
  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2>Low-Confidence Voice Audio Queue</h2>
          <p className="muted" style={{ fontSize: 13, marginTop: 2 }}>
            Recordings with high background ambient noise requiring supervisor verification.
          </p>
        </div>
      </div>
      {rows.length === 0 ? (
        <div className="empty">
          <span className="tick">
            <Icon name="check" size={20} />
          </span>
          <p style={{ fontWeight: 600, color: 'var(--navy)' }}>No Ambiguous Recordings Flagged</p>
          <span style={{ fontSize: 13, color: 'var(--muted)' }}>
            All field voice extractions passed acoustic confidence thresholds.
          </span>
        </div>
      ) : (
        <div className="scroll-x">
          <table className="tbl">
            <thead>
              <tr>
                <th>Timestamp</th>
                <th>Confidence Score</th>
                <th>Status</th>
                <th style={{ textAlign: 'right' }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const conf = r.confidence !== null ? Math.round(r.confidence * 100) : 0;
                return (
                  <tr key={r.clientId}>
                    <td>{new Date(r.recordedAt).toLocaleString()}</td>
                    <td className="num">
                      <span className={`chip ${conf < 60 ? 'danger' : 'warn'}`}>
                        {conf}% Confidence
                      </span>
                    </td>
                    <td>
                      <span style={{ fontSize: 13, color: 'var(--muted)' }}>Pending Voice Audit</span>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <button
                        type="button"
                        className="btn small"
                        onClick={() => onOpen(r.beneficiaryId)}
                      >
                        Review Vitals
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Beneficiary Clinical Slide-Over Drawer with Framer Motion */
function BeneficiaryDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const [detail, setDetail] = useState<BeneficiaryDetail | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    api
      .beneficiary(id)
      .then((d) => live && setDetail(d))
      .catch(() => live && setFailed(true));
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    return () => {
      live = false;
      window.removeEventListener('keydown', key);
    };
  }, [id, onClose]);

  const charts = useMemo(() => {
    const visits = [...(detail?.visits ?? [])].sort(
      (a, b) => Date.parse(a.recordedAt) - Date.parse(b.recordedAt),
    );
    const pts = (key: 'bpSystolic' | 'bpDiastolic' | 'weightKg') =>
      visits.flatMap((v) => {
        const y = v.fields[key];
        return typeof y === 'number' ? [{ x: Date.parse(v.recordedAt), y }] : [];
      });
    const bp: Series[] = [
      { id: 'sys', label: 'Systolic', color: '#2563eb', points: pts('bpSystolic') },
      { id: 'dia', label: 'Diastolic', color: '#ea580c', points: pts('bpDiastolic') },
    ];
    const weight: Series[] = [
      { id: 'w', label: 'Weight (kg)', color: '#059669', points: pts('weightKg') },
    ];
    return { bp, weight };
  }, [detail]);

  const b = detail?.beneficiary;

  return (
    <>
      <motion.div
        className="drawer-scrim"
        onClick={onClose}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
      />
      <motion.aside
        className="drawer"
        role="dialog"
        aria-modal="true"
        aria-label="Beneficiary clinical record"
        initial={{ x: '100%' }}
        animate={{ x: 0 }}
        exit={{ x: '100%' }}
        transition={{ type: 'spring', damping: 30, stiffness: 350 }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <span style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', color: 'var(--muted)', letterSpacing: '0.05em' }}>
              Beneficiary Dossier
            </span>
            <h2 style={{ fontSize: 22, fontWeight: 800, color: 'var(--navy)', margin: 0 }}>
              {b?.name ?? 'Loading Record…'}
            </h2>
          </div>
          <button type="button" className="btn small" onClick={onClose}>
            <Icon name="close" size={14} /> Close
          </button>
        </div>

        {failed && (
          <div className="banner-warn" style={{ padding: 12, borderRadius: 8, background: 'var(--danger-soft)', color: 'var(--danger-bg)' }}>
            Unable to load beneficiary clinical dossier.
          </div>
        )}

        {!detail && !failed && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 16 }}>
            <div className="skeleton" style={{ height: 40, borderRadius: 8 }} />
            <div className="skeleton" style={{ height: 180, borderRadius: 8 }} />
          </div>
        )}

        {b && (
          <>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <span className="chip info">{b.category}</span>
              <span className="chip muted">{b.village ?? 'Village not recorded'}</span>
              {b.expectedDeliveryDate && (
                <span className="chip warn">
                  Due: {new Date(b.expectedDeliveryDate).toLocaleDateString()}
                </span>
              )}
            </div>

            {/* Blood Pressure Trend */}
            {charts.bp[0]!.points.length > 0 && (
              <section className="card" style={{ padding: 16 }}>
                <h3 style={{ fontSize: 14, fontWeight: 700, color: 'var(--navy)', marginBottom: 8 }}>
                  Maternal Blood Pressure Trend
                </h3>
                <LineChart
                  series={charts.bp}
                  thresholds={[
                    {
                      y: DANGER_THRESHOLDS.systolicHigh,
                      label: `${DANGER_THRESHOLDS.systolicHigh} mmHg`,
                    },
                    {
                      y: DANGER_THRESHOLDS.diastolicHigh,
                      label: `${DANGER_THRESHOLDS.diastolicHigh} mmHg`,
                    },
                  ]}
                  ariaLabel="Blood pressure history chart"
                />
              </section>
            )}

            {/* Weight Progression */}
            {charts.weight[0]!.points.length > 0 && (
              <section className="card" style={{ padding: 16 }}>
                <h3 style={{ fontSize: 14, fontWeight: 700, color: 'var(--navy)', marginBottom: 8 }}>
                  Maternal Weight Progression (kg)
                </h3>
                <LineChart series={charts.weight} ariaLabel="Weight history chart" />
              </section>
            )}

            {/* Visit History Log */}
            <section className="card" style={{ padding: 16 }}>
              <h3 style={{ fontSize: 14, fontWeight: 700, color: 'var(--navy)', marginBottom: 12 }}>
                Recorded Visits ({detail.visits.length})
              </h3>
              <div className="scroll-x">
                <table className="tbl">
                  <thead>
                    <tr>
                      <th>Visit Date</th>
                      <th>Vitals</th>
                      <th>Danger Findings</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.visits.map((v) => (
                      <tr key={v.clientId}>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          {new Date(v.recordedAt).toLocaleDateString()}
                        </td>
                        <td>
                          {[
                            v.fields.bpSystolic !== undefined &&
                              `BP ${v.fields.bpSystolic}/${v.fields.bpDiastolic ?? '?'}`,
                            v.fields.weightKg !== undefined && `${v.fields.weightKg} kg`,
                          ]
                            .filter(Boolean)
                            .join(' · ') || '—'}
                        </td>
                        <td>
                          {v.dangerCodes.length ? (
                            <span className="chip danger" style={{ fontSize: 11 }}>
                              {v.dangerCodes.map((c) => DANGER_TEXT[c] ?? c).join(', ')}
                            </span>
                          ) : (
                            <span className="chip ok" style={{ fontSize: 11 }}>Normal</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}
      </motion.aside>
    </>
  );
}
