import { useId, useMemo, useState } from 'react';
import { formatDay, linear, niceTicks, paddedDomain } from './scale';

export interface Point {
  /** Milliseconds since the epoch. */
  x: number;
  y: number;
}
export interface Series {
  id: string;
  label: string;
  /** A mark colour from the validated categorical palette (never used for text). */
  color: string;
  points: Point[];
}
export interface Threshold {
  y: number;
  label: string;
}

const W = 560;
const M = { l: 40, r: 64, t: 12, b: 28 };

/**
 * A line chart for a few readings over time (a woman's BP across visits). Follows the
 * data-viz rules: 2 px lines, round dots with a surface ring, recessive hairline grid, the
 * last value labelled at the line's end (text in ink, never in the series colour), a legend
 * when there are two series, a hover crosshair with a tooltip, and a table view for anyone
 * who cannot rely on colour or on hover.
 */
export function LineChart({
  series,
  thresholds = [],
  height = 200,
  ariaLabel,
  lang = 'en',
  tableLabel = 'Table',
  chartLabel = 'Chart',
}: {
  series: Series[];
  thresholds?: Threshold[];
  height?: number;
  ariaLabel: string;
  lang?: string;
  tableLabel?: string;
  chartLabel?: string;
}) {
  const id = useId();
  const [hover, setHover] = useState<number | null>(null);
  const [asTable, setAsTable] = useState(false);

  const geo = useMemo(() => {
    const xs = [...new Set(series.flatMap((s) => s.points.map((p) => p.x)))].sort((a, b) => a - b);
    const ys = series.flatMap((s) => s.points.map((p) => p.y));
    const [y0, y1] = paddedDomain(
      ys,
      thresholds.map((t) => t.y),
    );
    const x = linear(xs[0] ?? 0, xs[xs.length - 1] ?? 1, M.l, W - M.r);
    const y = linear(y0, y1, height - M.b, M.t);
    return { xs, x, y, ticks: niceTicks(y0, y1, 4), y0, y1 };
  }, [series, thresholds, height]);

  if (series.every((s) => s.points.length === 0)) return null;
  const hoverX = hover === null ? null : geo.xs[hover];

  return (
    <div>
      {series.length > 1 && (
        <div className="legend-inline">
          {series.map((s) => (
            <span key={s.id}>
              <i style={{ background: s.color }} />
              {s.label}
            </span>
          ))}
        </div>
      )}
      <div className="row-flex" style={{ justifyContent: 'flex-end', marginBottom: 4 }}>
        <button
          type="button"
          className="btn small"
          aria-pressed={asTable}
          onClick={() => setAsTable((v) => !v)}
        >
          {asTable ? chartLabel : tableLabel}
        </button>
      </div>

      {asTable ? (
        <div className="scroll-x">
          <table className="tbl">
            <thead>
              <tr>
                <th>{lang === 'hi' ? 'तारीख' : 'Date'}</th>
                {series.map((s) => (
                  <th key={s.id} className="num">
                    {s.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {geo.xs.map((x) => (
                <tr key={x}>
                  <td>{formatDay(x, lang)}</td>
                  {series.map((s) => (
                    <td key={s.id} className="num">
                      {s.points.find((p) => p.x === x)?.y ?? '—'}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="chart-box">
          <svg
            className="chart"
            viewBox={`0 0 ${W} ${height}`}
            role="img"
            aria-label={ariaLabel}
            aria-describedby={`${id}-d`}
          >
            <desc id={`${id}-d`}>
              {series.map((s) => `${s.label}: ${s.points.map((p) => p.y).join(', ')}`).join('. ')}
            </desc>
            {geo.ticks.map((t) => (
              <g key={t}>
                <line className="grid" x1={M.l} x2={W - M.r} y1={geo.y(t)} y2={geo.y(t)} />
                <text className="tick-label" x={M.l - 8} y={geo.y(t) + 4} textAnchor="end">
                  {t}
                </text>
              </g>
            ))}
            <line className="axis" x1={M.l} x2={W - M.r} y1={height - M.b} y2={height - M.b} />
            {geo.xs.map((x, i) => (
              <text
                key={x}
                className="tick-label"
                x={geo.x(x)}
                y={height - 8}
                textAnchor={i === 0 ? 'start' : i === geo.xs.length - 1 ? 'end' : 'middle'}
              >
                {formatDay(x, lang)}
              </text>
            ))}
            {thresholds.map((t) => (
              <g key={t.label}>
                <line className="threshold" x1={M.l} x2={W - M.r} y1={geo.y(t.y)} y2={geo.y(t.y)} />
                <text className="threshold-label" x={W - M.r + 6} y={geo.y(t.y) + 4}>
                  {t.label}
                </text>
              </g>
            ))}
            {hoverX !== undefined && hoverX !== null && (
              <line
                className="axis"
                x1={geo.x(hoverX)}
                x2={geo.x(hoverX)}
                y1={M.t}
                y2={height - M.b}
              />
            )}
            {series.map((s) => {
              const pts = [...s.points].sort((a, b) => a.x - b.x);
              const d = pts
                .map(
                  (p, i) =>
                    `${i === 0 ? 'M' : 'L'}${geo.x(p.x).toFixed(1)} ${geo.y(p.y).toFixed(1)}`,
                )
                .join(' ');
              const last = pts[pts.length - 1];
              return (
                <g key={s.id}>
                  {pts.length > 1 && <path className="line" d={d} stroke={s.color} />}
                  {pts.map((p) => (
                    <circle
                      key={p.x}
                      className="dot"
                      cx={geo.x(p.x)}
                      cy={geo.y(p.y)}
                      r={hoverX === p.x ? 6 : 4.5}
                      fill={s.color}
                    />
                  ))}
                  {last && (
                    <text className="end-label" x={geo.x(last.x) + 10} y={geo.y(last.y) + 4}>
                      {last.y}
                    </text>
                  )}
                </g>
              );
            })}
            {/* Wide invisible bands: the hover target is much bigger than the 9px dot. */}
            {geo.xs.map((x, i) => {
              const left = i === 0 ? M.l : (geo.x(geo.xs[i - 1] as number) + geo.x(x)) / 2;
              const right =
                i === geo.xs.length - 1 ? W - M.r : (geo.x(x) + geo.x(geo.xs[i + 1] as number)) / 2;
              return (
                <rect
                  key={x}
                  x={left}
                  y={M.t}
                  width={Math.max(8, right - left)}
                  height={height - M.t - M.b}
                  fill="transparent"
                  tabIndex={0}
                  aria-label={`${formatDay(x, lang)}: ${series.map((s) => `${s.label} ${s.points.find((p) => p.x === x)?.y ?? '—'}`).join(', ')}`}
                  onMouseEnter={() => setHover(i)}
                  onMouseLeave={() => setHover(null)}
                  onFocus={() => setHover(i)}
                  onBlur={() => setHover(null)}
                />
              );
            })}
          </svg>
          {hoverX !== undefined && hoverX !== null && (
            <div
              className="chart-tip"
              style={{
                left: `min(calc(${(geo.x(hoverX) / W) * 100}% + 12px), calc(100% - 150px))`,
                top: 8,
              }}
            >
              <strong>{formatDay(hoverX, lang)}</strong>
              {series.map((s) => (
                <div key={s.id}>
                  {s.label}: <b>{s.points.find((p) => p.x === hoverX)?.y ?? '—'}</b>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
