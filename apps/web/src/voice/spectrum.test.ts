import { describe, expect, it } from 'vitest';
import { BAND_COUNT, bandEdges, bandLevels, shapeBands, stepBars } from './spectrum';

describe('band edges', () => {
  it.each([
    [48_000, 1024],
    [44_100, 1024],
    [16_000, 1024],
    [48_000, 256],
  ])('gives %i Hz / fft %i strictly increasing, inside the spectrum', (rate, fft) => {
    const e = bandEdges(rate, fft);
    expect(e).toHaveLength(BAND_COUNT + 1);
    for (let i = 1; i < e.length; i++) expect(e[i]).toBeGreaterThan(e[i - 1] as number);
    expect(e[0]).toBeGreaterThanOrEqual(1);
    expect(e[e.length - 1]).toBeLessThanOrEqual(fft / 2);
  });

  it('puts the voice range across the bands: low bands are narrow, high bands are wide', () => {
    const e = bandEdges(48_000, 1024);
    const widths = e.slice(1).map((x, i) => x - (e[i] as number));
    expect(widths[0]).toBeLessThanOrEqual(widths[widths.length - 1] as number);
    // 4.5 kHz is bin ~96 at 48 kHz / 1024: the top band ends near it, not at the Nyquist limit.
    expect(e[e.length - 1]).toBeLessThan(140);
  });
});

describe('band levels', () => {
  it('averages the bins of each band on a 0..1 scale', () => {
    const data = new Uint8Array(16);
    data.fill(255, 4, 8);
    expect(bandLevels(data, [0, 4, 8, 12])).toEqual([0, 1, 0]);
    data.fill(51, 8, 12);
    expect(bandLevels(data, [0, 4, 8, 12])[2]).toBeCloseTo(0.2);
  });

  it('never divides by zero for a band narrower than a bin', () => {
    // Both zero-width bands read the one bin they sit on, rather than dividing by zero.
    expect(bandLevels(new Uint8Array([0, 255]), [1, 1, 2])).toEqual([1, 1]);
  });
});

describe('shaping', () => {
  it('keeps a quiet room completely still', () => {
    expect(shapeBands(new Array(BAND_COUNT).fill(0.15)).every((v) => v === 0)).toBe(true);
  });

  it('lets speech through, boosts the high bands a little, and stays within 0..1', () => {
    const loud = shapeBands(new Array(BAND_COUNT).fill(0.6));
    expect(loud[0]).toBeGreaterThan(0);
    expect(loud[BAND_COUNT - 1]).toBeGreaterThan(loud[0] as number);
    expect(Math.max(...shapeBands(new Array(BAND_COUNT).fill(1)))).toBeLessThanOrEqual(1);
    expect(Math.min(...loud)).toBeGreaterThanOrEqual(0);
  });
});

describe('bar animation', () => {
  it('rises faster than it falls, so a word is seen at once but does not flicker', () => {
    const up = stepBars([0], [1], 0.05)[0] as number;
    const down = 1 - (stepBars([1], [0], 0.05)[0] as number);
    expect(up).toBeGreaterThan(down);
  });

  it('settles on the target and never overshoots it', () => {
    let v = [0, 0.5];
    for (let i = 0; i < 200; i++) v = stepBars(v, [0.8, 0.2], 0.05);
    expect(v[0]).toBeCloseTo(0.8, 2);
    expect(v[1]).toBeCloseTo(0.2, 2);
    expect(stepBars([0], [1], 10)[0]).toBe(1);
  });
});
