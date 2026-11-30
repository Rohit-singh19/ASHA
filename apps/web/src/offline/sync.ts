import { ApiError } from '@asha/api-client';
import type { ApiClient, ItemResult, SyncBatch } from '@asha/api-client';
import type { OutboxItem, Store } from './store';

export type SyncState = 'idle' | 'syncing' | 'waiting' | 'signed_out';

export interface SyncStatus {
  state: SyncState;
  /** Items still to send (visits, emergencies, consents). */
  pending: number;
  /** Items the server refused: they need a person to look at them. */
  rejected: number;
  lastSyncedAt: string | null;
}

export const MAX_BATCH = 200;
const BASE_DELAY_MS = 2_000;
const MAX_DELAY_MS = 5 * 60_000;

/** 2 s, 4 s, 8 s ... capped at 5 minutes. A little jitter keeps many phones from retrying together. */
export function backoffMs(attempts: number, random: () => number = Math.random): number {
  const base = Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** Math.max(0, attempts - 1));
  return Math.round(base * (0.85 + random() * 0.3));
}

interface Deps {
  store: Store;
  api: Pick<ApiClient, 'sync'>;
  now: () => Date;
  isOnline: () => boolean;
  onStatus?: (s: SyncStatus) => void;
  random?: () => number;
}

/**
 * Sends the outbox to the server when there is a network, and keeps trying with
 * exponential backoff when there is not. Safe to call as often as you like: calls that
 * overlap share one run. Every item is idempotent on the server, so a retry after a
 * dropped connection can never create a duplicate.
 */
export class SyncEngine {
  private running: Promise<SyncStatus> | null = null;
  private status: SyncStatus = { state: 'idle', pending: 0, rejected: 0, lastSyncedAt: null };
  /**
   * Can we actually reach our server? `navigator.onLine` only says the phone has a network
   * interface, not that our server answers (a village hotspot with no uplink looks "online").
   * Updated by every sync result and by health probes.
   */
  private reachable = true;

  constructor(private d: Deps) {}

  isReachable(): boolean {
    return this.reachable;
  }
  setReachable(v: boolean): void {
    this.reachable = v;
  }

  getStatus(): SyncStatus {
    return this.status;
  }

  private set(patch: Partial<SyncStatus>): void {
    this.status = { ...this.status, ...patch };
    this.d.onStatus?.(this.status);
  }

  /** Recount what is waiting, without touching the network. */
  async refresh(): Promise<SyncStatus> {
    const items = await this.d.store.outboxAll();
    this.set({
      pending: items.filter((i) => i.state === 'queued').length,
      rejected: items.filter((i) => i.state === 'rejected').length,
    });
    return this.status;
  }

  syncNow(): Promise<SyncStatus> {
    this.running ??= this.run().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async run(): Promise<SyncStatus> {
    await this.refresh();
    if (this.status.state === 'signed_out') return this.status;
    const due = await this.dueItems();
    if (due.length === 0) {
      // Nothing is ready to send: either nothing is queued, or items are held or backing off.
      this.set({ state: this.status.pending > 0 ? 'waiting' : 'idle' });
      return this.status;
    }
    if (!this.d.isOnline()) {
      this.set({ state: 'waiting' });
      return this.status;
    }
    this.set({ state: 'syncing' });
    for (let i = 0; i < due.length; i += MAX_BATCH) {
      const ok = await this.sendBatch(due.slice(i, i + MAX_BATCH));
      if (!ok) break;
    }
    await this.refresh();
    if (this.status.state === 'syncing')
      this.set({ state: this.status.pending > 0 ? 'waiting' : 'idle' });
    return this.status;
  }

  private async dueItems(): Promise<OutboxItem[]> {
    const t = this.d.now().getTime();
    const all = await this.d.store.outboxAll();
    return all.filter(
      (i) =>
        i.state === 'queued' &&
        (i.holdUntil === null || Date.parse(i.holdUntil) <= t) &&
        (i.nextAttemptAt === null || Date.parse(i.nextAttemptAt) <= t),
    );
  }

  /** Returns false if the batch could not be delivered (stop and wait for the next try). */
  private async sendBatch(items: OutboxItem[]): Promise<boolean> {
    const batch: SyncBatch = { visits: [], emergencies: [], consents: [] };
    for (const i of items) {
      if (i.kind === 'visit') batch.visits.push(i.payload);
      else if (i.kind === 'emergency') batch.emergencies.push(i.payload);
      else batch.consents.push(i.payload);
    }
    try {
      const res = await this.d.api.sync(batch);
      this.reachable = true;
      const all: ItemResult[] = [
        ...res.results.emergencies,
        ...res.results.consents,
        ...res.results.visits,
      ];
      for (const r of all) await this.apply(r);
      await this.d.store.setBeneficiaries(res.refreshed.beneficiaries);
      await this.d.store.setKv('dueList', res.refreshed.dueList);
      await this.d.store.setKv('alerts', res.refreshed.alerts);
      this.set({ lastSyncedAt: this.d.now().toISOString() });
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        this.set({ state: 'signed_out' });
        return false;
      }
      if (err instanceof ApiError && err.network) this.reachable = false;
      // No network (or the server is restarting): keep everything and back off. Anything else
      // the server said about the whole request is also kept, so a bug can never lose a record.
      await this.backoff(items);
      this.set({ state: 'waiting' });
      return false;
    }
  }

  private async apply(r: ItemResult): Promise<void> {
    const item = await this.d.store.outboxGet(r.id);
    if (!item) return;
    if (r.status === 'rejected') {
      await this.d.store.outboxPut({
        ...item,
        state: 'rejected',
        error: r.error?.code ?? 'rejected',
      });
      return;
    }
    await this.d.store.outboxRemove(r.id);
    if (item.kind === 'visit') {
      const v = await this.d.store.getVisit(r.id);
      if (v) await this.d.store.putVisit({ ...v, synced: true });
    }
  }

  private async backoff(items: OutboxItem[]): Promise<void> {
    const now = this.d.now().getTime();
    for (const i of items) {
      const attempts = i.attempts + 1;
      await this.d.store.outboxPut({
        ...i,
        attempts,
        nextAttemptAt: new Date(now + backoffMs(attempts, this.d.random)).toISOString(),
      });
    }
  }
}
