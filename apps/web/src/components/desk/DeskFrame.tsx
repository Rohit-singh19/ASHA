import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { motion } from 'framer-motion';
import type { IconName } from '@asha/design-tokens';
import { Icon } from '../ui/Icon';
import { navigate } from '../../router';
import { api, clearSession, homeFor, loadSession } from '../../session';
import type { Session } from '../../session';

export interface NavItem {
  id: string;
  label: string;
  icon: IconName;
  /** A red count (open alerts). */
  count?: number;
}

/**
 * Signed-in and in the right role, or sent to sign in. The server enforces the same rule on
 * every request; this only saves people from seeing a screen that cannot work for them.
 */
export function useGuard(roles: string[]): Session | null {
  const session = loadSession();
  const allowed =
    !!session && (session.user.role === 'super_admin' || roles.includes(session.user.role));
  useEffect(() => {
    if (!session) navigate(`/login?next=${encodeURIComponent(window.location.pathname)}`, true);
    else if (!allowed) navigate(homeFor(session.user.role), true);
  }, [session, allowed]);
  return allowed ? session : null;
}

export function signOut(): void {
  void api.logout().catch(() => {});
  clearSession();
  navigate('/login');
}

/** The modern enterprise desktop frame with sleek dark rail and responsive topbar. */
export function DeskFrame({
  title,
  subtitle,
  items,
  active,
  onSelect,
  right,
  session,
  children,
  extraLinks,
}: {
  title: string;
  subtitle?: string;
  items: NavItem[];
  active: string;
  onSelect: (id: string) => void;
  right?: ReactNode;
  session: Session;
  children: ReactNode;
  extraLinks?: { label: string; icon: IconName; to: string }[];
}) {
  const roleName =
    session.user.role === 'anm'
      ? 'Clinical Supervisor'
      : session.user.role === 'programme_admin'
        ? 'Programme Admin'
        : session.user.role;

  return (
    <div className="desk">
      <aside className="rail">
        <div
          className="brandmark"
          role="button"
          tabIndex={0}
          onClick={() => navigate('/')}
          style={{ cursor: 'pointer' }}
          title="Return to Public Overview"
        >
          <span className="logo">
            <Icon name="microphone" size={18} />
          </span>
          <div className="brandmark-meta">
            <span className="title">ASHA Saathi</span>
            <span className="sub">Clinical Workspace</span>
          </div>
        </div>

        <div className="rail-section-label">Navigation</div>
        <nav className="rail-nav" aria-label={title}>
          {items.map((i) => {
            const isActive = active === i.id;
            return (
              <button
                key={i.id}
                type="button"
                className={`rail-link${isActive ? ' is-active' : ''}`}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => onSelect(i.id)}
              >
                {isActive && (
                  <motion.div
                    layoutId="railActivePill"
                    style={{
                      position: 'absolute',
                      inset: 0,
                      borderRadius: 'var(--r-sm)',
                      background: 'rgba(255, 255, 255, 0.12)',
                      zIndex: 0,
                    }}
                    transition={{ type: 'spring', stiffness: 500, damping: 35 }}
                  />
                )}
                <span style={{ position: 'relative', zIndex: 1, display: 'flex', alignItems: 'center', gap: 12, width: '100%' }}>
                  <Icon name={i.icon} size={18} />
                  <span>{i.label}</span>
                  {i.count !== undefined && i.count > 0 && (
                    <span className="count">{i.count}</span>
                  )}
                </span>
              </button>
            );
          })}

          {extraLinks && extraLinks.length > 0 && (
            <>
              <div className="rail-section-label" style={{ marginTop: 12 }}>
                Related
              </div>
              {extraLinks.map((l) => (
                <button
                  key={l.to}
                  type="button"
                  className="rail-link"
                  onClick={() => navigate(l.to)}
                >
                  <Icon name={l.icon} size={18} />
                  <span>{l.label}</span>
                </button>
              ))}
            </>
          )}
        </nav>

        <div className="rail-foot">
          <div className="rail-user">
            <div className={`rail-user-avatar ${session.user.role}`}>
              {session.user.name.slice(0, 1)}
            </div>
            <div className="rail-user-meta">
              <span className="rail-user-name" title={session.user.name}>
                {session.user.name}
              </span>
              <span className="rail-user-role">{roleName}</span>
            </div>
          </div>
          <button type="button" className="rail-signout" onClick={signOut}>
            <Icon name="back" size={16} />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      <main className="desk-main">
        <header className="topbar-d">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--muted)', fontWeight: 600, marginBottom: 2 }}>
              <span>Workspace</span>
              <span>/</span>
              <span style={{ color: 'var(--ink)' }}>{title}</span>
            </div>
            <h1>{title}</h1>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <div className="topbar-actions">{right}</div>
        </header>
        {children}
      </main>
    </div>
  );
}
