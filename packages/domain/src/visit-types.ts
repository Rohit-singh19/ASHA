import { z } from 'zod';

export const BENEFICIARY_CATEGORIES = ['pregnant', 'newborn', 'child'] as const;
export const BeneficiaryCategory = z.enum(BENEFICIARY_CATEGORIES);
export type BeneficiaryCategory = z.infer<typeof BeneficiaryCategory>;

export const VISIT_TYPE_IDS = ['pregnancy', 'newborn', 'child'] as const;
export const VisitTypeId = z.enum(VISIT_TYPE_IDS);
export type VisitTypeId = z.infer<typeof VisitTypeId>;

export const visitTypeForCategory: Record<BeneficiaryCategory, VisitTypeId> = {
  pregnant: 'pregnancy',
  newborn: 'newborn',
  child: 'child',
};

export const FIELD_KEYS = [
  'pregnancyMonths',
  'bpSystolic',
  'bpDiastolic',
  'weightKg',
  'swelling',
  'bleeding',
  'fits',
  'fever',
  'highFever',
  'ageDays',
  'ageMonths',
  'feedingWell',
  'vaccineGiven',
] as const;
export type FieldKey = (typeof FIELD_KEYS)[number];

/** Values a visit can hold. Numbers and booleans only: no free text in clinical fields. */
export type VisitFields = Partial<Record<FieldKey, number | boolean>>;

export interface FieldDef {
  key: FieldKey;
  kind: 'number' | 'boolean';
  required: boolean;
  min?: number;
  max?: number;
  /**
   * What the dialog asks. Systolic and diastolic share the `bp` question because
   * ASHAs say them together ("130 by 90").
   */
  askKey: string;
}

export interface VisitTypeDef {
  id: VisitTypeId;
  fields: readonly FieldDef[];
}

const optionalFlags: FieldDef[] = [
  { key: 'highFever', kind: 'boolean', required: false, askKey: 'highFever' },
  { key: 'fever', kind: 'boolean', required: false, askKey: 'fever' },
];

/** Ranges are plausibility checks to catch mis-heard numbers, not clinical limits. */
export const visitTypes: Record<VisitTypeId, VisitTypeDef> = {
  pregnancy: {
    id: 'pregnancy',
    fields: [
      {
        key: 'pregnancyMonths',
        kind: 'number',
        required: true,
        min: 1,
        max: 10,
        askKey: 'pregnancyMonths',
      },
      { key: 'bpSystolic', kind: 'number', required: true, min: 60, max: 260, askKey: 'bp' },
      { key: 'bpDiastolic', kind: 'number', required: true, min: 30, max: 160, askKey: 'bp' },
      { key: 'weightKg', kind: 'number', required: true, min: 25, max: 150, askKey: 'weightKg' },
      { key: 'swelling', kind: 'boolean', required: false, askKey: 'swelling' },
      { key: 'bleeding', kind: 'boolean', required: false, askKey: 'bleeding' },
      { key: 'fits', kind: 'boolean', required: false, askKey: 'fits' },
      ...optionalFlags,
    ],
  },
  newborn: {
    id: 'newborn',
    fields: [
      { key: 'ageDays', kind: 'number', required: true, min: 0, max: 365, askKey: 'ageDays' },
      { key: 'weightKg', kind: 'number', required: true, min: 0.5, max: 15, askKey: 'weightKg' },
      { key: 'feedingWell', kind: 'boolean', required: true, askKey: 'feedingWell' },
      { key: 'fits', kind: 'boolean', required: false, askKey: 'fits' },
      ...optionalFlags,
    ],
  },
  child: {
    id: 'child',
    fields: [
      { key: 'ageMonths', kind: 'number', required: true, min: 0, max: 120, askKey: 'ageMonths' },
      { key: 'weightKg', kind: 'number', required: true, min: 2, max: 35, askKey: 'weightKg' },
      { key: 'vaccineGiven', kind: 'boolean', required: false, askKey: 'vaccineGiven' },
      { key: 'fits', kind: 'boolean', required: false, askKey: 'fits' },
      ...optionalFlags,
    ],
  },
};

export function fieldDef(type: VisitTypeId, key: FieldKey): FieldDef | undefined {
  return visitTypes[type].fields.find((f) => f.key === key);
}

/** True if `value` is the right kind and inside the plausibility range for this field. */
export function isValidFieldValue(type: VisitTypeId, key: FieldKey, value: unknown): boolean {
  const def = fieldDef(type, key);
  if (!def) return false;
  if (def.kind === 'boolean') return typeof value === 'boolean';
  if (typeof value !== 'number' || !Number.isFinite(value)) return false;
  return (def.min === undefined || value >= def.min) && (def.max === undefined || value <= def.max);
}

/** Ask-keys still needed, in the order the dialog should ask them (deduplicated). */
export function missingAskKeys(type: VisitTypeId, fields: VisitFields): string[] {
  const out: string[] = [];
  for (const def of visitTypes[type].fields) {
    if (def.required && fields[def.key] === undefined && !out.includes(def.askKey)) {
      out.push(def.askKey);
    }
  }
  return out;
}
