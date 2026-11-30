import { useEffect, useMemo, useRef, useState } from 'react';
import type { DueItem } from '@asha/api-client';
import { Icon } from '../../components/ui/Icon';
import { Toast } from '../../components/ui/controls';
import { navigate, usePath } from '../../router';
import { api, clearSession, loadSession } from '../../session';
import type { SyncStatus } from '../../offline/sync';
import { bootAsha } from './boot';
import { ListeningPanel } from './chrome';
import type { AshaRuntime } from './boot';
import type { UiState } from './controller';
import { useMic } from './mic';
import {
  AshaCtx,
  DueList,
  Emergency,
  Home,
  Money,
  Onboarding,
  OutboxSheet,
  Settings,
  Visit,
} from './screens';

const IDLE_SYNC: SyncStatus = { state: 'idle', pending: 0, rejected: 0, lastSyncedAt: null };

/** India has one time zone (UTC+5:30), so "today" starts at a fixed offset. */
const IST_MS = 330 * 60_000;
export function istDayStartIso(now = new Date()): string {
  const local = now.getTime() + IST_MS;
  return new Date(Math.floor(local / 86_400_000) * 86_400_000 - IST_MS).toISOString();
}

/** Optional prefetch of the voice files, on Wi-Fi only, so the first spoken turn works offline. */
function prefetchVoiceFiles(): void {
  const conn = (navigator as unknown as { connection?: { type?: string; saveData?: boolean } })
    .connection;
  // Several MB of WebAssembly: only when the browser says Wi-Fi or wired, never on mobile data
  // or with data saver on, and never on a guess (many Android browsers do not report the type).
  if (!conn || conn.saveData || (conn.type !== 'wifi' && conn.type !== 'ethernet')) return;
  navigator.serviceWorker?.controller?.postMessage({
    type: 'prefetch-voice',
    urls: [
      '/vad/silero_vad_v5.onnx',
      '/vad/vad.worklet.bundle.min.js',
      '/vad/ort-wasm-simd-threaded.mjs',
      '/vad/ort-wasm-simd-threaded.wasm',
    ],
  });
}

/** Who she has already visited today (on this phone), and how many homes are still to go. */
function useToday(rt: AshaRuntime | null, ui: UiState | null, sync: SyncStatus) {
  const [state, setState] = useState<{
    done: number;
    visited: ReadonlySet<string>;
    due: DueItem[];
  }>({
    done: 0,
    visited: new Set(),
    due: [],
  });
  useEffect(() => {
    if (!rt) return;
    let cancelled = false;
    void (async () => {
      const [visits, due] = await Promise.all([
        rt.store.listVisits(),
        rt.store.getKv<DueItem[]>('dueList'),
      ]);
      const since = istDayStartIso();
      const todays = visits.filter((v) => v.recordedAt >= since);
      if (!cancelled)
        setState({
          done: new Set(todays.map((v) => v.beneficiaryId)).size,
          visited: new Set(todays.map((v) => v.beneficiaryId)),
          due: due ?? [],
        });
    })();
    return () => {
      cancelled = true;
    };
  }, [rt, ui?.saved?.clientId, ui?.dueCount, sync.lastSyncedAt]);
  return useMemo(
    () => ({
      done: state.done,
      visited: state.visited,
      due: state.due.filter((d) => !state.visited.has(d.beneficiaryId)).length,
    }),
    [state],
  );
}

