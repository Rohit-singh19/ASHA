import { z } from 'zod';
import type { ConversationRequest } from '@asha/voice-core';
import { AdapterError } from '../types';
import type {
  AdapterCheck,
  AdapterContext,
  ConversationAdapter,
  ConversationOutput,
} from '../types';
import { JSON_SHAPE_PROMPT, SYSTEM_PROMPT, buildResponse, parseJsonText } from './llm-shared';

/**
 * Google Gemini (`conv-gemini`), cloud tier: understands free-form and off-script answers and
 * phrases one short follow-up in her language. Like every language model here it only
 * extracts and phrases; it never advises, never diagnoses and never decides danger.
 *
 * Request shape (REST, `generateContent`): `x-goog-api-key` header, `systemInstruction`,
 * `contents`, and `generationConfig.responseMimeType = "application/json"`. The reply is
 * validated with the same Zod contract as every other model, so a malformed answer falls back
 * to the rules engine. We deliberately send no response schema and no `temperature`: the
 * supported schema subset and sampling controls differ between Gemini generations (the docs
 * say temperature is ignored on newer models), so the contract is stated in the prompt and
 * enforced on our side instead.
 *
 * The model ID is registry data (default: the cheapest stable model that has a free tier when
 * this was written; verify in Google AI Studio and change it in Admin, no code change).
 *
 * PRIVACY: on Google's free tier, content may be used to improve Google's products; on the paid
 * tier it is not. What we send is her words from this turn and the readings so far, never audio,
 * and routing only uses this model when the district allows cloud processing. For real
 * beneficiary data use a paid-tier key.
 *
 * Not verified against the docs this session: the `models.get` health check below.
 */
export const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com';
export const DEFAULT_GEMINI_MODEL = 'gemini-3.1-flash-lite';

const Reply = z.object({
  candidates: z
    .array(
      z.object({
        content: z.object({ parts: z.array(z.object({ text: z.string().optional() })) }).optional(),
        finishReason: z.string().optional(),
      }),
    )
    .optional(),
  promptFeedback: z.object({ blockReason: z.string().optional() }).optional(),
  usageMetadata: z
    .object({
      promptTokenCount: z.number().optional(),
      candidatesTokenCount: z.number().optional(),
    })
    .optional(),
});

const ErrorBody = z.object({
  error: z.object({ status: z.string().optional(), message: z.string().optional() }).optional(),
});

const trimSlash = (u: string): string => u.replace(/\/+$/, '');

/** Google reports a bad key as HTTP 400 as well as 403, so the body is read to tell them apart. */
async function statusToError(res: Response): Promise<AdapterError> {
  const body = ErrorBody.safeParse(await res.json().catch(() => null));
  const message = body.success ? (body.data.error?.message ?? '') : '';
  if (res.status === 401 || res.status === 403 || /api key/i.test(message))
    return new AdapterError('unauthorized', 'The API key was rejected.', false);
  if (res.status === 429)
    // The free tier has per-minute and per-day limits. Not our request's fault: try the next model.
    return new AdapterError(
      'rate_limited',
      'The language model is busy or over its free limit.',
      true,
    );
  if (res.status === 400 || res.status === 404)
    return new AdapterError('bad_request', 'The request was rejected.', false);
  return new AdapterError(`http_${res.status}`, 'The language model had a problem.', true);
}

export function createGeminiAdapter(): ConversationAdapter {
  const modelOf = (c: AdapterContext): string => c.entry.modelId ?? DEFAULT_GEMINI_MODEL;
  const base = (c: AdapterContext): string => trimSlash(c.entry.baseUrl ?? GEMINI_BASE_URL);

  return {
    async turn(req: ConversationRequest, c: AdapterContext): Promise<ConversationOutput> {
      if (!c.apiKey) throw new AdapterError('no_key', 'No Google API key is set.', false);
      let res: Response;
      try {
        res = await c.fetch(
          `${base(c)}/v1beta/models/${encodeURIComponent(modelOf(c))}:generateContent`,
          {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-goog-api-key': c.apiKey },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: `${SYSTEM_PROMPT}\n\n${JSON_SHAPE_PROMPT}` }] },
              contents: [{ role: 'user', parts: [{ text: JSON.stringify(req) }] }],
              generationConfig: { responseMimeType: 'application/json', maxOutputTokens: 1024 },
            }),
            signal: c.signal,
          },
        );
      } catch {
        if (c.signal.aborted)
          throw new AdapterError('timeout', 'The language model took too long.');
        throw new AdapterError('network', 'The language model could not be reached.', true);
      }
      if (!res.ok) throw await statusToError(res);

      const parsed = Reply.safeParse(await res.json().catch(() => null));
      if (!parsed.success)
        throw new AdapterError('bad_response', 'The language model sent an unexpected reply.');
      // A safety block is not an error, but it is not an answer either: fall back.
      if (parsed.data.promptFeedback?.blockReason)
        throw new AdapterError('refusal', 'The model declined to answer.', false);
      const candidate = parsed.data.candidates?.[0];
      if (!candidate || candidate.finishReason === 'SAFETY')
        throw new AdapterError('refusal', 'The model declined to answer.', false);
      const text = (candidate.content?.parts ?? []).map((p) => p.text ?? '').join('');
      const u = parsed.data.usageMetadata;
      const tokens =
        u && (u.promptTokenCount !== undefined || u.candidatesTokenCount !== undefined)
          ? (u.promptTokenCount ?? 0) + (u.candidatesTokenCount ?? 0)
          : undefined;
      return buildResponse(req, parseJsonText(text), tokens);
    },

    async check(c): Promise<AdapterCheck> {
      if (!c.apiKey) return { ok: false, detail: 'Key not set.' };
      try {
        const res = await c.fetch(`${base(c)}/v1beta/models/${encodeURIComponent(modelOf(c))}`, {
          headers: { 'x-goog-api-key': c.apiKey },
          signal: c.signal,
        });
        if (res.ok) return { ok: true, detail: `Model ${modelOf(c)} is available.` };
        const e = await statusToError(res);
        return { ok: false, detail: `Check failed: ${e.code}.` };
      } catch {
        return { ok: false, detail: 'Check failed: could not reach the service.' };
      }
    },
  };
}
