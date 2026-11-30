import type { SttResult, StreamingSttEngine, TtsEngine } from '../interfaces';

/**
 * Client-side adapters written against small interfaces for the browser objects they
 * use (SpeechRecognition, speechSynthesis, audio playback). The web app passes the real
 * objects; tests pass fakes. This keeps the package free of DOM typings and lets React
 * Native supply its own implementations later.
 */

/** Chrome's BCP-47 tags. Support varies by Android version and device: verify at runtime. */
const WEB_SPEECH_LANG: Record<string, string> = {
  hi: 'hi-IN',
  en: 'en-IN',
  mr: 'mr-IN',
  bn: 'bn-IN',
  ta: 'ta-IN',
  te: 'te-IN',
  gu: 'gu-IN',
  kn: 'kn-IN',
  ml: 'ml-IN',
  pa: 'pa-guru-IN',
  or: 'or-IN',
  as: 'as-IN',
};
export const bcp47 = (lang: string): string => WEB_SPEECH_LANG[lang] ?? lang;

export interface RecognitionResultLike {
  readonly 0: { transcript: string; confidence: number };
  readonly isFinal: boolean;
}
export interface RecognitionEventLike {
  results: ArrayLike<RecognitionResultLike>;
}
export interface RecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: RecognitionEventLike) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

export class SpeechUnavailableError extends Error {
  constructor(
    readonly reason: 'not-supported' | 'not-allowed' | 'network' | 'other',
    message: string,
  ) {
    super(message);
  }
}

/**
 * Browser speech recognition (`stt-browser-webspeech`). It listens to the microphone
 * itself, so it implements the streaming interface. Chrome sends the audio to the browser
 * vendor's servers, which is why the registry flags it as data leaving our infrastructure.
 */
export class BrowserWebSpeechStt implements StreamingSttEngine {
  readonly id = 'stt-browser-webspeech';
  private current: RecognitionLike | null = null;

  /** `create` returns null when the browser has no SpeechRecognition. */
  constructor(private create: () => RecognitionLike | null) {}

  isSupported(): boolean {
    return this.create() !== null;
  }

  listen(opts: { language: string }): Promise<SttResult> {
    const rec = this.create();
    if (!rec) {
      return Promise.reject(
        new SpeechUnavailableError(
          'not-supported',
          'Speech recognition is not available on this phone.',
        ),
      );
    }
    this.current = rec;
    rec.lang = bcp47(opts.language);
    rec.continuous = false;
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    return new Promise<SttResult>((resolve, reject) => {
      let result: SttResult | null = null;
      let failed = false;
      rec.onresult = (e) => {
        const last = e.results[e.results.length - 1];
        const alt = last?.[0];
        if (alt)
          result = {
            text: alt.transcript.trim(),
            confidence: alt.confidence,
            language: opts.language,
          };
      };
      rec.onerror = (e) => {
        // "no-speech" and "aborted" mean she said nothing or tapped stop: not an error.
        if (e.error === 'no-speech' || e.error === 'aborted') return;
        failed = true;
        const reason =
          e.error === 'not-allowed' || e.error === 'service-not-allowed'
            ? 'not-allowed'
            : e.error === 'network'
              ? 'network'
              : 'other';
        reject(new SpeechUnavailableError(reason, `Speech recognition failed: ${e.error}`));
      };
      rec.onend = () => {
        this.current = null;
        if (!failed) resolve(result ?? { text: '', language: opts.language });
      };
      rec.start();
    });
  }

  stop(): void {
    this.current?.stop();
  }
}

// ---- Text to speech -------------------------------------------------------------------

export interface UtteranceLike {
  lang: string;
  rate: number;
  text: string;
  voice: unknown;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
}
export interface VoiceLike {
  lang: string;
  localService?: boolean;
}
export interface SynthesisLike {
  getVoices(): VoiceLike[];
  speak(u: UtteranceLike): void;
  cancel(): void;
}

export class NoVoiceError extends Error {}

/**
 * Browser speech synthesis (`tts-browser`): for names, numbers and anything without a
 * recorded prompt. If the phone has no voice for the language `canSpeak` is false and the
 * UI shows large text instead.
 */
export class BrowserTts implements TtsEngine {
  readonly id = 'tts-browser';
  constructor(
    private synth: SynthesisLike,
    private makeUtterance: (text: string) => UtteranceLike,
  ) {}

  private voiceFor(language: string): VoiceLike | undefined {
    const tag = bcp47(language).toLowerCase();
    const base = language.toLowerCase();
    const voices = this.synth.getVoices();
    return (
      voices.find((v) => v.lang.toLowerCase() === tag) ??
      voices.find(
        (v) => v.lang.toLowerCase().startsWith(`${base}-`) || v.lang.toLowerCase() === base,
      )
    );
  }

  canSpeak(language: string): boolean {
    return this.voiceFor(language) !== undefined;
  }

  speak(text: string, opts: { language: string; rate: number }): Promise<void> {
    const voice = this.voiceFor(opts.language);
    if (!voice) return Promise.reject(new NoVoiceError(`No voice for ${opts.language}`));
    return new Promise<void>((resolve, reject) => {
      const u = this.makeUtterance(text);
      u.voice = voice;
      u.lang = voice.lang;
      u.rate = opts.rate;
      u.onend = () => resolve();
      u.onerror = (e) => {
        // Cancelling (barge-in) is reported as an error by some browsers: that is success for us.
        if (e.error === 'canceled' || e.error === 'interrupted') resolve();
        else reject(new Error(`Speech failed: ${e.error}`));
      };
      this.synth.speak(u);
    });
  }

  stop(): void {
    this.synth.cancel();
  }
}

/** Pre-recorded, reviewed prompt audio keyed by prompt id and language (docs/adr/0008). */
export interface AudioPackStore {
  /** Returns a playable source (URL or blob URL), or null if this prompt has no recording. */
  get(promptId: string, language: string): Promise<string | null>;
}
export interface AudioPlayerLike {
  /** Resolves when playback ends or is stopped. */
  play(source: string, rate: number): Promise<void>;
  stop(): void;
}

export class NoRecordingError extends Error {}

/**
 * Audio pack first (`tts-audio-pack`): a warm human voice, zero latency, works offline.
 * Throws `NoRecordingError` when there is no recording, so the caller moves on to
 * `BrowserTts` for that prompt.
 */
export class AudioPackTts implements TtsEngine {
  readonly id = 'tts-audio-pack';
  constructor(
    private store: AudioPackStore,
    private player: AudioPlayerLike,
  ) {}

  /** Only prompts with ids can be recorded; whether one exists is known only on lookup. */
  canSpeak(): boolean {
    return true;
  }

  async speak(
    _text: string,
    opts: { language: string; rate: number; promptId?: string },
  ): Promise<void> {
    if (!opts.promptId) throw new NoRecordingError('Only fixed prompts have recordings.');
    const source = await this.store.get(opts.promptId, opts.language);
    if (!source)
      throw new NoRecordingError(`No recording for ${opts.promptId} in ${opts.language}`);
    await this.player.play(source, opts.rate);
  }

  stop(): void {
    this.player.stop();
  }
}

/**
 * Try each engine in routing order and stop at the first that speaks. Returns the id of
 * the engine used, or null if none could (the UI then shows large text and an icon).
 */
export async function speakWithChain(
  engines: readonly TtsEngine[],
  text: string,
  opts: { language: string; rate: number; promptId?: string },
): Promise<string | null> {
  for (const engine of engines) {
    try {
      await engine.speak(text, opts);
      return engine.id;
    } catch {
      /* try the next engine */
    }
  }
  return null;
}
