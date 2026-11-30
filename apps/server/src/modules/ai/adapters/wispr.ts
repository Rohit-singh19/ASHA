import { z } from 'zod';
import { floatToWav } from '@asha/voice-core';
import { AdapterError } from '../types';
import type { AdapterCheck, AdapterContext, SttAdapter, SttInput, SttOutput } from '../types';

/**
 * Wispr Flow speech-to-text (`stt-wispr`), cloud tier. Implemented from the REST API v2
 * reference at https://api-docs.wisprflow.ai (read 2026-11-28):
 *
 *   POST https://platform-api.wisprflow.ai/api/v1/dash/api
 *   Authorization: Bearer <API key>
 *   { audio: base64 16 kHz PCM16 WAV (max 25 MB / 6 min),
 *     language: ["hi"]  (ISO 639-1; one code skips auto-detection),
 *     context: { app: { type }, dictionary_context: [uncommon names/phrases] } }
 *   200: { id, text, detected_language, total_time, generated_tokens }
 *   errors: { detail } with 400, 401, 413, 500
 *
 * Not documented, so not assumed: a confidence field (we report none), a health endpoint,
 * numeric rate limits, other status codes. Health data leaves our infrastructure when this
 * adapter is used, which routing only allows when the district and preset permit it.
 */
export const WISPR_URL = 'https://platform-api.wisprflow.ai/api/v1/dash/api';

const WisprReply = z.object({
  text: z.string(),
  detected_language: z.string().optional(),
  generated_tokens: z.number().optional(),
});

/** Names are passed as dictionary context; keep the list sane. */
const MAX_HINTS = 100;
const MAX_HINT_LENGTH = 60;

function statusToError(status: number): AdapterError {
  if (status === 401)
    return new AdapterError('unauthorized', 'The speech service rejected the API key.', false);
  if (status === 400)
    return new AdapterError('bad_request', 'The speech service could not read the audio.', false);
  if (status === 413)
    return new AdapterError('too_large', 'The audio is too large for the speech service.', false);
  return new AdapterError(`http_${status}`, 'The speech service had a problem.', true);
}

export function createWisprAdapter(): SttAdapter {
  const call = async (
    audioBase64: string,
    language: string,
    hints: string[],
    c: AdapterContext,
  ): Promise<SttOutput> => {
    if (!c.apiKey) throw new AdapterError('no_key', 'No Wispr API key is set.', false);
    let res: Response;
    try {
      res = await c.fetch(c.entry.baseUrl ?? WISPR_URL, {
        method: 'POST',
        headers: { authorization: `Bearer ${c.apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          audio: audioBase64,
          language: [language],
          context: {
            app: { type: 'other' },
            dictionary_context: hints.slice(0, MAX_HINTS).map((h) => h.slice(0, MAX_HINT_LENGTH)),
          },
        }),
        signal: c.signal,
      });
    } catch {
      if (c.signal.aborted) throw new AdapterError('timeout', 'The speech service took too long.');
      throw new AdapterError('network', 'Could not reach the speech service.', true);
    }
    if (!res.ok) throw statusToError(res.status);
    const parsed = WisprReply.safeParse(await res.json().catch(() => null));
    if (!parsed.success)
      throw new AdapterError('bad_response', 'The speech service sent an unexpected reply.');
    const out: SttOutput = { text: parsed.data.text.trim() };
    if (parsed.data.detected_language) out.language = parsed.data.detected_language;
    if (parsed.data.generated_tokens !== undefined) out.tokens = parsed.data.generated_tokens;
    return out;
  };

  return {
    transcribe: (input: SttInput, c) => call(input.audioBase64, input.language, input.hints, c),

    /**
     * No health endpoint is documented. Without `live` we only confirm a key is present;
     * with `live` we send a quarter second of silence, which costs a few tokens.
     */
    async check(c, live): Promise<AdapterCheck> {
      if (!c.apiKey) return { ok: false, detail: 'Key not set.' };
      if (!live)
        return {
          ok: true,
          detail: 'Key is set. The service was not contacted (no health endpoint is documented).',
        };
      const silence = Buffer.from(floatToWav(new Float32Array(4000))).toString('base64');
      try {
        await call(silence, 'en', [], c);
        return { ok: true, detail: 'The service accepted a test request.' };
      } catch (err) {
        const e = err as AdapterError;
        return { ok: false, detail: `Test request failed: ${e.code}.` };
      }
    },
  };
}
