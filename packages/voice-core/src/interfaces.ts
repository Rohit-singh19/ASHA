/**
 * Runtime-agnostic interfaces for the voice pipeline. Web implements them with
 * getUserMedia, Silero VAD on ONNX Runtime Web, Web Speech and speechSynthesis; React
 * Native (P2) implements the same interfaces natively. Nothing in this package imports
 * a browser or Node API.
 */

/** 16 kHz mono float PCM, what Silero VAD and all target STT engines expect. */
export interface PcmChunk {
  samples: Float32Array;
  sampleRate: 16000;
}

export interface AudioCapture {
  /** Start the mic with echo cancellation, noise suppression and auto gain on. */
  start(onChunk: (chunk: PcmChunk) => void): Promise<void>;
  stop(): Promise<void>;
  /** 0..1 live level for the on-screen ring. */
  onLevel(listener: (level: number) => void): () => void;
}

export interface VadConfig {
  /** Probability above which a chunk counts as speech. */
  speechThreshold: number;
  minSpeechMs: number;
  /** Silence that ends the turn. Default 1500; longer for people who pause to think. */
  endSilenceMs: number;
  /** Audio kept before speech starts so first syllables are not cut off. */
  preSpeechPadMs: number;
  /** Hard cap so a recording cannot run away. Default 20000. */
  maxTurnMs: number;
}

export const DEFAULT_VAD_CONFIG: VadConfig = {
  speechThreshold: 0.5,
  minSpeechMs: 250,
  endSilenceMs: 1500,
  preSpeechPadMs: 300,
  maxTurnMs: 20_000,
};

export type VadEvent =
  | { type: 'speech_start' }
  | { type: 'speech_end'; audio: Float32Array; reason: 'silence' | 'max_length' };

export interface VadEngine {
  load(): Promise<void>;
  /** Feed chunks; emits turn boundaries. */
  process(chunk: PcmChunk): VadEvent[];
  reset(): void;
}

export interface SttRequest {
  audio: Float32Array;
  language: string;
  /** Names and health words that bias recognition. */
  hints: string[];
}

export interface SttResult {
  text: string;
  /** 0..1 if the engine reports it. */
  confidence?: number;
  language?: string;
}

/** Structural stand-in for AbortSignal so this package needs no DOM or Node typings. */
export interface AbortSignalLike {
  readonly aborted: boolean;
}

export interface SttEngine {
  readonly id: string;
  healthCheck(): Promise<boolean>;
  transcribe(req: SttRequest, signal?: AbortSignalLike): Promise<SttResult>;
}

/**
 * Engines that listen to the microphone themselves (the browser's Web Speech API). They
 * cannot be given audio, so they have `listen` instead of `transcribe`.
 */
export interface StreamingSttEngine {
  readonly id: string;
  isSupported(): boolean;
  listen(opts: { language: string }): Promise<SttResult>;
  stop(): void;
}

export interface TtsEngine {
  readonly id: string;
  /** False when no voice exists for the language; the UI then shows large text. */
  canSpeak(language: string): boolean;
  /** Resolves when playback ends or is stopped. */
  speak(text: string, opts: { language: string; rate: number; promptId?: string }): Promise<void>;
  /** Barge-in: stop at once. */
  stop(): void;
}
