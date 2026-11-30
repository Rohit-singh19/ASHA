import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@asha/api-client';
import type { BeneficiaryDto, SyncBatch, SyncResponse } from '@asha/api-client';
import { IdbStore } from './store';
import type { OutboxItem } from './store';
import { MAX_BATCH, SyncEngine, backoffMs } from './sync';

let n = 0;
const fresh = () => new IdbStore(`test-${++n}-${Math.random()}`);

const person = (id: string): BeneficiaryDto => ({
  id,
  name: `Person ${id}`,
  category: 'pregnant',
  village: 'V',
  husbandName: null,
  consentGiven: true,
  ashaUserId: 'a1',
});

const visitItem = (id: string, over: Partial<OutboxItem> = {}): OutboxItem =>
  ({
    id,
    kind: 'visit',
    payload: {
      clientId: id,
      beneficiaryId: 'b1',
      visitType: 'pregnancy',
      fields: { weightKg: 54 },
      recordedAt: '2026-11-28T05:00:00.000Z',
    },
    createdAt: `2026-11-28T05:00:0${id.length % 10}.000Z`,
    holdUntil: null,
    attempts: 0,
    nextAttemptAt: null,
    state: 'queued',
    ...over,
  }) as OutboxItem;

const okResponse = (
  batch: SyncBatch,
  over: Partial<SyncResponse['results']> = {},
): SyncResponse => ({
  results: {
    visits: batch.visits.map((v) => ({ id: v.clientId, status: 'created' as const })),
    emergencies: batch.emergencies.map((e) => ({ id: e.id, status: 'created' as const })),
    consents: batch.consents.map((c) => ({ id: c.id, status: 'created' as const })),
    ...over,
  },
  refreshed: { beneficiaries: [person('b1'), person('b2')], dueList: [], alerts: [] },
});

function setup(opts: { online?: boolean; sync?: (b: SyncBatch) => Promise<SyncResponse> } = {}) {
  const store = fresh();
  const clock = { now: new Date('2026-11-28T05:00:00.000Z') };
  const online = { value: opts.online ?? true };
  const api = { sync: vi.fn(opts.sync ?? (async (b: SyncBatch) => okResponse(b))) };
  const statuses: string[] = [];
  const engine = new SyncEngine({
    store,
    api,
    now: () => clock.now,
    isOnline: () => online.value,
    onStatus: (s) => statuses.push(s.state),
    random: () => 0.5,
  });
  return { store, clock, online, api, engine, statuses };
}

describe('backoff', () => {
  it('doubles from 2 seconds up to a 5 minute cap (jitter centred at 1.0)', () => {
    const at = (a: number) => backoffMs(a, () => 0.5);
    expect([1, 2, 3, 4, 5].map(at)).toEqual([2000, 4000, 8000, 16000, 32000]);
    expect(at(20)).toBe(300_000);
  });
  it('spreads retries so thousands of phones do not wake together', () => {
    expect(backoffMs(3, () => 0)).toBe(6800);
    expect(backoffMs(3, () => 1)).toBe(9200);
  });
});

