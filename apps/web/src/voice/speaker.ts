import { AudioPackTts, BrowserTts, renderPrompt, speakWithChain } from '@asha/voice-core';
import type {
  AudioPackStore,
  AudioPlayerLike,
  SpeakItem,
  SynthesisLike,
  TtsEngine,
  UtteranceLike,
} from '@asha/voice-core';

export interface SpeakOptions {
  lang: string;
  rate: number;
  /** Use the short prompt text (experienced user). */
  short: boolean;
  /** Quiet mode: private details are shown, not spoken aloud (spec 4.7). */
  quiet: boolean;
}

export interface SpeakResult {
  /** What was said, as text, so it can be shown large on screen. Always filled. */
  captions: string[];
  /** True if at least one line went through a voice. */
  spoken: boolean;
  /** True when the phone has no voice for this language: show the text instead. */
  noVoice: boolean;
}

export interface Speaker {
  speak(items: SpeakItem[], o: SpeakOptions): Promise<SpeakResult>;
  /** Barge-in: stop at once (a tap on the mic while the app is talking). */
  stop(): void;
}

/**
 * Prompt recordings first (a warm human voice, instant, offline), then the browser's voice
 * for anything without a recording, such as names and numbers (docs/adr/0008).
 */
export class VoiceSpeaker implements Speaker {
  private generation = 0;
  private engines: TtsEngine[];

  constructor(
    store: AudioPackStore,
    player: AudioPlayerLike,
    private browser: BrowserTts,
  ) {
    this.engines = [new AudioPackTts(store, player), browser];
  }

  async speak(items: SpeakItem[], o: SpeakOptions): Promise<SpeakResult> {
    const mine = ++this.generation;
    const captions: string[] = [];
    let spoken = false;
    let noVoice = false;
    for (const item of items) {
      const text = renderPrompt(o.lang, item, o.short);
      if (!text) continue;
      captions.push(text);
      if (o.quiet && item.sensitive) continue;
      // A newer call (or stop()) supersedes this one: stop reading out the old lines.
      if (mine !== this.generation) break;
      // Only fixed prompts (no names or numbers filled in) can have a recording.
      const used = await speakWithChain(this.engines, text, {
        language: o.lang,
        rate: o.rate,
        ...(item.vars ? {} : { promptId: item.promptId }),
      });
      if (used) spoken = true;
      else noVoice = true;
    }
    return { captions, spoken, noVoice };
  }

  stop(): void {
    this.generation++;
    for (const e of this.engines) e.stop();
  }
}

/** Looks up recordings in /audio/manifest.json, so a missing pack costs no failed requests. */
export class ManifestAudioStore implements AudioPackStore {
  private manifest: Promise<Record<string, string[]>> | null = null;

  constructor(private fetchFn: typeof fetch = (...a) => fetch(...a)) {}

  private load(): Promise<Record<string, string[]>> {
    this.manifest ??= this.fetchFn('/audio/manifest.json')
      .then((r) =>
        r.ok ? (r.json() as Promise<{ packs?: Record<string, string[]> }>) : { packs: {} },
      )
      .then((m) => m.packs ?? {})
      .catch(() => ({}));
    return this.manifest;
  }

  async get(promptId: string, language: string): Promise<string | null> {
    const packs = await this.load();
    return packs[language]?.includes(promptId) ? `/audio/${language}/${promptId}.mp3` : null;
  }
}

export class HtmlAudioPlayer implements AudioPlayerLike {
  private el: HTMLAudioElement | null = null;
  private done: (() => void) | null = null;

  play(source: string, rate: number): Promise<void> {
    this.stop();
    return new Promise<void>((resolve, reject) => {
      const el = new Audio(source);
      el.playbackRate = rate;
      this.el = el;
      this.done = resolve;
      el.onended = () => resolve();
      el.onerror = () => reject(new Error('audio failed'));
      el.play().catch(reject);
    });
  }

  stop(): void {
    this.el?.pause();
    this.done?.();
    this.el = null;
    this.done = null;
  }
}

export function createBrowserSpeaker(): VoiceSpeaker {
  // The DOM types are a superset of the narrow interfaces voice-core uses; cast across.
  const synth = (window.speechSynthesis ?? {
    getVoices: () => [],
    speak: () => {},
    cancel: () => {},
  }) as unknown as SynthesisLike;
  const browser = new BrowserTts(
    synth,
    (text) => new SpeechSynthesisUtterance(text) as unknown as UtteranceLike,
  );
  return new VoiceSpeaker(new ManifestAudioStore(), new HtmlAudioPlayer(), browser);
}
