import { randomUUID } from 'node:crypto';
import type { Logger } from 'pino';
import type { Actor } from '@asha/domain';
import type { Config } from './config';
import type { Db } from './db/client';
import type { EventBus } from './events/bus';
import type { AiRuntime } from './modules/ai/types';
import type { Metrics } from './observability';

/** Everything a module needs, passed in so tests can substitute the clock and database. */
export interface AppContext {
  config: Config;
  db: Db;
  bus: EventBus;
  logger: Logger;
  metrics: Metrics;
  ai: AiRuntime;
  now: () => Date;
  newId: () => string;
}

export const defaultClock = (): Date => new Date();
export const defaultNewId = (): string => randomUUID();

export interface AuthedActor extends Actor {
  name: string;
  language: string;
}

declare global {
  // Express's documented way to add request properties.
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      requestId: string;
      actor?: AuthedActor;
    }
  }
}
