import type { ApiClient } from '@asha/api-client';
import type { ModelRegistryEntry, NetworkQuality, RoutingIntent, RoutingRule } from '@asha/domain';
import { DEFAULT_SETTINGS } from '@asha/domain';
import {
  BrowserWebSpeechStt,
  SEED_REGISTRY,
  SEED_RULES,
  decideRoute,
  floatToWav,
} from '@asha/voice-core';
import type { RecognitionLike, RoutingState, VadConfig } from '@asha/voice-core';
import { createVadListener, MIC_CONSTRAINTS } from './listener';
import type { VadListener } from './listener';
import { SpectrumTap } from './spectrum';

/** The routing policy as the device sees it (fetched from /api/ai/policy, cached offline). */
export interface PolicySnapshot {
  registry: ModelRegistryEntry[];
  rules: RoutingRule[];
  preset: 'cost_saver' | 'best_accuracy' | 'privacy_first' | 'low_network';
  districtAllowsCloud: boolean;
  state?: RoutingState;
}

/** Before the first fetch (or with no network ever) the device uses the built-in keyless defaults. */
export const DEFAULT_POLICY: PolicySnapshot = {
  registry: SEED_REGISTRY,
  rules: SEED_RULES,
  preset: DEFAULT_SETTINGS.privacy.routingPreset,
  districtAllowsCloud: DEFAULT_SETTINGS.privacy.districtAllowsCloud,
};

export type SttPath =
  | { kind: 'webspeech'; reason: string }
  | { kind: 'server'; modelId: string; reason: string }
  | { kind: 'none'; reason: string };

export interface PathInput {
  policy: PolicySnapshot;
  language: string;
  network: NetworkQuality;
  intent: RoutingIntent;
  previousConfidence?: number;
  userId?: string;
  /** Does this phone have the browser's SpeechRecognition? */
  webSpeechSupported: boolean;
}

/**
 * Decide how to turn her voice into text, using the same routing function the server uses
 * (docs/adr/0007) against the cached policy. The device can only run what it has: the
 * browser's own recogniser, or a recording sent to a server model. Anything else in the
 * chain (an on-device model not built yet) is skipped. `none` means show tap/text input.
 */
export function chooseSttPath(i: PathInput): SttPath {
  const decision = decideRoute(
    {
      capability: 'stt',
      intent: i.intent,
      language: i.language,
      network: i.network,
      containsHealthData: true,
      districtAllowsCloud: i.policy.districtAllowsCloud,
      preset: i.policy.preset,
      ...(i.previousConfidence !== undefined ? { previousConfidence: i.previousConfidence } : {}),
      ...(i.userId ? { userId: i.userId } : {}),
    },
    i.policy.rules,
    i.policy.registry,
    i.policy.state ?? {},
  );
  const byId = new Map(i.policy.registry.map((m) => [m.id, m]));
  for (const id of [decision.primary, ...decision.fallbacks]) {
    const m = id ? byId.get(id) : undefined;
    if (!m) continue;
    if (m.adapter === 'browser-webspeech' && i.webSpeechSupported)
      return { kind: 'webspeech', reason: decision.reason };
    if (m.runsOn !== 'device' && i.network !== 'none')
      return { kind: 'server', modelId: m.id, reason: decision.reason };
  }
  return { kind: 'none', reason: decision.reason };
}

export function networkQuality(): NetworkQuality {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'none';
  const c = (
    navigator as unknown as { connection?: { effectiveType?: string; saveData?: boolean } }
  ).connection;
  if (c?.saveData || c?.effectiveType === 'slow-2g' || c?.effectiveType === '2g') return 'poor';
  return 'good';
}

export function webSpeechFactory(): () => RecognitionLike | null {
  const w = window as unknown as {
    SpeechRecognition?: new () => RecognitionLike;
    webkitSpeechRecognition?: new () => RecognitionLike;
  };
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return () => (Ctor ? new Ctor() : null);
}

