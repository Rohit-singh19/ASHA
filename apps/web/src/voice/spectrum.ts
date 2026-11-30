/**
 * Real audio frequencies from the microphone, for the quiet bars shown while she talks.
 *
 * An `AnalyserNode` listens to the same microphone stream the speech detector uses (it only
 * reads; it is not connected to the speakers, so there is no echo). Its FFT bins are grouped
 * into a few log-spaced bands across the range of the human voice, then gated and tilted so
 * ordinary room noise stays still and speech moves the bars. The maths is pure and tested;
 * only `SpectrumTap` touches the browser.
 */
export const BAND_COUNT = 24;
/** The range that carries speech. Below it is rumble, above it is mostly hiss. */
const LOW_HZ = 100;
const HIGH_HZ = 4500;

/**
 * FFT-bin edges for `count` log-spaced bands between `lo` and `hi` Hz. Returns `count + 1`
 * strictly increasing bin indices, so every band owns at least one bin even where the low
 * bands would be narrower than a bin.
 */
export function bandEdges(
  sampleRate: number,
  fftSize: number,
  count = BAND_COUNT,
  lo = LOW_HZ,
  hi = HIGH_HZ,
): number[] {
  const binHz = sampleRate / fftSize;
  const maxBin = fftSize / 2;
  const edges: number[] = [];
  for (let i = 0; i <= count; i++) {
    const hz = lo * (hi / lo) ** (i / count);
    let bin = Math.max(1, Math.round(hz / binHz));
    const prev = edges[i - 1];
    if (prev !== undefined && bin <= prev) bin = prev + 1;
    edges.push(Math.min(bin, maxBin - (count - i)));
  }
  // The clamp above can only push edges down at the very top; keep them increasing.
  for (let i = edges.length - 2; i >= 0; i--) {
    const next = edges[i + 1] as number;
    if ((edges[i] as number) >= next) edges[i] = next - 1;
  }
  return edges;
}

/** Mean level (0..1) of each band from the analyser's byte spectrum (0..255 per bin). */
export function bandLevels(data: ArrayLike<number>, edges: number[]): number[] {
  const out: number[] = [];
  for (let b = 0; b < edges.length - 1; b++) {
    const from = edges[b] as number;
    const to = Math.max(from + 1, edges[b + 1] as number);
    let sum = 0;
    for (let i = from; i < to; i++) sum += data[i] ?? 0;
    out.push(sum / (to - from) / 255);
  }
  return out;
}

/** Below this raw level a band counts as room noise and stays at rest. */
const NOISE_FLOOR = 0.2;

/**
 * Make raw band levels look right: a noise gate so a quiet room does not shimmer, and a gentle
 * tilt because speech has far more energy in the low bands than the high ones.
 */
export function shapeBands(raw: number[]): number[] {
  const last = Math.max(1, raw.length - 1);
  return raw.map((v, i) => {
    const gated = Math.max(0, (v - NOISE_FLOOR) / (1 - NOISE_FLOOR));
    const tilt = 0.85 + (0.7 * i) / last;
    return Math.min(1, gated * tilt * 1.15);
  });
}

/**
 * One animation step towards the target: bars rise quickly (so a word is seen at once) and fall
 * slowly (so they do not flicker). `dt` is seconds since the last step.
 */
export function stepBars(prev: number[], target: number[], dt: number): number[] {
  return target.map((t, i) => {
    const p = prev[i] ?? 0;
    const rate = t > p ? 24 : 7;
    return p + (t - p) * Math.min(1, dt * rate);
  });
}

type AudioContextCtor = new () => AudioContext;

/** Reads the live spectrum of a microphone stream. Safe to attach, replace and tear down. */
export class SpectrumTap {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private data = new Uint8Array(0);
  private edges: number[] = [];

  attach(stream: MediaStream): void {
    try {
      const w = window as unknown as {
        AudioContext?: AudioContextCtor;
        webkitAudioContext?: AudioContextCtor;
      };
      const Ctor = w.AudioContext ?? w.webkitAudioContext;
      if (!Ctor) return;
      this.ctx ??= new Ctor();
      void this.ctx.resume();
      this.source?.disconnect();
      const analyser = this.ctx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.55;
      analyser.minDecibels = -85;
      analyser.maxDecibels = -20;
      const source = this.ctx.createMediaStreamSource(stream);
      source.connect(analyser); // not to the destination: we only read, never play back
      this.analyser = analyser;
      this.source = source;
      this.data = new Uint8Array(analyser.frequencyBinCount);
      this.edges = bandEdges(this.ctx.sampleRate, analyser.fftSize);
    } catch {
      // No analyser is not an error: the bars simply rest. Listening itself is unaffected.
      this.analyser = null;
    }
  }

  /** Current band levels (0..1), or null when there is nothing to read. */
  bands(): number[] | null {
    if (!this.analyser) return null;
    this.analyser.getByteFrequencyData(this.data);
    return shapeBands(bandLevels(this.data, this.edges));
  }

  detach(): void {
    this.source?.disconnect();
    this.source = null;
    this.analyser = null;
  }

  async destroy(): Promise<void> {
    this.detach();
    const ctx = this.ctx;
    this.ctx = null;
    try {
      await ctx?.close();
    } catch {
      /* already closed */
    }
  }
}
