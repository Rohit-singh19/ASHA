import { describe, expect, it, vi } from 'vitest';
import { floatToWav, SEED_REGISTRY } from '@asha/voice-core';
import type { ConversationRequest } from '@asha/voice-core';
import { createAnthropicAdapter, DEFAULT_CONVERSATION_MODEL } from './adapters/anthropic';
import { rulesAdapter } from './adapters';
import { createWisprAdapter, WISPR_URL } from './adapters/wispr';
import { BreakerBoard } from './breaker';
import { decryptSecret, encryptSecret } from './crypto';
import { AdapterError } from './types';
import type { AdapterContext, AnthropicLike } from './types';

const entry = (id: string, over: Record<string, unknown> = {}) => ({
  ...(SEED_REGISTRY.find((m) => m.id === id) as (typeof SEED_REGISTRY)[number]),
  ...over,
});
const ctxFor = (
  id: string,
  over: Partial<AdapterContext> & { entryOver?: Record<string, unknown> } = {},
): AdapterContext => ({
  entry: entry(id, over.entryOver),
  apiKey: 'test-key-123',
  signal: new AbortController().signal,
  fetch: vi.fn() as unknown as typeof fetch,
  ...over,
});
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const wavBase64 = Buffer.from(floatToWav(new Float32Array(16_000))).toString('base64');

describe('circuit breaker', () => {
  const make = () => {
    let t = 0;
    const board = new BreakerBoard(() => t, { failureThreshold: 3, cooldownMs: 30_000 });
    return { board, advance: (ms: number) => (t += ms) };
  };
  it('stays closed until the failure threshold, then opens', () => {
    const { board } = make();
    board.failure('m');
    board.failure('m');
    expect(board.allow('m')).toBe(true);
    board.failure('m');
    expect(board.allow('m')).toBe(false);
    expect(board.openIds()).toEqual(['m']);
  });
  it('a success resets the count, so scattered failures never open it', () => {
    const { board } = make();
    for (let i = 0; i < 10; i++) {
      board.failure('m');
      board.failure('m');
      board.success('m');
    }
    expect(board.allow('m')).toBe(true);
  });
  it('lets one trial through after the cooldown and closes on success', () => {
    const { board, advance } = make();
    ['m', 'm', 'm'].forEach(() => board.failure('m'));
    advance(30_000);
    expect(board.openIds()).toEqual([]); // routing may consider it again
    expect(board.allow('m')).toBe(true); // the trial
    expect(board.allow('m')).toBe(false); // only one at a time
    board.success('m');
    expect(board.allow('m')).toBe(true);
  });
  it('re-opens straight away if the trial fails', () => {
    const { board, advance } = make();
    ['m', 'm', 'm'].forEach(() => board.failure('m'));
    advance(30_000);
    board.allow('m');
    board.failure('m');
    expect(board.allow('m')).toBe(false);
    expect(board.openIds()).toEqual(['m']);
  });
  it('tracks models independently', () => {
    const { board } = make();
    ['a', 'a', 'a'].forEach(() => board.failure('a'));
    expect(board.allow('b')).toBe(true);
    expect(board.snapshot()['a']?.state).toBe('open');
  });
});

describe('key encryption', () => {
  it('round-trips and never contains the plaintext', () => {
    const c = encryptSecret('sk-live-abcdef123456', 'app-secret');
    expect(c).not.toContain('abcdef');
    expect(decryptSecret(c, 'app-secret')).toBe('sk-live-abcdef123456');
  });
  it('uses a fresh IV every time', () => {
    expect(encryptSecret('same', 's')).not.toBe(encryptSecret('same', 's'));
  });
  it('returns null for the wrong secret, tampering or garbage', () => {
    const c = encryptSecret('value', 'right');
    expect(decryptSecret(c, 'wrong')).toBeNull();
    expect(decryptSecret(c.slice(0, -2) + 'AA', 'right')).toBeNull();
    expect(decryptSecret('nonsense', 'right')).toBeNull();
    expect(decryptSecret('v1:a:b:c', 'right')).toBeNull();
  });
});

