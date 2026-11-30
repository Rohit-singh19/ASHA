import type { DangerSign } from './danger';

/**
 * Domain events for the in-process bus (docs/adr/0001). Modules react to events
 * rather than calling each other, so a later move to a message queue is mechanical.
 */
export interface DomainEventMap {
  'visit.recorded': {
    visitClientId: string;
    beneficiaryId: string;
    ashaUserId: string;
    visitType: string;
    recordedAt: string;
    orgPath: string[];
  };
  'danger.detected': { visitClientId: string; beneficiaryId: string; signs: DangerSign[] };
  /** orgPath lets the live stream deliver the alert only to people whose scope covers it. */
  'alert.created': { alertId: string; urgent: boolean; orgPath: string[] };
  'alert.handled': { alertId: string; handledBy: string; orgPath: string[] };
  'emergency.raised': { emergencyId: string; ashaUserId: string; orgPath: string[] };
}
export type DomainEventName = keyof DomainEventMap;
