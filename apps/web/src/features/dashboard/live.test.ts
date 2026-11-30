import { describe, expect, it } from 'vitest';
import { LiveAlerts, ageLabel, isLate, minutesSince, triageOrder } from './live';
import type { EventSourceLike, LiveEventName, LiveState } from './live';

class FakeSource implements EventSourceLike {
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  handlers = new Map<string, (e: { data?: string }) => void>();
  addEventListener(type: string, l: (e: { data?: string }) => void) {
    this.handlers.set(type, l);
  }
  close() {
    this.closed = true;
  }
}

function setup(url: string | null = '/s?token=t') {
  const src = new FakeSource();
  const states: LiveState[] = [];
  const events: [LiveEventName, string][] = [];
  const live = new LiveAlerts({
    url: () => url,
    create: () => src,
    onState: (s) => states.push(s),
    onEvent: (n, d) => events.push([n, d.id]),
  });
  return { src, states, events, live };
}

describe('LiveAlerts', () => {
  it('reports connecting, live, then reconnecting', () => {
    const { src, states, live } = setup();
    live.start();
    src.onopen?.();
    src.onerror?.();
    expect(states).toEqual(['connecting', 'live', 'reconnecting']);
  });

  it('passes parsed events through and ignores malformed ones', () => {
    const { src, events, live } = setup();
    live.start();
    src.handlers.get('alert.created')?.({ data: '{"id":"a1","urgent":true}' });
    src.handlers.get('alert.created')?.({ data: 'not json' });
    expect(events).toEqual([['alert.created', 'a1']]);
  });

  it('does nothing without a session and closes on stop', () => {
    const none = setup(null);
    none.live.start();
    expect(none.states).toEqual([]);
    const { src, live } = setup();
    live.start();
    live.stop();
    expect(src.closed).toBe(true);
  });
});

describe('waiting time', () => {
  const now = new Date('2026-01-01T12:00:00Z');
  it('counts whole minutes and never goes negative', () => {
    expect(minutesSince('2026-01-01T11:30:00Z', now)).toBe(30);
    expect(minutesSince('2026-01-01T12:05:00Z', now)).toBe(0);
  });
  it('labels in English and Hindi', () => {
    expect(ageLabel(0)).toBe('just now');
    expect(ageLabel(45)).toBe('45 min');
    expect(ageLabel(125)).toBe('2 h 5 min');
    expect(ageLabel(3000)).toBe('2 d');
    expect(ageLabel(12, 'hi')).toBe('12 मिनट');
  });
  it('is late only while open and past the service level', () => {
    expect(isLate(true, 16)).toBe(true);
    expect(isLate(true, 15)).toBe(false);
    expect(isLate(false, 61)).toBe(true);
    expect(isLate(false, 61, 'handled')).toBe(false);
  });
  it('puts urgent first, then the longest waiting', () => {
    const list = triageOrder([
      { id: 'n-old', urgent: false, createdAt: '2026-01-01T08:00:00Z' },
      { id: 'u-new', urgent: true, createdAt: '2026-01-01T11:00:00Z' },
      { id: 'u-old', urgent: true, createdAt: '2026-01-01T10:00:00Z' },
    ]);
    expect(list.map((a) => a.id)).toEqual(['u-old', 'u-new', 'n-old']);
  });
});