describe('Wispr adapter (stt-wispr) contract', () => {
  const adapter = createWisprAdapter();
  const input = {
    audioBase64: wavBase64,
    seconds: 1,
    language: 'hi',
    hints: ['सुनीता देवी', 'बीपी'],
  };

  it('sends the documented v2 request and reads the documented response', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      json(200, {
        id: 'u',
        text: ' सुनीता देवी बीपी 130/90 ',
        detected_language: 'hi',
        total_time: 400,
        generated_tokens: 12,
      }),
    );
    const out = await adapter.transcribe(
      input,
      ctxFor('stt-wispr', { fetch: fetchMock as unknown as typeof fetch }),
    );

    expect(out).toEqual({ text: 'सुनीता देवी बीपी 130/90', language: 'hi', tokens: 12 });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://platform-api.wisprflow.ai/api/v1/dash/api');
    expect(url).toBe(WISPR_URL);
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({
      authorization: 'Bearer test-key-123',
      'content-type': 'application/json',
    });
    expect(JSON.parse(init.body as string)).toEqual({
      audio: wavBase64,
      language: ['hi'],
      context: { app: { type: 'other' }, dictionary_context: ['सुनीता देवी', 'बीपी'] },
    });
  });

  it('caps the dictionary so a long name list cannot bloat the request', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(200, { text: 'x' }));
    const hints = Array.from({ length: 300 }, (_, i) => `name${i}`.padEnd(100, 'x'));
    await adapter.transcribe(
      { ...input, hints },
      ctxFor('stt-wispr', { fetch: fetchMock as unknown as typeof fetch }),
    );
    const body = JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string);
    expect(body.context.dictionary_context).toHaveLength(100);
    expect(body.context.dictionary_context[0]).toHaveLength(60);
  });

  it('uses the base URL from the registry when one is set (for testing against a stub)', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(200, { text: 'x' }));
    await adapter.transcribe(
      input,
      ctxFor('stt-wispr', {
        fetch: fetchMock as unknown as typeof fetch,
        entryOver: { baseUrl: 'http://stub.local/x' },
      }),
    );
    expect((fetchMock.mock.calls[0] as [string])[0]).toBe('http://stub.local/x');
  });

  it.each([
    [401, 'unauthorized', false],
    [400, 'bad_request', false],
    [413, 'too_large', false],
    [500, 'http_500', true],
    [503, 'http_503', true],
  ])('maps HTTP %i to %s (retryable: %s)', async (status, code, retryable) => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(json(status, { detail: 'whatever the provider says' }));
    const err = await adapter
      .transcribe(input, ctxFor('stt-wispr', { fetch: fetchMock as unknown as typeof fetch }))
      .catch((e: unknown) => e as AdapterError);
    expect(err).toBeInstanceOf(AdapterError);
    expect(err).toMatchObject({ code, retryable });
    // Provider text can echo the user's words, so it must not reach our error message.
    expect((err as AdapterError).message).not.toContain('whatever');
  });

  it('reports a network failure, a timeout and a malformed reply distinctly', async () => {
    const down = vi.fn().mockRejectedValue(new Error('ECONNRESET'));
    await expect(
      adapter.transcribe(input, ctxFor('stt-wispr', { fetch: down as unknown as typeof fetch })),
    ).rejects.toMatchObject({ code: 'network' });

    const controller = new AbortController();
    controller.abort();
    const aborted = vi.fn().mockRejectedValue(new Error('aborted'));
    await expect(
      adapter.transcribe(
        input,
        ctxFor('stt-wispr', {
          fetch: aborted as unknown as typeof fetch,
          signal: controller.signal,
        }),
      ),
    ).rejects.toMatchObject({ code: 'timeout' });

    const odd = vi.fn().mockResolvedValue(json(200, { unexpected: true }));
    await expect(
      adapter.transcribe(input, ctxFor('stt-wispr', { fetch: odd as unknown as typeof fetch })),
    ).rejects.toMatchObject({ code: 'bad_response' });
  });

  it('refuses to run without a key, without calling the network', async () => {
    const fetchMock = vi.fn();
    await expect(
      adapter.transcribe(
        input,
        ctxFor('stt-wispr', { apiKey: undefined, fetch: fetchMock as unknown as typeof fetch }),
      ),
    ).rejects.toMatchObject({ code: 'no_key', retryable: false });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('health check: key presence only by default, a real tiny request when asked', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(200, { text: '' }));
    const c = ctxFor('stt-wispr', { fetch: fetchMock as unknown as typeof fetch });
    expect(await adapter.check?.(c, false)).toMatchObject({ ok: true });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await adapter.check?.(c, true)).toMatchObject({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await adapter.check?.({ ...c, apiKey: undefined }, true)).toEqual({
      ok: false,
      detail: 'Key not set.',
    });
  });
});