describe('sending the outbox', () => {
  let t: ReturnType<typeof setup>;
  beforeEach(() => {
    t = setup();
  });

  it('sends a visit, removes it from the outbox, marks the card synced and refreshes master data', async () => {
    await t.store.putVisit({
      clientId: 'v1',
      beneficiaryId: 'b1',
      beneficiaryName: 'x',
      visitType: 'pregnancy',
      fields: {},
      recordedAt: 'r',
      dangerCodes: [],
      synced: false,
    });
    await t.store.outboxPut(visitItem('v1'));
    const s = await t.engine.syncNow();
    expect(t.api.sync).toHaveBeenCalledTimes(1);
    expect(t.api.sync.mock.calls[0]?.[0].visits.map((v) => v.clientId)).toEqual(['v1']);
    expect(await t.store.outboxAll()).toEqual([]);
    expect((await t.store.getVisit('v1'))?.synced).toBe(true);
    expect((await t.store.getBeneficiaries()).map((b) => b.id).sort()).toEqual(['b1', 'b2']);
    expect(s).toMatchObject({
      state: 'idle',
      pending: 0,
      rejected: 0,
      lastSyncedAt: '2026-11-28T05:00:00.000Z',
    });
  });

  it('groups emergencies, consents and visits into one batch', async () => {
    await t.store.outboxPut(visitItem('v1'));
    await t.store.outboxPut({
      id: 'e1',
      kind: 'emergency',
      payload: { id: 'e1' },
      createdAt: '2026-11-28T05:00:00.000Z',
      holdUntil: null,
      attempts: 0,
      nextAttemptAt: null,
      state: 'queued',
    });
    await t.store.outboxPut({
      id: 'c1',
      kind: 'consent',
      payload: { id: 'c1', beneficiaryId: 'b1' },
      createdAt: '2026-11-28T05:00:00.000Z',
      holdUntil: null,
      attempts: 0,
      nextAttemptAt: null,
      state: 'queued',
    });
    await t.engine.syncNow();
    const batch = t.api.sync.mock.calls[0]?.[0] as SyncBatch;
    expect([batch.visits.length, batch.emergencies.length, batch.consents.length]).toEqual([
      1, 1, 1,
    ]);
    expect(await t.store.outboxAll()).toEqual([]);
  });

  it('treats a duplicate as done: the server already has it', async () => {
    t = setup({
      sync: async (b) =>
        okResponse(b, {
          visits: b.visits.map((v) => ({ id: v.clientId, status: 'duplicate' as const })),
        }),
    });
    await t.store.outboxPut(visitItem('v1'));
    await t.engine.syncNow();
    expect(await t.store.outboxAll()).toEqual([]);
  });

  it('keeps a rejected item, visible, instead of silently dropping it, and does not resend it', async () => {
    t = setup({
      sync: async (b) =>
        okResponse(b, {
          visits: [
            { id: 'v1', status: 'rejected' as const, error: { code: 'BAD_REQUEST', message: 'x' } },
            { id: 'v2', status: 'created' as const },
          ],
        }),
    });
    await t.store.outboxPut(visitItem('v1'));
    await t.store.outboxPut(visitItem('v22'));
    // The fake answers for v1 and v2; v2 is not in the outbox, which must be harmless.
    const s = await t.engine.syncNow();
    expect(s.rejected).toBe(1);
    const kept = await t.store.outboxGet('v1');
    expect(kept).toMatchObject({ state: 'rejected', error: 'BAD_REQUEST' });
    await t.engine.syncNow();
    const laterCalls = t.api.sync.mock.calls.slice(1);
    expect(laterCalls.some((c) => c[0].visits.some((v) => v.clientId === 'v1'))).toBe(false);
  });

  it('does not send a visit during its undo window, then sends it once the window has passed', async () => {
    await t.store.outboxPut(visitItem('v1', { holdUntil: '2026-11-28T05:00:10.000Z' }));
    expect((await t.engine.syncNow()).state).toBe('waiting');
    expect(t.api.sync).not.toHaveBeenCalled();
    t.clock.now = new Date('2026-11-28T05:00:11.000Z');
    await t.engine.syncNow();
    expect(t.api.sync).toHaveBeenCalledTimes(1);
  });

  it('with no network, keeps everything and says it is waiting, without calling the server', async () => {
    t = setup({ online: false });
    await t.store.outboxPut(visitItem('v1'));
    const s = await t.engine.syncNow();
    expect(s).toMatchObject({ state: 'waiting', pending: 1 });
    expect(t.api.sync).not.toHaveBeenCalled();
    t.online.value = true;
    expect((await t.engine.syncNow()).pending).toBe(0);
  });

  it('on a network error, keeps the record and retries later with growing delays', async () => {
    t = setup({
      sync: async () => {
        throw new ApiError(0, 'NETWORK', 'No network.', true);
      },
    });
    await t.store.outboxPut(visitItem('v1'));
    await t.engine.syncNow();
    let item = await t.store.outboxGet('v1');
    expect(item).toMatchObject({ attempts: 1, state: 'queued' });
    expect(item?.nextAttemptAt).toBe('2026-11-28T05:00:02.000Z');

    // Too early: nothing is sent.
    await t.engine.syncNow();
    expect(t.api.sync).toHaveBeenCalledTimes(1);

    t.clock.now = new Date('2026-11-28T05:00:03.000Z');
    await t.engine.syncNow();
    item = await t.store.outboxGet('v1');
    expect(item?.attempts).toBe(2);
    expect(item?.nextAttemptAt).toBe('2026-11-28T05:00:07.000Z'); // +4 s
    expect(t.api.sync).toHaveBeenCalledTimes(2);
  });

  it('never loses a record on an unexpected server error', async () => {
    t = setup({
      sync: async () => {
        throw new ApiError(500, 'INTERNAL', 'boom');
      },
    });
    await t.store.outboxPut(visitItem('v1'));
    await t.engine.syncNow();
    expect(await t.store.outboxGet('v1')).toMatchObject({ state: 'queued', attempts: 1 });
  });

  it('stops and reports signed out on 401, keeping the records', async () => {
    t = setup({
      sync: async () => {
        throw new ApiError(401, 'UNAUTHORIZED', 'x');
      },
    });
    await t.store.outboxPut(visitItem('v1'));
    const s = await t.engine.syncNow();
    expect(s.state).toBe('signed_out');
    expect(await t.store.outboxAll()).toHaveLength(1);
  });

  it('splits more than 200 items into several batches', async () => {
    for (let i = 0; i < MAX_BATCH + 5; i++)
      await t.store.outboxPut(visitItem(`visit-${String(i).padStart(4, '0')}`));
    await t.engine.syncNow();
    expect(t.api.sync.mock.calls.map((c) => c[0].visits.length)).toEqual([MAX_BATCH, 5]);
    expect(await t.store.outboxAll()).toEqual([]);
  });

  it('shares one run between overlapping calls', async () => {
    await t.store.outboxPut(visitItem('v1'));
    await Promise.all([t.engine.syncNow(), t.engine.syncNow(), t.engine.syncNow()]);
    expect(t.api.sync).toHaveBeenCalledTimes(1);
  });

  it('reports idle with nothing to do and counts pending without touching the network', async () => {
    expect((await t.engine.syncNow()).state).toBe('idle');
    await t.store.outboxPut(visitItem('v1', { holdUntil: '2999-01-01T00:00:00.000Z' }));
    expect(await t.engine.refresh()).toMatchObject({ pending: 1 });
  });
});

