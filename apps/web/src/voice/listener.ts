import { DEFAULT_VAD_CONFIG } from '@asha/voice-core';
import type { VadConfig } from '@asha/voice-core';
import { SpectrumTap } from './spectrum';

/**
 * Ends the turn when she stops talking, using Silero VAD running in the browser
 * (docs/adr/0003). The package, the model and ONNX Runtime's WebAssembly are loaded only
 * on first use and served from our own origin (/vad), so they work offline once cached.
 *
 * Microphone capture asks the browser for echo cancellation, noise suppression and auto
 * gain (free, hardware-assisted cleanup that matters in noisy homes); the VAD's audio
 * worklet resamples to the 16 kHz mono the speech engines expect.
 */

export interface ListenResult {
  /** 16 kHz mono samples in -1..1, trimmed to the speech (plus a little lead-in). */
  audio: Float32Array;
}

export interface VadListener {
  /** Resolves with the speech, or null if she said nothing before `noSpeechMs`. */
  listen(opts?: { noSpeechMs?: number }): Promise<ListenResult | null>;
  /** Stop listening now (tap on stop, or leaving the screen). */
  cancel(): void;
  /** Live 0..1 sound level (speech probability). */
  onLevel(cb: (level: number) => void): () => void;
  /** Live frequency bands (0..1 each) of the microphone, for the quiet bars; null if unavailable. */
  bands(): number[] | null;
  destroy(): Promise<void>;
}

export const MIC_CONSTRAINTS: MediaStreamConstraints = {
  audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
};

/** How VAD settings map onto the Silero library's options (kept pure so it can be tested). */
export function vadOptions(cfg: VadConfig) {
  return {
    positiveSpeechThreshold: cfg.speechThreshold,
    // Silero's authors keep the "not speech" threshold about 0.15 below the "speech" one.
    negativeSpeechThreshold: Math.max(0.05, cfg.speechThreshold - 0.15),
    redemptionMs: cfg.endSilenceMs,
    preSpeechPadMs: cfg.preSpeechPadMs,
    minSpeechMs: cfg.minSpeechMs,
    // If the hard maximum turn length stops the VAD mid-sentence, still deliver what was said.
    submitUserSpeechOnPause: true,
  };
}

export async function createVadListener(
  cfg: VadConfig = DEFAULT_VAD_CONFIG,
  assetBase = '/vad/',
): Promise<VadListener> {
  // Lazy: keeps ONNX Runtime and the VAD out of the first download.
  const { MicVAD } = await import('@ricky0123/vad-web');

  let resolveTurn: ((r: ListenResult | null) => void) | null = null;
  let spoke = false;
  const levelListeners = new Set<(l: number) => void>();
  const tap = new SpectrumTap();

  const finish = (r: ListenResult | null): void => {
    const done = resolveTurn;
    resolveTurn = null;
    void vad.pause();
    done?.(r);
  };

  const vad = await MicVAD.new({
    model: 'v5',
    baseAssetPath: assetBase,
    onnxWASMBasePath: assetBase,
    startOnLoad: false,
    getStream: async () => {
      const stream = await navigator.mediaDevices.getUserMedia(MIC_CONSTRAINTS);
      // The analyser only reads this same stream; it does not open the microphone a second time.
      tap.attach(stream);
      return stream;
    },
    ...vadOptions(cfg),
    onSpeechStart: () => {
      spoke = true;
    },
    onSpeechEnd: (audio) => finish({ audio }),
    onVADMisfire: () => {
      spoke = false;
    },
    onFrameProcessed: (p) => {
      for (const cb of levelListeners) cb(p.isSpeech);
    },
  });

  return {
    async listen(opts = {}) {
      resolveTurn?.(null);
      spoke = false;
      const turn = new Promise<ListenResult | null>((resolve) => {
        resolveTurn = resolve;
      });
      await vad.start();
      // Silence for a while means she did not want to say anything: stop quietly.
      const quiet = setTimeout(() => {
        if (!spoke) finish(null);
      }, opts.noSpeechMs ?? 8000);
      // A runaway recording (the TV is on) is cut at the maximum turn length.
      const max = setTimeout(() => void vad.pause(), cfg.maxTurnMs);
      try {
        return await turn;
      } finally {
        clearTimeout(quiet);
        clearTimeout(max);
      }
    },
    cancel() {
      if (resolveTurn) finish(null);
    },
    onLevel(cb) {
      levelListeners.add(cb);
      return () => levelListeners.delete(cb);
    },
    bands: () => tap.bands(),
    async destroy() {
      // The library throws if it is destroyed before it ever started; that is not an error for us.
      try {
        await vad.destroy();
      } catch {
        /* nothing to tear down */
      }
      await tap.destroy();
    },
  };
}
