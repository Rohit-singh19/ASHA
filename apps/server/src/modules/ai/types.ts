import type { AdapterType, ModelRegistryEntry } from '@asha/domain';
import type { ConversationRequest, ConversationResponse } from '@asha/voice-core';
import type { BreakerBoard } from './breaker';

/**
 * Every provider sits behind one of these small interfaces (spec section 10.1). An
 * adapter reports failures as `AdapterError` with a short code; the orchestrator turns
 * that into fallbacks, circuit breaking and usage records.
 */
export class AdapterError extends Error {
  constructor(
    /** Short stable code for logs and usage: "timeout", "http_500", "unauthorized"... */
    readonly code: string,
    message: string,
    /** False when retrying the same model cannot help (bad key, bad request). */
    readonly retryable = true,
  ) {
    super(message);
  }
}

export interface AdapterContext {
  entry: ModelRegistryEntry;
  /** Resolved from the environment or the encrypted store. Never logged or returned. */
  apiKey: string | undefined;
  /** Aborts when the model's timeout elapses. */
  signal: AbortSignal;
  fetch: typeof fetch;
}

export interface AdapterCheck {
  ok: boolean;
  detail: string;
}

export interface SttInput {
  /** 16 kHz mono 16-bit PCM WAV, already validated. */
  audioBase64: string;
  seconds: number;
  language: string;
  /** Names and health words that bias recognition. */
  hints: string[];
}

export interface SttOutput {
  text: string;
  confidence?: number;
  language?: string;
  tokens?: number;
}

export interface SttAdapter {
  transcribe(input: SttInput, c: AdapterContext): Promise<SttOutput>;
  check?(c: AdapterContext, live: boolean): Promise<AdapterCheck>;
}

export interface ConversationOutput {
  response: ConversationResponse;
  tokens?: number;
}

export interface ConversationAdapter {
  turn(req: ConversationRequest, c: AdapterContext): Promise<ConversationOutput>;
  check?(c: AdapterContext): Promise<AdapterCheck>;
}

/** The slice of the Anthropic SDK we use, so contract tests can supply a fake. */
export interface AnthropicLike {
  messages: {
    parse(
      params: Record<string, unknown>,
      options?: { timeout?: number; signal?: AbortSignal; maxRetries?: number },
    ): Promise<{
      parsed_output: unknown;
      stop_reason: string | null;
      usage: { input_tokens: number; output_tokens: number };
    }>;
  };
  models: { retrieve(id: string): Promise<{ id: string }> };
}

export interface AiRuntime {
  stt: Partial<Record<AdapterType, SttAdapter>>;
  conversation: Partial<Record<AdapterType, ConversationAdapter>>;
  breakers: BreakerBoard;
  fetch: typeof fetch;
}
