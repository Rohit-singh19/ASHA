import { describe, expect, it, vi } from 'vitest';
import { floatToWav, SEED_REGISTRY } from '@asha/voice-core';
import type { ConversationRequest } from '@asha/voice-core';
import { cleanTranscript, createWhisperCppAdapter } from './adapters/whispercpp';
import { createGeminiAdapter, DEFAULT_GEMINI_MODEL, GEMINI_BASE_URL } from './adapters/gemini';
import { loadConfig } from '../../config';
import { AdapterError } from './types';
import type { AdapterContext } from './types';

const entry = (id: string, over: Record<string, unknown> = {}) => ({
  ...(SEED_REGISTRY.find((m) => m.id === id) as (typeof SEED_REGISTRY)[number]),
  ...over,
});
const ctxFor = (
  id: string,
  fetchImpl: unknown,
  over: Partial<AdapterContext> & { entryOver?: Record<string, unknown> } = {},
): AdapterContext => ({
  entry: entry(id, over.entryOver),
  apiKey: undefined,
  signal: new AbortController().signal,
  fetch: fetchImpl as typeof fetch,
  ...over,
});
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const wavBase64 = Buffer.from(floatToWav(new Float32Array(16_000))).toString('base64');
const stt = { audioBase64: wavBase64, seconds: 1, language: 'hi', hints: ['गीता कुमारी', 'बीपी'] };

describe('whisper.cpp server adapter', () => {
  const WHISPER = 'http://whisper:8080';
  const withUrl = { baseUrl: WHISPER };

  it('posts the audio as multipart to /inference with language and a short prompt', async () => {
    const f = vi.fn(async () => json(200, { text: ' मेरा नाम गीता है \n' }));
    const out = await createWhisperCppAdapter().transcribe(
      stt,
      ctxFor('stt-whispercpp-server', f, { entryOver: withUrl }),
    );
    expect(out.text).toBe('मेरा नाम गीता है');
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://whisper:8080/inference');
    expect(init.method).toBe('POST');
    const form = init.body as FormData;
    expect(form.get('response_format')).toBe('json');
    expect(form.get('language')).toBe('hi');
    expect(form.get('prompt')).toBe('गीता कुमारी, बीपी');
    const file = form.get('file') as File;
    expect(file.name).toBe('audio.wav');
    expect(file.size).toBeGreaterThan(44);
  });

  it('sends the optional API key as a bearer token, and nothing when there is none', async () => {
    const f = vi.fn(async () => json(200, { text: 'ठीक है' }));
    await createWhisperCppAdapter().transcribe(
      stt,
      ctxFor('stt-whispercpp-server', f, { entryOver: withUrl, apiKey: 'secret-1' }),
    );
    expect(
      ((f.mock.calls[0] as unknown as [string, RequestInit])[1].headers as Record<string, string>)
        .authorization,
    ).toBe('Bearer secret-1');
    const g = vi.fn(async () => json(200, { text: 'ठीक है' }));
    await createWhisperCppAdapter().transcribe(
      stt,
      ctxFor('stt-whispercpp-server', g, { entryOver: withUrl }),
    );
    expect(
      ((g.mock.calls[0] as unknown as [string, RequestInit])[1].headers as Record<string, string>)
        .authorization,
    ).toBeUndefined();
  });

  it('leaves out language for auto and trims a trailing slash on the address', async () => {
    const f = vi.fn(async () => json(200, { text: 'hello' }));
    await createWhisperCppAdapter().transcribe(
      { ...stt, language: 'auto', hints: [] },
      ctxFor('stt-whispercpp-server', f, { entryOver: { baseUrl: `${WHISPER}/` } }),
    );
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://whisper:8080/inference');
    expect((init.body as FormData).has('language')).toBe(false);
    expect((init.body as FormData).has('prompt')).toBe(false);
  });

  it('drops non-speech markers instead of treating them as words', () => {
    expect(cleanTranscript('[BLANK_AUDIO]')).toBe('');
    expect(cleanTranscript(' (music) नमस्ते [noise] ♪ ')).toBe('नमस्ते');
  });

  it.each([
    [401, 'unauthorized', false],
    [400, 'bad_request', false],
    [413, 'too_large', false],
    [500, 'http_500', true],
  ])('maps HTTP %i to %s', async (status, code, retryable) => {
    const f = vi.fn(async () => json(status, {}));
    const err = await createWhisperCppAdapter()
      .transcribe(stt, ctxFor('stt-whispercpp-server', f, { entryOver: withUrl }))
      .catch((e: AdapterError) => e);
    expect(err).toBeInstanceOf(AdapterError);
    expect((err as AdapterError).code).toBe(code);
    expect((err as AdapterError).retryable).toBe(retryable);
  });

  it('fails clearly with no address, a dead server, or an error body', async () => {
    const noUrl = await createWhisperCppAdapter()
      .transcribe(stt, ctxFor('stt-whispercpp-server', vi.fn()))
      .catch((e: AdapterError) => e.code);
    expect(noUrl).toBe('no_url');
    const dead = await createWhisperCppAdapter()
      .transcribe(
        stt,
        ctxFor(
          'stt-whispercpp-server',
          vi.fn(async () => Promise.reject(new Error('x'))),
          { entryOver: withUrl },
        ),
      )
      .catch((e: AdapterError) => e.code);
    expect(dead).toBe('network');
    const bad = await createWhisperCppAdapter()
      .transcribe(
        stt,
        ctxFor(
          'stt-whispercpp-server',
          vi.fn(async () => json(200, { error: 'no model' })),
          { entryOver: withUrl },
        ),
      )
      .catch((e: AdapterError) => e.code);
    expect(bad).toBe('server_error');
  });

  it('check() calls the root page without sending audio, and reports an answer below 500 as up', async () => {
    const f = vi.fn(async () => new Response('<html></html>', { status: 200 }));
    const r = await createWhisperCppAdapter().check!(
      ctxFor('stt-whispercpp-server', f, { entryOver: withUrl }),
      false,
    );
    expect(r.ok).toBe(true);
    expect((f.mock.calls[0] as unknown as [string])[0]).toBe('http://whisper:8080');
    const down = await createWhisperCppAdapter().check!(
      ctxFor(
        'stt-whispercpp-server',
        vi.fn(async () => new Response('', { status: 503 })),
        { entryOver: withUrl },
      ),
      false,
    );
    expect(down.ok).toBe(false);
  });

  it('is seeded multilingual and off until someone points the app at a server', () => {
    const e = entry('stt-whispercpp-server');
    expect(e.enabled).toBe(false);
    expect(e.languages).toEqual(expect.arrayContaining(['hi', 'mr', 'en']));
    expect(e.dataLeavesInfrastructure).toBe(false);
  });
});

