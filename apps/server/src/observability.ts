import { pino } from 'pino';
import type { Logger } from 'pino';
import client from 'prom-client';

/**
 * Logs redact personal and health fields (spec section 17). Request ids are added per
 * request by a child logger.
 */
export function createLogger(level: string): Logger {
  return pino({
    level,
    redact: {
      paths: [
        'req.headers.authorization',
        '*.authorization',
        '*.token',
        '*.name',
        '*.fields',
        '*.transcript',
        '*.transcriptRef',
        '*.husbandName',
        '*.problem',
        '*.landmark',
      ],
      censor: '[redacted]',
    },
  });
}

export interface Metrics {
  registry: client.Registry;
  httpDuration: client.Histogram<'method' | 'route' | 'status'>;
  providerLatency: client.Histogram<'provider'>;
  providerErrors: client.Counter<'provider'>;
  fallbacks: client.Counter<'capability'>;
  syncBacklog: client.Gauge;
  openAlerts: client.Gauge;
}

/** A registry per app instance, so tests can create many apps without clashing. */
export function createMetrics(): Metrics {
  const registry = new client.Registry();
  client.collectDefaultMetrics({ register: registry });
  return {
    registry,
    httpDuration: new client.Histogram({
      name: 'http_request_duration_seconds',
      help: 'HTTP request latency',
      labelNames: ['method', 'route', 'status'],
      buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
      registers: [registry],
    }),
    providerLatency: new client.Histogram({
      name: 'provider_latency_seconds',
      help: 'AI provider latency',
      labelNames: ['provider'],
      registers: [registry],
    }),
    providerErrors: new client.Counter({
      name: 'provider_errors_total',
      help: 'AI provider errors',
      labelNames: ['provider'],
      registers: [registry],
    }),
    fallbacks: new client.Counter({
      name: 'provider_fallbacks_total',
      help: 'Times routing fell back to another model',
      labelNames: ['capability'],
      registers: [registry],
    }),
    syncBacklog: new client.Gauge({
      name: 'sync_backlog_items',
      help: 'Items received in the most recent sync batch that were new',
      registers: [registry],
    }),
    openAlerts: new client.Gauge({
      name: 'open_alerts',
      help: 'Alerts waiting to be handled',
      registers: [registry],
    }),
  };
}
