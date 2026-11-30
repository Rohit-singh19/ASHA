import type { VisitFields } from './visit-types';

/**
 * PROTOTYPE VALUES. These thresholds and rules MUST be reviewed and approved by a
 * clinician before any real use. Danger decisions are deterministic code, never an
 * AI model (see docs/adr/0006). The admin UI shows this status as a warning.
 */
export const CLINICAL_REVIEW_STATUS = 'unreviewed' as const;

export const DANGER_THRESHOLDS = {
  systolicHigh: 140,
  diastolicHigh: 90,
} as const;

export const DANGER_CODES = [
  'high_bp',
  'swelling_with_high_bp',
  'bleeding',
  'fits',
  'newborn_not_feeding',
  'high_fever',
] as const;
export type DangerCode = (typeof DANGER_CODES)[number];

export interface DangerSign {
  code: DangerCode;
  /** `urgent` = ASHA should phone the ANM now, not wait for sync. */
  severity: 'danger' | 'urgent';
}

export function isHighBp(fields: VisitFields): boolean {
  const sys = fields.bpSystolic;
  const dia = fields.bpDiastolic;
  return (
    (typeof sys === 'number' && sys >= DANGER_THRESHOLDS.systolicHigh) ||
    (typeof dia === 'number' && dia >= DANGER_THRESHOLDS.diastolicHigh)
  );
}

/** Pure and synchronous so it runs identically on device (offline) and on the server. */
export function evaluateDanger(fields: VisitFields): DangerSign[] {
  const signs: DangerSign[] = [];
  const highBp = isHighBp(fields);
  if (highBp) signs.push({ code: 'high_bp', severity: 'danger' });
  if (highBp && fields.swelling === true) {
    signs.push({ code: 'swelling_with_high_bp', severity: 'urgent' });
  }
  if (fields.bleeding === true) signs.push({ code: 'bleeding', severity: 'urgent' });
  if (fields.fits === true) signs.push({ code: 'fits', severity: 'urgent' });
  if (fields.feedingWell === false) signs.push({ code: 'newborn_not_feeding', severity: 'danger' });
  if (fields.highFever === true) signs.push({ code: 'high_fever', severity: 'danger' });
  return signs;
}

export function hasUrgentSign(signs: readonly DangerSign[]): boolean {
  return signs.some((s) => s.severity === 'urgent');
}
