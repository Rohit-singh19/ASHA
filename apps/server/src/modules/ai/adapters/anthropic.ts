import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import type { ConversationRequest } from '@asha/voice-core';
import { AdapterError } from '../types';
import type {
  AdapterCheck,
  AdapterContext,
  AnthropicLike,
  ConversationAdapter,
  ConversationOutput,
} from '../types';
import { LlmOutput, SYSTEM_PROMPT, buildResponse } from './llm-shared';

/**
 * Claude (`conv-anthropic`), cloud tier: handles free-form and off-script answers and
 * writes a short follow-up in the user's language when no stored prompt fits.
 *
 * The model ID comes from the registry (default Claude Haiku 5.5 for speed), never from
 * code. Claude only extracts and phrases. It never gives medical advice, never diagnoses
 * and never decides danger: danger is decided afterwards by `evaluateDanger` on the merged
 * fields (docs/adr/0006). Output is requested as structured JSON, validated again with Zod
 * and the field ranges; anything invalid throws, and routing falls back to the rules engine.
 */
export const DEFAULT_CONVERSATION_MODEL = 'claude-haiku-5-5';

export type AnthropicFactory = (apiKey: string) => AnthropicLike;

/** The real client. maxRetries is 0 because our own fallback chain does the retrying. */
export const realAnthropicFactory: AnthropicFactory = (apiKey) =>
  // The SDK type is structurally a superset of what we use; cast to our narrow interface.
  new Anthropic({ apiKey, maxRetries: 0 }) as unknown as AnthropicLike;

export function createAnthropicAdapter(
  factory: AnthropicFactory = realAnthropicFactory,
): ConversationAdapter {
  const modelOf = (c: AdapterContext): string => c.entry.modelId ?? DEFAULT_CONVERSATION_MODEL;

  return {
    async turn(req: ConversationRequest, c: AdapterContext): Promise<ConversationOutput> {
      if (!c.apiKey) throw new AdapterError('no_key', 'No Anthropic API key is set.', false);
      const client = factory(c.apiKey);
      let result: Awaited<ReturnType<AnthropicLike['messages']['parse']>>;
      try {
        result = await client.messages.parse(
          {
            model: modelOf(c),
            max_tokens: 2048,
            system: SYSTEM_PROMPT,
            messages: [{ role: 'user', content: JSON.stringify(req) }],
            // Low effort: this is extraction and one short sentence, and she is waiting.
            output_config: { effort: 'low', format: zodOutputFormat(LlmOutput) },
          },
          { timeout: c.entry.timeoutMs, signal: c.signal, maxRetries: 0 },
        );
      } catch (err) {
        if (c.signal.aborted)
          throw new AdapterError('timeout', 'The language model took too long.');
        const status = (err as { status?: number }).status;
        if (status === 401 || status === 403)
          throw new AdapterError('unauthorized', 'The API key was rejected.', false);
        if (status === 400)
          throw new AdapterError('bad_request', 'The request was rejected.', false);
        throw new AdapterError(
          status ? `http_${status}` : 'network',
          'The language model could not be reached.',
        );
      }
      // A safety decline is not an error, but it is not an answer either: fall back.
      if (result.stop_reason === 'refusal')
        throw new AdapterError('refusal', 'The model declined to answer.', false);
      return buildResponse(
        req,
        result.parsed_output,
        result.usage.input_tokens + result.usage.output_tokens,
      );
    },

    async check(c): Promise<AdapterCheck> {
      if (!c.apiKey) return { ok: false, detail: 'Key not set.' };
      try {
        await factory(c.apiKey).models.retrieve(modelOf(c));
        return { ok: true, detail: `Model ${modelOf(c)} is available.` };
      } catch (err) {
        const status = (err as { status?: number }).status;
        return {
          ok: false,
          detail: status
            ? `Check failed: http_${status}.`
            : 'Check failed: could not reach the service.',
        };
      }
    },
  };
}
