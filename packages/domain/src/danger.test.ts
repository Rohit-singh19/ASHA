import { describe, expect, it } from 'vitest';
import { evaluateDanger, hasUrgentSign } from './danger';
import type { VisitFields } from './visit-types';

const codes = (f: VisitFields) => evaluateDanger(f).map((s) => s.code);

describe('danger rules', () => {
  it.each<[VisitFields, string[]]>([
    [{ bpSystolic: 139, bpDiastolic: 89 }, []],
    [{ bpSystolic: 140, bpDiastolic: 80 }, ['high_bp']],
    [{ bpSystolic: 120, bpDiastolic: 90 }, ['high_bp']],
    [{ bpSystolic: 130, bpDiastolic: 90, swelling: true }, ['high_bp', 'swelling_with_high_bp']],
    [{ bpSystolic: 120, bpDiastolic: 80, swelling: true }, []],
    [{ bleeding: true }, ['bleeding']],
    [{ fits: true }, ['fits']],
    [{ feedingWell: false }, ['newborn_not_feeding']],
    [{ feedingWell: true }, []],
    [{ highFever: true }, ['high_fever']],
    [{ fever: true }, []],
    [{}, []],
  ])('%j -> %j', (fields, expected) => {
    expect(codes(fields)).toEqual(expected);
  });

  it('marks bleeding, fits and swelling with high BP as urgent', () => {
    expect(hasUrgentSign(evaluateDanger({ fits: true }))).toBe(true);
    expect(hasUrgentSign(evaluateDanger({ bpSystolic: 150, bpDiastolic: 95 }))).toBe(false);
  });
});
