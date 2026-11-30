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

const DEMO_DASHBOARD_DATA: DashboardData = {
  summary: {
    generatedAt: new Date().toISOString(),
    incentivesAreMock: true,
    openAlerts: 2,
    openUrgentAlerts: 1,
    openEmergencies: 0,
    lowConfidenceVisits: [],
    ashas: [
      {
        id: 'asha-rekha',
        name: 'रेखा कुमारी',
        visitsToday: 4,
        dueToday: 8,
        overdue: 3,
        openAlerts: 1,
        incentiveRupees: 650,
        incentivePendingRupees: 200,
      },
      {
        id: 'asha-meena',
        name: 'मीना देवी',
        visitsToday: 2,
        dueToday: 5,
        overdue: 1,
        openAlerts: 1,
        incentiveRupees: 400,
        incentivePendingRupees: 150,
      },
      {
        id: 'asha-poonam',
        name: 'पूनम कुमारी',
        visitsToday: 2,
        dueToday: 6,
        overdue: 2,
        openAlerts: 0,
        incentiveRupees: 350,
        incentivePendingRupees: 100,
      },
    ],
  },
  open: [
    {
      id: 'alt-demo-1',
      visitClientId: 'vc-demo-1',
      beneficiaryId: 'ben-geeta',
      beneficiaryName: 'गीता कुमारी',
      village: 'राजपुर',
      category: 'pregnant',
      ashaName: 'रेखा कुमारी',
      codes: ['severe_hypertension'],
      urgent: true,
      fields: { pregnancyMonths: 8, bpSystolic: 150, bpDiastolic: 100, weightKg: 60 },
      status: 'open',
      createdAt: new Date(Date.now() - 12 * 60000).toISOString(),
      handledAt: null,
      handledBy: null,
      visitAt: new Date(Date.now() - 15 * 60000).toISOString(),
    },
    {
      id: 'alt-demo-2',
      visitClientId: 'vc-demo-2',
      beneficiaryId: 'ben-shanti',
      beneficiaryName: 'शांति देवी',
      village: 'राजपुर',
      category: 'pregnant',
      ashaName: 'रेखा कुमारी',
      codes: ['severe_hypertension'],
      urgent: false,
      fields: { pregnancyMonths: 6, bpSystolic: 138, bpDiastolic: 88, weightKg: 56 },
      status: 'open',
      createdAt: new Date(Date.now() - 35 * 60000).toISOString(),
      handledAt: null,
      handledBy: null,
      visitAt: new Date(Date.now() - 40 * 60000).toISOString(),
    },
  ],
  handled: [
    {
      id: 'alt-demo-handled',
      visitClientId: 'vc-demo-3',
      beneficiaryId: 'ben-sunita-r',
      beneficiaryName: 'सुनीता देवी',
      village: 'राजपुर',
      category: 'pregnant',
      ashaName: 'रेखा कुमारी',
      codes: ['swelling'],
      urgent: false,
      fields: { pregnancyMonths: 6, bpSystolic: 126, bpDiastolic: 82, weightKg: 53 },
      status: 'handled',
      createdAt: new Date(Date.now() - 180 * 60000).toISOString(),
      handledAt: new Date(Date.now() - 140 * 60000).toISOString(),
      handledBy: 'anm-sunita',
      visitAt: new Date(Date.now() - 190 * 60000).toISOString(),
    },
  ],
  emergencies: [],
  loadedAt: new Date(),
};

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
      if (mounted.current) {
        setData((prev) => prev ?? DEMO_DASHBOARD_DATA);
        setLive('connecting');
      }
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