describe('local store', () => {
  it('replaces beneficiaries wholesale (master data is server-authoritative)', async () => {
    const s = fresh();
    await s.setBeneficiaries([person('a'), person('b')]);
    await s.setBeneficiaries([person('c')]);
    expect((await s.getBeneficiaries()).map((b) => b.id)).toEqual(['c']);
  });
  it('lists visits newest first', async () => {
    const s = fresh();
    const v = (id: string, at: string) => ({
      clientId: id,
      beneficiaryId: 'b',
      beneficiaryName: 'n',
      visitType: 'child',
      fields: {},
      recordedAt: at,
      dangerCodes: [],
      synced: false,
    });
    await s.putVisit(v('old', '2026-11-01T00:00:00Z'));
    await s.putVisit(v('new', '2026-11-28T00:00:00Z'));
    expect((await s.listVisits()).map((x) => x.clientId)).toEqual(['new', 'old']);
  });
  it('wipes everything when a different person signs in on a shared phone', async () => {
    const s = fresh();
    await s.setKv('prefs', { a: 1 });
    await s.setBeneficiaries([person('a')]);
    await s.outboxPut(visitItem('v1'));
    await s.clearUserData();
    expect([await s.getKv('prefs'), await s.getBeneficiaries(), await s.outboxAll()]).toEqual([
      undefined,
      [],
      [],
    ]);
  });
});

describe('knowing whether the server is really reachable', () => {
  it('starts optimistic, becomes unreachable after a network error and recovers on success', async () => {
    let fail = true;
    const t = setup({
      sync: async (b) => {
        if (fail) throw new ApiError(0, 'NETWORK', 'No network.', true);
        return okResponse(b);
      },
    });
    expect(t.engine.isReachable()).toBe(true);
    await t.store.outboxPut(visitItem('v1'));
    await t.engine.syncNow();
    expect(t.engine.isReachable()).toBe(false);
    fail = false;
    t.clock.now = new Date('2026-11-28T05:01:00.000Z');
    await t.engine.syncNow();
    expect(t.engine.isReachable()).toBe(true);
  });
  it('a gateway error (server restarting) counts as unreachable; a 400 does not', async () => {
    const gw = setup({
      sync: async () => {
        throw new ApiError(502, 'HTTP_502', 'x', true);
      },
    });
    await gw.store.outboxPut(visitItem('v1'));
    await gw.engine.syncNow();
    expect(gw.engine.isReachable()).toBe(false);
    const bad = setup({
      sync: async () => {
        throw new ApiError(400, 'BAD_REQUEST', 'x');
      },
    });
    await bad.store.outboxPut(visitItem('v1'));
    await bad.engine.syncNow();
    expect(bad.engine.isReachable()).toBe(true);
  });
});
