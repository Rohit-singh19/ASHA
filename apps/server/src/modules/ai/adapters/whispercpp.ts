import { z } from 'zod';
import { floatToWav } from '@asha/voice-core';
import { AdapterError } from '../types';
import type { AdapterCheck, AdapterContext, SttAdapter, SttInput, SttOutput } from '../types';

/**
 * whisper.cpp server (`stt-whispercpp-server`): speech recognition on our own machine, so
 * health data never leaves our infrastructure. The default model is the multilingual
 * `ggml-small-q5_1` (181 MiB), which covers Hindi, Marathi and English and decodes a 6-second
 * clip in about 6 s on 4 CPU threads; `ggml-large-v3-turbo-q5_0` is about 5x slower on CPU.
 * A Hindi-tuned ggml file can be dropped in through `WHISPER_MODEL_FILE` without code changes.
 *
 * Implemented from the server README (examples/server/README.md, read 2026-11-28):
 *
 *   POST <base>/inference   multipart/form-data
 *     file=@audio.wav  temperature=0.0  prompt=<text>  response_format=json
 *   The server takes 16 kHz WAV (other formats need `--convert` and ffmpeg on the server);
 *   our browser audio already is 16 kHz mono PCM16 WAV.
 *
 * Not documented there, so not assumed: a health endpoint, an API-key flag, the JSON body of
 * the reply. Therefore:
 *  - We send `language` as a form field (harmless if the server ignores it) and run the
 *    server with `--language auto`, so a Marathi speaker is not forced into Hindi.
 *  - The reply is read leniently: `{ "text": "..." }`, or `{ "error": "..." }`.
 *  - An optional API key is sent as `Authorization: Bearer <key>`. whisper.cpp itself does not
 *    check it; it is for a server behind a gateway or reverse proxy that does.
 *  - "Reachable" is any HTTP answer below 500 from the server's root page.
 */
const Reply = z.object({ text: z.string().optional(), error: z.string().optional() });

/** whisper.cpp prints non-speech as [BLANK_AUDIO], (music) and the like. That is not words. */
export function cleanTranscript(text: string): string {
  return text
    .replace(/\[[^\]]*\]|\([^)]*\)|♪+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const MAX_PROMPT_CHARS = 200;

function statusToError(status: number): AdapterError {
  if (status === 401 || status === 403)
    return new AdapterError('unauthorized', 'The speech server rejected the API key.', false);
  if (status === 400 || status === 415)
    return new AdapterError('bad_request', 'The speech server could not read the audio.', false);
  if (status === 413)
    return new AdapterError('too_large', 'The audio is too large for the speech server.', false);
  return new AdapterError(`http_${status}`, 'The speech server had a problem.', true);
}

const trimSlash = (u: string): string => u.replace(/\/+$/, '');

export function createWhisperCppAdapter(): SttAdapter {
  const headers = (c: AdapterContext): Record<string, string> =>
    c.apiKey ? { authorization: `Bearer ${c.apiKey}` } : {};

  const call = async (
    audioBase64: string,
    language: string,
    hints: string[],
    c: AdapterContext,
  ): Promise<SttOutput> => {
    if (!c.entry.baseUrl)
      throw new AdapterError('no_url', 'The whisper.cpp server address is not set.', false);
    const form = new FormData();
    form.append(
      'file',
      new Blob([Buffer.from(audioBase64, 'base64')], { type: 'audio/wav' }),
      'audio.wav',
    );
    form.append('response_format', 'json');
    form.append('temperature', '0.0');
    if (language && language !== 'auto') form.append('language', language);
    // Names and health words bias decoding; kept short, because a long prompt can make
    // Whisper repeat the prompt instead of the speech.
    const prompt = hints.join(', ').slice(0, MAX_PROMPT_CHARS);
    if (prompt) form.append('prompt', prompt);

    let res: Response;
    try {
      res = await c.fetch(`${trimSlash(c.entry.baseUrl)}/inference`, {
        method: 'POST',
        headers: headers(c),
        body: form,
        signal: c.signal,
      });
    } catch {
      if (c.signal.aborted) throw new AdapterError('timeout', 'The speech server took too long.');
      throw new AdapterError('network', 'Could not reach the speech server.', true);
    }
    if (!res.ok) throw statusToError(res.status);
    const parsed = Reply.safeParse(await res.json().catch(() => null));
    if (!parsed.success)
      throw new AdapterError('bad_response', 'The speech server sent an unexpected reply.');
    if (parsed.data.error)
      throw new AdapterError('server_error', 'The speech server reported an error.');
    return { text: cleanTranscript(parsed.data.text ?? '') };
  };

  return {
    transcribe: (input: SttInput, c) => call(input.audioBase64, input.language, input.hints, c),

    async check(c, live): Promise<AdapterCheck> {
      if (!c.entry.baseUrl) return { ok: false, detail: 'Server address not set.' };
      if (!live) {
        try {
          const res = await c.fetch(trimSlash(c.entry.baseUrl), {
            headers: headers(c),
            signal: c.signal,
          });
          return res.status < 500
            ? { ok: true, detail: `The server answered (HTTP ${res.status}). No audio was sent.` }
            : { ok: false, detail: `The server answered with HTTP ${res.status}.` };
        } catch {
          return { ok: false, detail: 'Could not reach the server.' };
        }
      }
      // A quarter second of silence: proves the model is loaded and decoding.
      const silence = Buffer.from(floatToWav(new Float32Array(4000))).toString('base64');
      try {
        await call(silence, 'en', [], c);
        return { ok: true, detail: 'The server transcribed a test clip.' };
      } catch (err) {
        return { ok: false, detail: `Test request failed: ${(err as AdapterError).code}.` };
      }
    },
  };
}
