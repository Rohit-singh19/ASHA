import { useCallback, useEffect, useRef, useState } from 'react';
import { DEMO_DURATION_MS } from './script';

/**
 * A playhead for the demo. `loop` restarts after a short rest (the landing page's phone keeps
 * telling the story by itself); without it the demo stops at the end so people can read it.
 * Honours a reduced-motion request by not starting on its own.
 */
export function useDemoClock({
  loop = false,
  autoplay = true,
}: { loop?: boolean; autoplay?: boolean } = {}) {
  const reduced =
    typeof window !== 'undefined' &&
    !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(autoplay && !reduced);
  const [speed, setSpeed] = useState(1);
  const last = useRef(0);

  useEffect(() => {
    if (!playing) return;
    last.current = performance.now();
    const h = window.setInterval(() => {
      const now = performance.now();
      const dt = now - last.current;
      last.current = now;
      setT((cur) => {
        const next = cur + dt * speed;
        if (next < DEMO_DURATION_MS + (loop ? 2_500 : 0)) return next;
        if (loop) return 0;
        setPlaying(false);
        return DEMO_DURATION_MS;
      });
    }, 50);
    return () => window.clearInterval(h);
  }, [playing, speed, loop]);

  const restart = useCallback(() => {
    setT(0);
    setPlaying(true);
  }, []);
  const seek = useCallback((ms: number) => setT(Math.max(0, Math.min(DEMO_DURATION_MS, ms))), []);
  return { t, playing, speed, setPlaying, setSpeed, restart, seek };
}
