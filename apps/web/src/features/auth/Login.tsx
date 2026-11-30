import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { DemoUser, SessionUser } from '@asha/api-client';
import { Icon } from '../../components/ui/Icon';
import { haptic } from '../../components/ui/controls';
import { navigate } from '../../router';
import { api, homeFor, saveSession } from '../../session';

type RoleCategory = 'anm' | 'asha' | 'admin';

const ROLE_LABEL: Record<string, string> = {
  asha: 'ASHA Field Worker',
  anm: 'ANM Clinical Supervisor',
  programme_admin: 'Programme Administrator',
};

const DEFAULT_DEMO_USERS: DemoUser[] = [
  { id: 'asha-rekha', name: 'रेखा कुमारी (Rekha Kumari)', role: 'asha', language: 'hi' },
  { id: 'asha-meena', name: 'मीना देवी (Meena Devi)', role: 'asha', language: 'hi' },
  { id: 'asha-poonam', name: 'पूनम कुमारी (Poonam Kumari)', role: 'asha', language: 'hi' },
  { id: 'anm-sunita', name: 'सुनीता देवी (Sunita Devi, ANM)', role: 'anm', language: 'hi' },
  { id: 'admin-1', name: 'डॉ. शर्मा (Dr. Sharma, District Admin)', role: 'programme_admin', language: 'en' },
];

export default function Login() {
  const [users, setUsers] = useState<DemoUser[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // Determine destination from URL query param to intelligently preset the active role tab
  const nextParam = typeof window !== 'undefined'
    ? new URLSearchParams(window.location.search).get('next')
    : null;

  const initialTab: RoleCategory = nextParam?.includes('dashboard')
    ? 'anm'
    : nextParam?.includes('admin')
      ? 'admin'
      : 'asha';

  const [activeTab, setActiveTab] = useState<RoleCategory>(initialTab);

  useEffect(() => {
    api
      .demoUsers()
      .then((r) => setUsers(r.users))
      .catch(() => {
        // Standalone / offline / static Vercel fallback
        setUsers(DEFAULT_DEMO_USERS);
      });
  }, []);

  const pick = async (u: DemoUser): Promise<void> => {
    haptic();
    setBusy(u.id);
    try {
      let token = 'demo-token-' + u.id;
      let sessionUser: SessionUser = {
        id: u.id,
        name: u.name,
        role: u.role,
        language: u.language,
        orgPath: ['st-demo', 'd-demo', 'b-demo', 'f-demo', 'v-rajpur'],
      };
      try {
        const r = await api.demoLogin(u.id);
        token = r.token;
        sessionUser = r.user;
      } catch {
        // Fallback to local session on static deployment
      }
      saveSession({ token, user: sessionUser });
      const next = new URLSearchParams(window.location.search).get('next');
      const home = homeFor(sessionUser.role);
      // Follow destination if role permits
      navigate(next && next.startsWith(home) && !next.startsWith('//') ? next : home);
    } catch {
      setBusy(null);
      setProblem('Sign-in failed. Please retry.');
    }
  };

  const ashas = users?.filter((u) => u.role === 'asha') ?? [];
  const anms = users?.filter((u) => u.role === 'anm') ?? [];
  const admins = users?.filter((u) => u.role === 'programme_admin' || u.role === 'super_admin') ?? [];

  const currentList =
    activeTab === 'anm' ? anms : activeTab === 'admin' ? admins : ashas;

  return (
    <div className="signin">
      <motion.div
        className="signin-card"
        initial={{ opacity: 0, scale: 0.98, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div className="brandmark">
            <span className="logo">
              <Icon name="microphone" size={20} />
            </span>
            <span>ASHA Saathi</span>
          </div>
          <span className="chip muted" style={{ fontSize: 12 }}>
            Sovereign Access Portal
          </span>
        </div>

        <div>
          <h1>
            Select Operational Profile
            <small>Enterprise Role-Based Identity & Access Management</small>
          </h1>
        </div>

        {nextParam && (
          <div className="notice-info">
            <Icon name="route" size={18} />
            <div>
              Target Destination:{' '}
              <b>
                {nextParam.includes('dashboard')
                  ? 'ANM Clinical Dashboard'
                  : nextParam.includes('admin')
                    ? 'Administration Console'
                    : 'ASHA Field Portal'}
              </b>
              {nextParam.includes('dashboard') && activeTab !== 'anm' && (
                <span style={{ display: 'block', fontSize: 12, opacity: 0.9 }}>
                  Tip: Switch to the <b>ANM Supervisors</b> tab to access this desk.
                </span>
              )}
            </div>
          </div>
        )}

        {problem && (
          <p className="notice" role="alert">
            <Icon name="warning" size={18} />
            {problem}
          </p>
        )}

        {/* Segmented Role Tabs with Framer Motion Layout Animation */}
        <div className="role-tabs">
          <button
            type="button"
            className={`role-tab ${activeTab === 'asha' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('asha')}
          >
            <Icon name="microphone" size={16} />
            <span>ASHA Workers ({ashas.length})</span>
          </button>
          <button
            type="button"
            className={`role-tab ${activeTab === 'anm' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('anm')}
          >
            <Icon name="bell" size={16} />
            <span>ANM Supervisors ({anms.length})</span>
          </button>
          <button
            type="button"
            className={`role-tab ${activeTab === 'admin' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('admin')}
          >
            <Icon name="sliders" size={16} />
            <span>State Admin ({admins.length})</span>
          </button>
        </div>

        {/* User cards with animated presence */}
        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2 }}
            className="person-pick"
          >
            {users === null && !problem && (
              <>
                <div className="skeleton" style={{ height: 72, borderRadius: 12 }} />
                <div className="skeleton" style={{ height: 72, borderRadius: 12 }} />
                <div className="skeleton" style={{ height: 72, borderRadius: 12 }} />
              </>
            )}

            {currentList.map((u) => {
              const isAnm = u.role === 'anm';
              const isAdmin = u.role !== 'asha' && !isAnm;
              return (
                <motion.button
                  key={u.id}
                  type="button"
                  className="person"
                  disabled={busy !== null}
                  onClick={() => void pick(u)}
                  whileHover={{ y: -2 }}
                  whileTap={{ scale: 0.98 }}
                >
                  <span
                    className={`p-avatar ${isAnm ? 'anm' : isAdmin ? 'admin' : ''}`}
                    aria-hidden="true"
                  >
                    {isAnm ? (
                      <Icon name="bell" size={18} />
                    ) : isAdmin ? (
                      <Icon name="sliders" size={18} />
                    ) : (
                      u.name.slice(0, 1)
                    )}
                  </span>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                      <strong style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {u.name}
                      </strong>
                      <span className="chip muted" style={{ fontSize: 10, padding: '1px 6px' }}>
                        {u.language?.toUpperCase() || 'HI'}
                      </span>
                    </div>
                    <small>
                      {busy === u.id ? 'Authenticating…' : ROLE_LABEL[u.role] ?? u.role}
                    </small>
                  </div>
                </motion.button>
              );
            })}
          </motion.div>
        </AnimatePresence>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid var(--line)', paddingTop: 16 }}>
          <button type="button" className="text-btn" onClick={() => navigate('/')}>
            <Icon name="back" size={16} /> Return to Public Portal
          </button>
          <span style={{ fontSize: 12, color: 'var(--muted)' }}>
            Single Sign-On (Mock Demo Provider)
          </span>
        </div>
      </motion.div>
    </div>
  );
}
