import { describe, expect, it } from 'vitest';
import { linear, niceTicks, paddedDomain } from './scale';

describe('chart scales', () => {
  it('maps a domain to a range, including an inverted y range', () => {
    expect(linear(0, 10, 0, 100)(5)).toBe(50);
    expect(linear(0, 10, 100, 0)(10)).toBe(0);
  });
  it('does not divide by zero on a flat domain', () => {
    expect(Number.isFinite(linear(5, 5, 0, 100)(5))).toBe(true);
  });
  it('pads the domain and keeps thresholds visible', () => {
    const [lo, hi] = paddedDomain([100, 120], [140]);
    expect(lo).toBeLessThan(100);
    expect(hi).toBeGreaterThanOrEqual(140);
  });
  it('gives round tick values inside the domain', () => {
    const t = niceTicks(0, 97, 4);
    expect(t.length).toBeGreaterThan(1);
    expect(t.every((v) => v >= 0 && v <= 97)).toBe(true);
  });
});