/** The ASHA app: boots the offline store, sync and conversation, then shows the right screen. */
export default function AshaApp() {
  const path = usePath();
  const session = loadSession();
  const [rt, setRt] = useState<AshaRuntime | null>(null);
  const [ui, setUi] = useState<UiState | null>(null);
  const [sync, setSync] = useState<SyncStatus>(IDLE_SYNC);
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const mic = useMic(rt, ui);
  const today = useToday(rt, ui, sync);

  // Whenever a sync finishes, the picture card must show whether the server has the visit now.
  useEffect(() => {
    void rt?.ctl.refreshSaved();
  }, [rt, sync.lastSyncedAt, sync.pending]);

  // The app is a phone screen: give a laptop window a quiet backdrop around it.
  useEffect(() => {
    document.body.classList.add('has-app');
    return () => document.body.classList.remove('has-app');
  }, []);

  // Say so, briefly, when something she cares about changes: the network, or a delivery.
  const lastPending = useRef(0);
  useEffect(() => {
    if (lastPending.current > 0 && sync.pending === 0 && sync.rejected === 0)
      setToast('✓ सब भेज दिया');
    lastPending.current = sync.pending;
  }, [sync.pending, sync.rejected, sync.lastSyncedAt]);
  useEffect(() => {
    const off = (): void => setToast('नेटवर्क नहीं · सब फ़ोन में सुरक्षित है');
    const on = (): void => setToast('नेटवर्क आ गया');
    window.addEventListener('offline', off);
    window.addEventListener('online', on);
    return () => {
      window.removeEventListener('offline', off);
      window.removeEventListener('online', on);
    };
  }, []);
  useEffect(() => {
    if (!toast) return;
    const h = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(h);
  }, [toast]);

  useEffect(() => {
    if (!session || session.user.role !== 'asha') {
      navigate('/login', true);
      return;
    }
    let runtime: AshaRuntime | null = null;
    let off: (() => void) | null = null;
    let cancelled = false;
    bootAsha(api, session.user, setSync)
      .then((r) => {
        if (cancelled) return r.stop();
        runtime = r;
        setRt(r);
        setUi(r.ctl.getUi());
        off = r.ctl.subscribe(setUi);
        if (r.needsFirstConnection) setError('पहली बार नेटवर्क चाहिए ताकि आपकी लिस्ट आ सके।');
        void r.ctl.start();
        prefetchVoiceFiles();
      })
      .catch(() => setError('ऐप शुरू नहीं हो पाया। दोबारा खोलिए।'));
    const onNav = (e: Event): void => navigate((e as CustomEvent<string>).detail);
    const onOut = (): void => {
      clearSession();
      navigate('/login');
    };
    window.addEventListener('asha:navigate', onNav);
    window.addEventListener('asha:logout', onOut);
    window.addEventListener('asha:signed-out', onOut);
    return () => {
      cancelled = true;
      off?.();
      runtime?.stop();
      window.removeEventListener('asha:navigate', onNav);
      window.removeEventListener('asha:logout', onOut);
      window.removeEventListener('asha:signed-out', onOut);
    };
    // Boot once per signed-in user.
  }, [session?.user.id]);

  if (error && !rt)
    return (
      <div className="app">
        <p className="boot">{error}</p>
      </div>
    );
  if (!rt || !ui)
    return (
      <div className="app">
        <div className="screen">
          <div className="skeleton" style={{ minHeight: 64 }} />
          <div className="skeleton" style={{ minHeight: 220 }} />
          <div className="skeleton" />
        </div>
      </div>
    );

  const say = (text: string): void => {
    if (path !== '/asha/visit' && path !== '/asha/emergency' && ui.phase !== 'onboarding')
      navigate('/asha/visit');
    void rt.ctl.utterance(text);
  };

  const inChat = path === '/asha/visit' && !ui.saved && ui.phase !== 'onboarding';
  const screen = (() => {
    if (ui.phase === 'onboarding') return <Onboarding />;
    switch (path) {
      case '/asha/list':
        return <DueList />;
      case '/asha/visit':
        return <Visit />;
      case '/asha/money':
        return <Money />;
      case '/asha/emergency':
        return <Emergency />;
      case '/asha/settings':
        return <Settings />;
      default:
        return <Home />;
    }
  })();

  return (
    <AshaCtx.Provider value={{ rt, ui, sync, mic, say, openSync: () => setSheet(true), today }}>
      {error && (
        <p className="notice" role="alert" style={{ margin: 12 }}>
          <Icon name="warning" size={22} />
          {error}
        </p>
      )}
      {/* Keyed on the path so every change of screen gets the entrance animation. */}
      <div key={path}>{screen}</div>
      {/* While she talks on any screen but the chat (which shows it in its message box). */}
      {(mic.listening || mic.thinking) && !inChat && (
        <ListeningPanel
          lang={ui.language}
          state={mic.listening ? 'listening' : 'thinking'}
          getBands={mic.bands}
          onStop={mic.toggle}
        />
      )}
      {sheet && <OutboxSheet onClose={() => setSheet(false)} />}
      {toast && <Toast>{toast}</Toast>}
    </AshaCtx.Provider>
  );
}
