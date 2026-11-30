import { describe, expect, it } from 'vitest';
import { colours, contrastRatio, iconNames, touch, typography } from './index';

describe('design tokens', () => {
  it.each(Object.entries(colours))('%s pair reaches WCAG AA (4.5:1)', (_name, pair) => {
    expect(contrastRatio(pair.bg, pair.fg)).toBeGreaterThanOrEqual(4.5);
  });

  it('computes known contrast values', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 0);
    expect(contrastRatio('#FFFFFF', '#FFFFFF')).toBeCloseTo(1, 5);
  });

  it('enforces large touch targets and readable text', () => {
    expect(touch.minTargetPx).toBeGreaterThanOrEqual(64);
    expect(typography.bodyPx).toBeGreaterThanOrEqual(18);
  });

  it('has the required pictograms', () => {
    for (const n of [
      'pregnant-woman',
      'baby',
      'syringe',
      'rupee-coin',
      'red-cross',
      'question-mark',
    ])
      expect(iconNames).toContain(n);
  });
});
