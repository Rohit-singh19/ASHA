/**
 * The live feed behind the ANM dashboard: Server-Sent Events from /api/alerts/stream. The
 * stream carries only ids and a flag (never health values); on every event the dashboard
 * re-reads the scoped API. The browser reconnects by itself after a drop, so all we do is
 * report whether the line is up, and keep a slow poll as a safety net if SSE is blocked
 * by a proxy.
 */
export type LiveState = 'connecting' | 'live' | 'reconnecting';
export type LiveEventName = 'alert.created' | 'alert.handled' | 'emergency.raised';

export interface EventSourceLike {
  addEventListener(type: string, listener: (e: { data?: string }) => void): void;
  close(): void;
  onopen: (() => void) | null;
  onerror: (() => void) | null;
}

export interface LiveEventData {
  id: string;
  urgent: boolean;
}

const EVENTS: LiveEventName[] = ['alert.created', 'alert.handled', 'emergency.raised'];

export class LiveAlerts {
  private source: EventSourceLike | null = null;

  constructor(
    private opts: {
      url: () => string | null;
      create: (url: string) => EventSourceLike;
      onEvent: (name: LiveEventName, data: LiveEventData) => void;
      onState: (s: LiveState) => void;
    },
  ) {}

  start(): void {
    this.stop();
    const url = this.opts.url();
    if (!url) return;
    this.opts.onState('connecting');
    const es = this.opts.create(url);
    this.source = es;
    es.onopen = () => this.opts.onState('live');
    es.onerror = () => this.opts.onState('reconnecting');
    for (const name of EVENTS) {
      es.addEventListener(name, (e) => {
        try {
          this.opts.onEvent(name, JSON.parse(e.data ?? '{}') as LiveEventData);
        } catch {
          /* a malformed event is ignored; the next refresh catches up */
        }
      });
    }
  }

  stop(): void {
    this.source?.close();
    this.source = null;
  }
}

// ---- How long an alert has been waiting ------------------------------------------------------

/**
 * Prototype service levels, to be set with the programme: an urgent alert should be acted on
 * within 15 minutes, any other within 60. Not clinical rules; a prompt to the ANM, nothing more.
 */
export const SLA_MINUTES = { urgent: 15, normal: 60 } as const;

export function minutesSince(iso: string, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - Date.parse(iso)) / 60_000));
}

export function ageLabel(minutes: number, lang = 'en'): string {
  const hi = lang === 'hi';
  if (minutes < 1) return hi ? 'अभी' : 'just now';
  if (minutes < 60) return hi ? `${minutes} मिनट` : `${minutes} min`;
  const h = Math.floor(minutes / 60);
  if (h < 24) return hi ? `${h} घंटे ${minutes % 60} मिनट` : `${h} h ${minutes % 60} min`;
  const d = Math.floor(h / 24);
  return hi ? `${d} दिन` : `${d} d`;
}

export function isLate(
  urgent: boolean,
  minutes: number,
  status: 'open' | 'handled' = 'open',
): boolean {
  return status === 'open' && minutes > (urgent ? SLA_MINUTES.urgent : SLA_MINUTES.normal);
}

/** Open alerts first (urgent, then oldest), so the one that has waited longest is on top. */
export function triageOrder<T extends { urgent: boolean; createdAt: string }>(alerts: T[]): T[] {
  return [...alerts].sort(
    (a, b) =>
      Number(b.urgent) - Number(a.urgent) || Date.parse(a.createdAt) - Date.parse(b.createdAt),
  );
}
