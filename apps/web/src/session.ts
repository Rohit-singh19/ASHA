import { ApiClient } from '@asha/api-client';
import type { SessionUser } from '@asha/api-client';

/**
 * The signed-in user, kept in localStorage so the app reopens straight into her work.
 * Storage can be blocked (private window, cleared site data): every access is guarded and
 * the app then simply asks her to pick her name again.
 */
const KEY = 'asha.session';

export interface Session {
  token: string;
  user: SessionUser;
}

export function loadSession(): Session | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

export function saveSession(s: Session): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* continue without persistence */
  }
}

export function clearSession(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nothing to clear */
  }
}

/**
 * The admin PIN lives only in this tab's sessionStorage: closing the tab forgets it, so a
 * shared laptop does not stay unlocked.
 */
export function getAdminPin(): string | null {
  try {
    return sessionStorage.getItem('asha.adminPin');
  } catch {
    return null;
  }
}
export function setAdminPin(pin: string | null): void {
  try {
    if (pin === null) sessionStorage.removeItem('asha.adminPin');
    else sessionStorage.setItem('asha.adminPin', pin);
  } catch {
    /* the PIN is then asked for again */
  }
}

/** One client for the whole app. A 401 clears the session so she is sent back to sign in. */
export const api = new ApiClient({
  getToken: () => loadSession()?.token ?? null,
  getAdminPin,
  onUnauthorized: () => {
    clearSession();
    window.dispatchEvent(new Event('asha:signed-out'));
  },
});

export const homeFor = (role: string): string =>
  role === 'asha'
    ? '/asha'
    : role === 'programme_admin' || role === 'super_admin'
      ? '/admin'
      : '/dashboard';
