import { rulesTurn } from '@asha/voice-core';
import { BreakerBoard } from '../breaker';
import type { AiRuntime, ConversationAdapter } from '../types';
import { createAnthropicAdapter } from './anthropic';
import type { AnthropicFactory } from './anthropic';
import { createGeminiAdapter } from './gemini';
import { createWhisperCppAdapter } from './whispercpp';
import { createWisprAdapter } from './wispr';

/** The keyless conversation "model": deterministic NLU, always available, never fails. */
export const rulesAdapter: ConversationAdapter = {
  async turn(req) {
    return { response: rulesTurn(req) };
  },
  async check() {
    return { ok: true, detail: 'Built in.' };
  },
};

/**
 * Server-side adapters for this phase. Self-hosted STT and the Ollama LLM adapters are P1
 * (docs: Phase 8); until they exist, those registry entries stay disabled and routing
 * never selects them. Device adapters (Web Speech, browser TTS, audio pack) run in the
 * browser and live in packages/voice-core.
 */
export function createAiRuntime(
  opts: {
    now?: () => number;
    fetch?: typeof fetch;
    anthropicFactory?: AnthropicFactory;
  } = {},
): AiRuntime {
  return {
    stt: { wispr: createWisprAdapter(), 'whispercpp-server': createWhisperCppAdapter() },
    conversation: {
      rules: rulesAdapter,
      anthropic: createAnthropicAdapter(opts.anthropicFactory),
      'google-gemini': createGeminiAdapter(),
    },
    breakers: new BreakerBoard(opts.now),
    fetch: opts.fetch ?? fetch,
  };
}
