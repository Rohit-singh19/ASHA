import { useCallback, useEffect, useRef, useState } from 'react';
import type { AlertDto, DashboardSummary, EmergencyDto } from '@asha/api-client';
import { api, loadSession } from '../../session';
import { playEarcon } from '../../voice/earcons';
import { LiveAlerts } from './live';
import type { EventSourceLike, LiveState } from './live';

export interface DashboardData {
  summary: DashboardSummary;
  open: AlertDto[];
  handled: AlertDto[];
  emergencies: EmergencyDto[];
  loadedAt: Date;
}

/**
 * Everything the ANM dashboard shows, kept fresh two ways: instantly through the live
 * stream, and by a slow poll as a safety net (a proxy can swallow server-sent events). A new
 * alert flashes, chimes and shows in the browser tab title, because the ANM is not always
 * looking at this tab.
 */
export function useDashboard(enabled: boolean) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [live, setLive] = useState<LiveState>('connecting');
  const [error, setError] = useState<string | null>(null);
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const mounted = useRef(true);

  const refresh = useCallback(async (): Promise<void> => {
    try {
      const [summary, open, handled, em] = await Promise.all([
        api.dashboardSummary(),
        api.alerts('open'),
        api.alerts('handled'),
        api.emergencies(),
      ]);
      if (!mounted.current) return;
      setData({
        summary,
        open: open.alerts,
        handled: handled.alerts.slice(0, 20),
        emergencies: em.emergencies,
        loadedAt: new Date(),
      });
      setError(null);
    } catch {
      if (mounted.current)
        setError('Could not reach the server. Showing the last information we had.');
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    if (!enabled) return;
    void refresh();
    const stream = new LiveAlerts({
      url: () => {
        const token = loadSession()?.token;
        return token ? `/api/alerts/stream?token=${encodeURIComponent(token)}` : null;
      },
      create: (url) => new EventSource(url) as unknown as EventSourceLike,
      onState: setLive,
      onEvent: (name, d) => {
        if (name !== 'alert.handled') {
          playEarcon('alert');
          setFresh((prev) => new Set(prev).add(d.id));
          // The highlight fades after a few seconds; the card stays.
          window.setTimeout(
            () =>
              setFresh((prev) => {
                const next = new Set(prev);
                next.delete(d.id);
                return next;
              }),
            12_000,
          );
        }
        void refresh();
      },
    });
    stream.start();
    const poll = window.setInterval(() => void refresh(), 30_000);
    return () => {
      mounted.current = false;
      stream.stop();
      window.clearInterval(poll);
    };
  }, [enabled, refresh]);

  const openCount =
    (data?.open.length ?? 0) + (data?.emergencies.filter((e) => e.status === 'open').length ?? 0);
  useEffect(() => {
    document.title =
      openCount > 0 ? `(${openCount}) ASHA Saathi: alerts` : 'ASHA Saathi · आशा साथी';
    return () => {
      document.title = 'ASHA Saathi · आशा साथी';
    };
  }, [openCount]);

  /** Optimistic: the card moves to "handled" at once; if the server says no, it comes back. */
  const handleAlert = useCallback(
    async (id: string): Promise<boolean> => {
      setData((d) => {
        if (!d) return d;
        const a = d.open.find((x) => x.id === id);
        if (!a) return d;
        return {
          ...d,
          open: d.open.filter((x) => x.id !== id),
          handled: [{ ...a, status: 'handled', handledAt: new Date().toISOString() }, ...d.handled],
        };
      });
      try {
        await api.handleAlert(id);
        void refresh();
        return true;
      } catch {
        void refresh();
        return false;
      }
    },
    [refresh],
  );

  const handleEmergency = useCallback(
    async (id: string): Promise<boolean> => {
      try {
        await api.handleEmergency(id);
        void refresh();
        return true;
      } catch {
        return false;
      }
    },
    [refresh],
  );

  return { data, live, error, fresh, refresh, handleAlert, handleEmergency };
}