describe('Claude adapter (conv-anthropic) contract', () => {
  const req: ConversationRequest = {
    language: 'hi',
    text: 'सुनीता देवी बीपी एक सौ तीस बाय नब्बे',
    phase: 'collecting',
    visitType: 'pregnancy',
    askKey: 'bp',
    filledFields: { pregnancyMonths: 7 },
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
  const reply = (over: Record<string, unknown> = {}, fieldOver: Record<string, unknown> = {}) => ({
    parsed_output: {
      intent: 'record_visit',
      confidence: 0.9,
      nextUtterance: 'वज़न कितना था?',
      fields: { ...allNull, bpSystolic: 130, bpDiastolic: 90, ...fieldOver },
      ...over,
    },
    stop_reason: 'end_turn',
    usage: { input_tokens: 300, output_tokens: 60 },
  });
  const fake = (
    parse: AnthropicLike['messages']['parse'],
    retrieve: AnthropicLike['models']['retrieve'] = async (id) => ({ id }),
  ) => {
    const factory = vi.fn((): AnthropicLike => ({
      messages: { parse },
      models: { retrieve },
    }));
    return { factory, adapter: createAnthropicAdapter(factory) };
  };

  it('sends the registry model, a safety-first system prompt, low effort and no sampling parameters', async () => {
    const parse = vi.fn().mockResolvedValue(reply());
    const { adapter, factory } = fake(parse);
    await adapter.turn(req, ctxFor('conv-anthropic'));

    expect(factory).toHaveBeenCalledWith('test-key-123');
    const [params, options] = parse.mock.calls[0] as [
      Record<string, unknown>,
      Record<string, unknown>,
    ];
    expect(params['model']).toBe('claude-haiku-5-5');
    expect(params).not.toHaveProperty('temperature');
    expect(params).not.toHaveProperty('top_p');
    expect(params).not.toHaveProperty('top_k');
    expect(params).not.toHaveProperty('thinking'); // Haiku 5.5 rejects budget_tokens; adaptive is the default
    expect(params['max_tokens']).toBe(2048);
    expect((params['output_config'] as { effort: string }).effort).toBe('low');
    expect((params['output_config'] as { format: unknown }).format).toBeTruthy();
    expect(params['system']).toContain('Never give medical advice');
    expect(params['system']).toContain('Danger is decided elsewhere');
    expect(JSON.parse((params['messages'] as { content: string }[])[0]?.content ?? '')).toEqual(
      req,
    );
    expect(options).toMatchObject({ timeout: 10000, maxRetries: 0 });
  });

  it('takes the model id from the registry, not from code', async () => {
    const parse = vi.fn().mockResolvedValue(reply());
    const { adapter } = fake(parse);
    await adapter.turn(
      req,
      ctxFor('conv-anthropic', { entryOver: { modelId: 'claude-sonnet-5-5' } }),
    );
    expect((parse.mock.calls[0] as [Record<string, unknown>])[0]['model']).toBe(
      'claude-sonnet-5-5',
    );
    await adapter.turn(req, ctxFor('conv-anthropic', { entryOver: { modelId: null } }));
    expect((parse.mock.calls[1] as [Record<string, unknown>])[0]['model']).toBe(
      DEFAULT_CONVERSATION_MODEL,
    );
  });

  it('returns the extracted fields, the utterance, the intent and the token count', async () => {
    const { adapter } = fake(vi.fn().mockResolvedValue(reply()));
    const out = await adapter.turn(req, ctxFor('conv-anthropic'));
    expect(out.response).toEqual({
      extractedFields: { bpSystolic: 130, bpDiastolic: 90 },
      nextUtterance: 'वज़न कितना था?',
      promptId: null,
      intent: 'record_visit',
      confidence: 0.9,
    });
    expect(out.tokens).toBe(360);
  });

  it('drops values the model invents: implausible numbers are removed, not trusted', async () => {
    const { adapter } = fake(
      vi.fn().mockResolvedValue(reply({}, { weightKg: 5400, swelling: true })),
    );
    const out = await adapter.turn(req, ctxFor('conv-anthropic'));
    expect(out.response.extractedFields).toEqual({
      bpSystolic: 130,
      bpDiastolic: 90,
      swelling: true,
    });
  });

  it('turns an empty utterance into "use the stored prompt" and clamps confidence', async () => {
    const { adapter } = fake(
      vi.fn().mockResolvedValue(reply({ nextUtterance: '   ', confidence: 7 })),
    );
    const out = await adapter.turn(req, ctxFor('conv-anthropic'));
    expect(out.response.nextUtterance).toBeNull();
    expect(out.response.confidence).toBe(1);
  });

  it('rejects a runaway utterance instead of speaking it', async () => {
    const { adapter } = fake(vi.fn().mockResolvedValue(reply({ nextUtterance: 'x'.repeat(500) })));
    expect((await adapter.turn(req, ctxFor('conv-anthropic'))).response.nextUtterance).toBeNull();
  });

  it('treats a safety refusal, missing output and malformed output as failures that trigger fallback', async () => {
    const refusal = fake(vi.fn().mockResolvedValue({ ...reply(), stop_reason: 'refusal' }));
    await expect(refusal.adapter.turn(req, ctxFor('conv-anthropic'))).rejects.toMatchObject({
      code: 'refusal',
    });
    const none = fake(vi.fn().mockResolvedValue({ ...reply(), parsed_output: null }));
    await expect(none.adapter.turn(req, ctxFor('conv-anthropic'))).rejects.toMatchObject({
      code: 'invalid_output',
    });
    const bad = fake(
      vi.fn().mockResolvedValue({ ...reply(), parsed_output: { intent: 'make_coffee' } }),
    );
    await expect(bad.adapter.turn(req, ctxFor('conv-anthropic'))).rejects.toMatchObject({
      code: 'invalid_output',
    });
  });

  it.each([
    [401, 'unauthorized', false],
    [403, 'unauthorized', false],
    [400, 'bad_request', false],
    [429, 'http_429', true],
    [529, 'http_529', true],
  ])('maps API status %i to %s', async (status, code, retryable) => {
    const { adapter } = fake(
      vi.fn().mockRejectedValue(Object.assign(new Error('provider text'), { status })),
    );
    const err = await adapter
      .turn(req, ctxFor('conv-anthropic'))
      .catch((e: unknown) => e as AdapterError);
    expect(err).toMatchObject({ code, retryable });
    expect((err as AdapterError).message).not.toContain('provider text');
  });

  it('reports a timeout when the signal was aborted, and a network error otherwise', async () => {
    const controller = new AbortController();
    controller.abort();
    const { adapter } = fake(vi.fn().mockRejectedValue(new Error('abort')));
    await expect(
      adapter.turn(req, ctxFor('conv-anthropic', { signal: controller.signal })),
    ).rejects.toMatchObject({ code: 'timeout' });
    await expect(adapter.turn(req, ctxFor('conv-anthropic'))).rejects.toMatchObject({
      code: 'network',
    });
  });

  it('refuses to run without a key, without creating a client', async () => {
    const { adapter, factory } = fake(vi.fn());
    await expect(
      adapter.turn(req, ctxFor('conv-anthropic', { apiKey: undefined })),
    ).rejects.toMatchObject({ code: 'no_key' });
    expect(factory).not.toHaveBeenCalled();
  });

  it('health check asks the Models API for the configured model', async () => {
    const retrieve = vi.fn().mockResolvedValue({ id: 'claude-haiku-5-5' });
    const { adapter } = fake(vi.fn(), retrieve);
    expect(await adapter.check?.(ctxFor('conv-anthropic'))).toEqual({
      ok: true,
      detail: 'Model claude-haiku-5-5 is available.',
    });
    expect(retrieve).toHaveBeenCalledWith('claude-haiku-5-5');
    const failing = fake(
      vi.fn(),
      vi.fn().mockRejectedValue(Object.assign(new Error('x'), { status: 404 })),
    );
    expect(await failing.adapter.check?.(ctxFor('conv-anthropic'))).toEqual({
      ok: false,
      detail: 'Check failed: http_404.',
    });
  });
});

describe('rules adapter (conv-rules)', () => {
  it('always answers, with no key and no network', async () => {
    const out = await rulesAdapter.turn(
      {
        language: 'hi',
        text: 'वज़न 54',
        phase: 'collecting',
        visitType: 'pregnancy',
        askKey: 'weightKg',
        filledFields: {},
        missingFields: ['weightKg'],
        shortPrompts: false,
      },
      ctxFor('conv-rules', { apiKey: undefined }),
    );
    expect(out.response.extractedFields).toEqual({ weightKg: 54 });
    expect(await rulesAdapter.check?.(ctxFor('conv-rules'))).toMatchObject({ ok: true });
  });
});
