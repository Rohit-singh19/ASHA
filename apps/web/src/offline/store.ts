import { openDB } from 'idb';
import type { IDBPDatabase } from 'idb';
import type {
  BeneficiaryDto,
  ConsentPayload,
  EmergencyPayload,
  VisitPayload,
} from '@asha/api-client';
import type { VisitFields } from '@asha/domain';

/**
 * Everything the ASHA app needs to keep working with no network lives here, in
 * IndexedDB (docs/adr/0002). Every record is written here first and only then queued to
 * be sent; the network is never on the critical path of saving.
 */

export type OutboxItem =
  | OutboxBase<'visit', VisitPayload>
  | OutboxBase<'emergency', EmergencyPayload>
  | OutboxBase<'consent', ConsentPayload>;

interface OutboxBase<K extends string, P> {
  /** Same as the payload's client id: the server uses it to make the write idempotent. */
  id: string;
  kind: K;
  payload: P;
  createdAt: string;
  /** Not sent before this time. Visits are held for the 10 s undo window. */
  holdUntil: string | null;
  attempts: number;
  nextAttemptAt: string | null;
  /** `rejected` = the server refused it (bad data). It stays visible instead of vanishing. */
  state: 'queued' | 'rejected';
  error?: string;
}

/** A saved visit as shown back to her: a picture card, even before it reaches the server. */
export interface LocalVisit {
  clientId: string;
  beneficiaryId: string;
  beneficiaryName: string;
  visitType: string;
  fields: VisitFields;
  recordedAt: string;
  dangerCodes: string[];
  synced: boolean;
}

export interface Store {
  getKv<T>(key: string): Promise<T | undefined>;
  setKv(key: string, value: unknown): Promise<void>;
  setBeneficiaries(list: BeneficiaryDto[]): Promise<void>;
  getBeneficiaries(): Promise<BeneficiaryDto[]>;
  putVisit(v: LocalVisit): Promise<void>;
  getVisit(clientId: string): Promise<LocalVisit | undefined>;
  deleteVisit(clientId: string): Promise<void>;
  listVisits(): Promise<LocalVisit[]>;
  outboxPut(item: OutboxItem): Promise<void>;
  outboxGet(id: string): Promise<OutboxItem | undefined>;
  outboxRemove(id: string): Promise<void>;
  outboxAll(): Promise<OutboxItem[]>;
  /** For a shared phone: a different person signing in must not see the last person's data. */
  clearUserData(): Promise<void>;
}

const DB_NAME = 'asha-saathi';
const DB_VERSION = 1;

export class IdbStore implements Store {
  private dbp: Promise<IDBPDatabase>;

  constructor(name = DB_NAME) {
    this.dbp = openDB(name, DB_VERSION, {
      upgrade(db) {
        db.createObjectStore('kv');
        db.createObjectStore('beneficiaries', { keyPath: 'id' });
        db.createObjectStore('visits', { keyPath: 'clientId' });
        db.createObjectStore('outbox', { keyPath: 'id' });
      },
    });
  }

  async getKv<T>(key: string): Promise<T | undefined> {
    return (await (await this.dbp).get('kv', key)) as T | undefined;
  }
  async setKv(key: string, value: unknown): Promise<void> {
    await (await this.dbp).put('kv', value, key);
  }

  async setBeneficiaries(list: BeneficiaryDto[]): Promise<void> {
    const db = await this.dbp;
    const tx = db.transaction('beneficiaries', 'readwrite');
    // Master data is server-authoritative: replace, never merge.
    await tx.store.clear();
    for (const b of list) await tx.store.put(b);
    await tx.done;
  }
  async getBeneficiaries(): Promise<BeneficiaryDto[]> {
    return (await (await this.dbp).getAll('beneficiaries')) as BeneficiaryDto[];
  }

  async putVisit(v: LocalVisit): Promise<void> {
    await (await this.dbp).put('visits', v);
  }
  async getVisit(clientId: string): Promise<LocalVisit | undefined> {
    return (await (await this.dbp).get('visits', clientId)) as LocalVisit | undefined;
  }
  async deleteVisit(clientId: string): Promise<void> {
    await (await this.dbp).delete('visits', clientId);
  }
  async listVisits(): Promise<LocalVisit[]> {
    const all = (await (await this.dbp).getAll('visits')) as LocalVisit[];
    return all.sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
  }

  async outboxPut(item: OutboxItem): Promise<void> {
    await (await this.dbp).put('outbox', item);
  }
  async outboxGet(id: string): Promise<OutboxItem | undefined> {
    return (await (await this.dbp).get('outbox', id)) as OutboxItem | undefined;
  }
  async outboxRemove(id: string): Promise<void> {
    await (await this.dbp).delete('outbox', id);
  }
  async outboxAll(): Promise<OutboxItem[]> {
    const all = (await (await this.dbp).getAll('outbox')) as OutboxItem[];
    return all.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async clearUserData(): Promise<void> {
    const db = await this.dbp;
    for (const name of ['kv', 'beneficiaries', 'visits', 'outbox'] as const) await db.clear(name);
  }
}
