/** Small, pure chart helpers (tested): scales, "nice" ticks and dates. */

export type Scale = (v: number) => number;

export function linear(d0: number, d1: number, r0: number, r1: number): Scale {
  // A single value (or a flat range) is drawn in the middle instead of dividing by zero.
  if (d0 === d1) return () => (r0 + r1) / 2;
  return (v) => r0 + ((v - d0) / (d1 - d0)) * (r1 - r0);
}

/** Round tick values (1, 2, 5 x 10^n) covering [min, max], about `count` of them. */
export function niceTicks(min: number, max: number, count = 4): number[] {
  if (min === max) return [min];
  const span = max - min;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag;
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-9; v += step)
    out.push(+v.toFixed(10));
  return out;
}

/** "28 Nov" in the viewer's language, short enough to sit under a chart point. */
export function formatDay(ms: number, lang = 'en'): string {
  return new Date(ms).toLocaleDateString(lang === 'hi' ? 'hi-IN' : 'en-IN', {
    day: 'numeric',
    month: 'short',
  });
}

/** A padded domain so lines never touch the frame, and thresholds stay visible. */
export function paddedDomain(
  values: number[],
  include: number[] = [],
  pad = 0.08,
): [number, number] {
  const all = [...values, ...include];
  if (all.length === 0) return [0, 1];
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const p = (hi - lo || Math.abs(hi) || 1) * pad;
  return [lo - p, hi + p];
}
