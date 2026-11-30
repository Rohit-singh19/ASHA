import { useState } from 'react';

export interface BarItem {
  id: string;
  label: string;
  value: number;
  /** A second, quieter line: failures, latency, and so on. */
  sub?: string;
}

/**
 * Horizontal bars for one magnitude across a few named things (calls per model). One hue,
 * thin bars with a rounded data end anchored to the baseline, the value at the tip. Hover or
 * focus a row for its detail. Values are always printed, so the chart needs no table fallback.
 */
export function BarList({
  items,
  format = (n) => String(n),
  color = 'var(--bar, #257de0)',
  ariaLabel,
}: {
  items: BarItem[];
  format?: (n: number) => string;
  color?: string;
  ariaLabel: string;
}) {
  const [active, setActive] = useState<string | null>(null);
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <ul
      className="bars"
      aria-label={ariaLabel}
      style={{
        listStyle: 'none',
        margin: 0,
        padding: 0,
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
      }}
    >
      {items.map((i) => (
        <li
          key={i.id}
          tabIndex={0}
          onMouseEnter={() => setActive(i.id)}
          onMouseLeave={() => setActive(null)}
          onFocus={() => setActive(i.id)}
          onBlur={() => setActive(null)}
          style={{ opacity: active && active !== i.id ? 0.55 : 1, transition: 'opacity 120ms' }}
        >
          <div
            className="row-flex"
            style={{ justifyContent: 'space-between', fontSize: 14, fontWeight: 700 }}
          >
            <span>{i.label}</span>
            <span style={{ fontVariantNumeric: 'tabular-nums' }}>{format(i.value)}</span>
          </div>
          {/* 12px thick, 4px rounded data end, square at the baseline. */}
          <div style={{ height: 12, marginTop: 4 }}>
            <div
              style={{
                width: `${(i.value / max) * 100}%`,
                minWidth: i.value > 0 ? 4 : 0,
                height: '100%',
                background: color,
                borderRadius: '0 4px 4px 0',
                transition: 'width 400ms var(--ease)',
              }}
            />
          </div>
          {i.sub && (
            <div className="muted" style={{ fontSize: 13, marginTop: 2 }}>
              {i.sub}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
