import { useEffect, useRef } from 'react';
import { BAND_COUNT, stepBars } from '../../voice/spectrum';

const REST_PX = 4;
const MAX_PX = 36;

/** Active speech wave modulation: when waiting or receiving speech input, produces dynamic acoustic wave animation */
function listeningWave(t: number, count: number): number[] {
  return Array.from({ length: count }, (_, i) => {
    const center = (count - 1) / 2;
    const dist = Math.abs(i - center) / center;
    const envelope = Math.max(0.18, Math.cos(dist * (Math.PI / 2.2)));
    const wave1 = Math.sin(t * 3.8 + i * 0.45);
    const wave2 = Math.cos(t * 2.2 - i * 0.35);
    const wave3 = Math.sin(t * 5.5 + i * 0.7);
    const motion = 0.5 + 0.3 * wave1 + 0.15 * wave2 + 0.1 * wave3;
    return Math.max(0.1, Math.min(0.92, envelope * motion));
  });
}

/**
 * Responsive audio frequency visualizer: rises and dances dynamically with vocal frequencies
 * from the user's microphone, and animates fluidly while waiting for input.
 */
export function AudioBars({
  getBands,
  count = BAND_COUNT,
}: {
  getBands: () => number[] | null;
  count?: number;
}) {
  const bars = useRef<(HTMLElement | null)[]>([]);
  const source = useRef(getBands);
  source.current = getBands;

  useEffect(() => {
    const reduced = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let level: number[] = new Array(count).fill(0);
    let last = performance.now();
    let raf = 0;
    let timer = 0;
    const frame = (now: number): void => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const raw = source.current?.();
      const hasRealAudio = raw && raw.length > 0 && raw.some((v) => v > 0.04);
      const target = hasRealAudio
        ? Array.from({ length: count }, (_, i) => raw[Math.min(raw.length - 1, i)] ?? 0)
        : listeningWave(now / 1000, count);
      level = reduced ? target : stepBars(level, target, dt);
      level.forEach((v, i) => {
        const el = bars.current[i];
        if (!el) return;
        el.style.height = `${REST_PX + Math.min(1, v) * (MAX_PX - REST_PX)}px`;
        el.style.opacity = String(0.4 + Math.min(1, v) * 0.6);
      });
      if (reduced) timer = window.setTimeout(() => frame(performance.now()), 120);
      else raf = requestAnimationFrame(frame);
    };
    frame(performance.now());
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [count]);

  return (
    <div className="audiobars" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <i
          key={i}
          ref={(el) => {
            bars.current[i] = el;
          }}
        />
      ))}
    </div>
  );
}