export interface ListenOutcome {
  text: string | null;
  confidence?: number;
  path: SttPath['kind'];
  /** Why there is no text, if there is none (for a gentle message, never blame). */
  problem?: 'not-allowed' | 'not-supported' | 'network' | 'none';
}

/** One spoken turn: listen, then return text. Owns the engines so the UI stays simple. */
export class VoiceInput {
  private webSpeech = new BrowserWebSpeechStt(webSpeechFactory());
  private vad: VadListener | null = null;
  private levelCbs = new Set<(l: number) => void>();
  private tap = new SpectrumTap();
  private stream: MediaStream | null = null;
  private isListening = false;
  /** True while our own recorder is open: only then are there real frequencies to show. */
  private recording = false;

  constructor(
    private api: Pick<ApiClient, 'transcribe'>,
    private vadConfig: () => VadConfig,
  ) {}

  get webSpeechSupported(): boolean {
    return this.webSpeech.isSupported();
  }

  /**
   * Live frequency bands while recording or listening. Returns live microphone spectrum
   * when available, falling back gracefully so visualizer stays active.
   */
  bands(): number[] | null {
    if (!this.isListening) return null;
    return this.tap.bands() ?? (this.recording ? (this.vad?.bands() ?? null) : null);
  }

  onLevel(cb: (l: number) => void): () => void {
    this.levelCbs.add(cb);
    return () => this.levelCbs.delete(cb);
  }

  async listen(
    path: SttPath,
    language: string,
    hints: string[],
    intent: RoutingIntent,
  ): Promise<ListenOutcome> {
    if (path.kind === 'none') return { text: null, path: 'none', problem: 'none' };
    this.isListening = true;
    try {
      if (path.kind === 'webspeech') {
        if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
          try {
            this.stream = await navigator.mediaDevices.getUserMedia(MIC_CONSTRAINTS);
            this.tap.attach(this.stream);
          } catch {
            // Analyser tap unavailable; AudioBars dynamic listening wave will take over
          }
        }
        try {
          const r = await this.webSpeech.listen({ language });
          return {
            text: r.text === '' ? null : r.text,
            ...(r.confidence !== undefined ? { confidence: r.confidence } : {}),
            path: 'webspeech',
          };
        } finally {
          this.tap.detach();
          this.stream?.getTracks().forEach((t) => t.stop());
          this.stream = null;
        }
      }
      this.vad ??= await createVadListener(this.vadConfig());
      const off = this.vad.onLevel((l) => this.levelCbs.forEach((cb) => cb(l)));
      let heard;
      this.recording = true;
      try {
        heard = await this.vad.listen();
      } finally {
        this.recording = false;
        off();
      }
      if (!heard) return { text: null, path: 'server' };
      const wav = floatToWav(heard.audio);
      const audio = bytesToBase64(wav);
      const res = await this.api.transcribe({
        audio,
        language,
        hints,
        intent,
        network: networkQuality(),
      });
      return res.text
        ? {
            text: res.text,
            ...(res.confidence !== null ? { confidence: res.confidence } : {}),
            path: 'server',
          }
        : { text: null, path: 'server' };
    } catch (err) {
      const reason = (err as { reason?: string }).reason;
      if (reason === 'not-allowed') return { text: null, path: path.kind, problem: 'not-allowed' };
      if (reason === 'not-supported')
        return { text: null, path: path.kind, problem: 'not-supported' };
      return { text: null, path: path.kind, problem: 'network' };
    } finally {
      this.isListening = false;
    }
  }

  /** Stop listening now. */
  cancel(): void {
    this.webSpeech.stop();
    this.vad?.cancel();
    this.tap.detach();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.isListening = false;
  }

  async destroy(): Promise<void> {
    this.cancel();
    await this.tap.destroy();
    await this.vad?.destroy();
  }
}

/** btoa over a large array overflows the call stack, so go in chunks. */
export function bytesToBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