const REQ: ConversationRequest = {
  language: 'hi',
  text: 'बीपी एक सौ चालीस बाय नब्बे',
  phase: 'collecting',
  visitType: 'pregnancy',
  askKey: 'bp',
  filledFields: {},
  missingFields: ['bp', 'weightKg'],
  shortPrompts: false,
};
const allNull = {
  pregnancyMonths: null,
  bpSystolic: null,
  bpDiastolic: null,
  weightKg: null,
  swelling: null,
  bleeding: null,
  fits: null,
  fever: null,
  highFever: null,
  ageDays: null,
  ageMonths: null,
  feedingWell: null,
  vaccineGiven: null,
};
const geminiReply = (output: unknown, extra: Record<string, unknown> = {}) =>
  json(200, {
    candidates: [{ content: { parts: [{ text: JSON.stringify(output) }] }, finishReason: 'STOP' }],
    usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 30 },
    ...extra,
  });

describe('Gemini adapter', () => {
  const ok = {
    intent: 'record_visit',
    confidence: 0.9,
    nextUtterance: 'वज़न कितना है?',
    fields: { ...allNull, bpSystolic: 140, bpDiastolic: 90 },
  };

  it('calls generateContent with the key in a header and JSON output requested', async () => {
    const f = vi.fn(async () => geminiReply(ok));
    const out = await createGeminiAdapter().turn(
      REQ,
      ctxFor('conv-gemini', f, { apiKey: 'AIza-test' }),
    );
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${GEMINI_BASE_URL}/v1beta/models/${DEFAULT_GEMINI_MODEL}:generateContent`);
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe('AIza-test');
    expect(url).not.toContain('AIza-test'); // never in the URL, which gets logged
    const body = JSON.parse(init.body as string);
    expect(body.generationConfig.responseMimeType).toBe('application/json');
    expect(body.systemInstruction.parts[0].text).toContain(
      'never give medical advice'.replace('never', 'Never'),
    );
    expect(JSON.parse(body.contents[0].parts[0].text).text).toBe(REQ.text);
    expect(out.response.extractedFields).toEqual({ bpSystolic: 140, bpDiastolic: 90 });
    expect(out.response.nextUtterance).toBe('वज़न कितना है?');
    expect(out.tokens).toBe(150);
  });

  it('uses the model from the registry, so changing it needs no code change', async () => {
    const f = vi.fn(async () => geminiReply(ok));
    await createGeminiAdapter().turn(
      REQ,
      ctxFor('conv-gemini', f, { apiKey: 'k', entryOver: { modelId: 'gemini-custom' } }),
    );
    expect((f.mock.calls[0] as unknown as [string])[0]).toContain(
      '/models/gemini-custom:generateContent',
    );
  });

  it('accepts a reply wrapped in a Markdown code fence', async () => {
    const fenced = json(200, {
      candidates: [{ content: { parts: [{ text: '```json\n' + JSON.stringify(ok) + '\n```' }] } }],
    });
    const out = await createGeminiAdapter().turn(
      REQ,
      ctxFor(
        'conv-gemini',
        vi.fn(async () => fenced),
        { apiKey: 'k' },
      ),
    );
    expect(out.response.extractedFields.bpSystolic).toBe(140);
  });

  it('drops values outside the plausible range instead of trusting the model', async () => {
    const wild = { ...ok, fields: { ...allNull, bpSystolic: 9000, weightKg: 62 } };
    const out = await createGeminiAdapter().turn(
      REQ,
      ctxFor(
        'conv-gemini',
        vi.fn(async () => geminiReply(wild)),
        { apiKey: 'k' },
      ),
    );
    expect(out.response.extractedFields).toEqual({ weightKg: 62 });
  });

  it.each([
    [{ intent: 'nonsense', confidence: 1, nextUtterance: '', fields: allNull }],
    [{ hello: 'world' }],
  ])('throws invalid_output for a reply that breaks the contract', async (bad) => {
    const code = await createGeminiAdapter()
      .turn(
        REQ,
        ctxFor(
          'conv-gemini',
          vi.fn(async () => geminiReply(bad)),
          { apiKey: 'k' },
        ),
      )
      .catch((e: AdapterError) => e.code);
    expect(code).toBe('invalid_output');
  });

  it('treats a safety block as a refusal, not an error to retry', async () => {
    const blocked = json(200, { promptFeedback: { blockReason: 'SAFETY' } });
    const err = await createGeminiAdapter()
      .turn(
        REQ,
        ctxFor(
          'conv-gemini',
          vi.fn(async () => blocked),
          { apiKey: 'k' },
        ),
      )
      .catch((e: AdapterError) => e);
    expect((err as AdapterError).code).toBe('refusal');
    expect((err as AdapterError).retryable).toBe(false);
  });

  it('maps errors: rate limit retryable, bad key (400 or 403) not', async () => {
    const run = async (res: Response) =>
      createGeminiAdapter()
        .turn(
          REQ,
          ctxFor(
            'conv-gemini',
            vi.fn(async () => res),
            { apiKey: 'k' },
          ),
        )
        .catch((e: AdapterError) => e);
    const limited = (await run(
      json(429, { error: { status: 'RESOURCE_EXHAUSTED' } }),
    )) as AdapterError;
    expect([limited.code, limited.retryable]).toEqual(['rate_limited', true]);
    const badKey400 = (await run(
      json(400, { error: { message: 'API key not valid. Please pass a valid API key.' } }),
    )) as AdapterError;
    expect([badKey400.code, badKey400.retryable]).toEqual(['unauthorized', false]);
    const denied = (await run(json(403, {}))) as AdapterError;
    expect(denied.code).toBe('unauthorized');
    const down = (await run(json(503, {}))) as AdapterError;
    expect([down.code, down.retryable]).toEqual(['http_503', true]);
  });

  it('refuses to run without a key, and never echoes the key in an error', async () => {
    const none = await createGeminiAdapter()
      .turn(REQ, ctxFor('conv-gemini', vi.fn()))
      .catch((e: AdapterError) => e.code);
    expect(none).toBe('no_key');
    const err = (await createGeminiAdapter()
      .turn(
        REQ,
        ctxFor(
          'conv-gemini',
          vi.fn(async () => json(500, { error: { message: 'oops AIza-secret' } })),
          { apiKey: 'AIza-secret' },
        ),
      )
      .catch((e: AdapterError) => e)) as AdapterError;
    expect(err.message).not.toContain('AIza-secret');
  });

  it('check() needs a key and reports the model when the service answers', async () => {
    expect((await createGeminiAdapter().check!(ctxFor('conv-gemini', vi.fn()))).ok).toBe(false);
    const r = await createGeminiAdapter().check!(
      ctxFor(
        'conv-gemini',
        vi.fn(async () => json(200, {})),
        { apiKey: 'k' },
      ),
    );
    expect(r).toEqual({ ok: true, detail: `Model ${DEFAULT_GEMINI_MODEL} is available.` });
  });

  it('is seeded as a cloud model that needs a key and flags data leaving our servers', () => {
    const e = entry('conv-gemini');
    expect([e.runsOn, e.requiresKey, e.dataLeavesInfrastructure]).toEqual(['cloud', true, true]);
    expect(e.modelId).toBe(DEFAULT_GEMINI_MODEL);
  });
});

describe('configuration of the new keys', () => {
  it('reads GEMINI_API_KEY, accepts GOOGLE_API_KEY as an alias, and the whisper key', () => {
    expect(loadConfig({ GEMINI_API_KEY: 'a' }).GEMINI_API_KEY).toBe('a');
    expect(loadConfig({ GOOGLE_API_KEY: 'b' }).GEMINI_API_KEY).toBe('b');
    expect(loadConfig({ GEMINI_API_KEY: 'a', GOOGLE_API_KEY: 'b' }).GEMINI_API_KEY).toBe('a');
    expect(loadConfig({ WHISPER_API_KEY: 'w' }).WHISPER_API_KEY).toBe('w');
    expect(loadConfig({}).GEMINI_API_KEY).toBeUndefined();
  });
});
