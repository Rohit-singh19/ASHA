import { describe, expect, it, vi } from 'vitest';
import { ApiClient } from '@asha/api-client';
import type { ApiError } from '@asha/api-client';
import { DEFAULT_SETTINGS } from '@asha/domain';
import { DEFAULT_VAD_CONFIG, SEED_REGISTRY } from '@asha/voice-core';
import type { AudioPackStore, SpeakItem, SynthesisLike, UtteranceLike } from '@asha/voice-core';
import { BrowserTts } from '@asha/voice-core';
import { vadConfigFrom } from '../features/asha/boot';
import { vadOptions } from './listener';
import { ManifestAudioStore, VoiceSpeaker } from './speaker';
import { DEFAULT_POLICY, bytesToBase64, chooseSttPath } from './stt';
import type { PathInput, PolicySnapshot } from './stt';

const base: PathInput = {
  policy: DEFAULT_POLICY,
  language: 'hi',
  network: 'good',
  intent: 'visit',
  webSpeechSupported: true,
};
const withKeys = (over: Partial<PolicySnapshot> = {}): PolicySnapshot => ({
  ...DEFAULT_POLICY,
  registry: SEED_REGISTRY.map((m) => (m.id === 'stt-wispr' ? { ...m, keySet: true } : m)),
  ...over,
});

describe('choosing how to hear her (same routing policy as the server)', () => {
  it('uses the browser recogniser with no keys and no setup', () => {
    expect(chooseSttPath(base)).toMatchObject({ kind: 'webspeech' });
  });
  it('says there is no speech option when the phone has no recogniser and no server model is allowed', () => {
    expect(chooseSttPath({ ...base, webSpeechSupported: false })).toMatchObject({ kind: 'none' });
  });
  it('sends a recording to the server when Best accuracy is on and the Wispr key is set', () => {
    const r = chooseSttPath({ ...base, policy: withKeys({ preset: 'best_accuracy' }) });
    expect(r).toMatchObject({ kind: 'server', modelId: 'stt-wispr' });
  });
  it('falls back to the browser recogniser when the preferred server model is unusable', () => {
    const policy = withKeys({ preset: 'best_accuracy', state: { openCircuits: ['stt-wispr'] } });
    expect(chooseSttPath({ ...base, policy })).toMatchObject({ kind: 'webspeech' });
  });
  it('escalates to the server only when the last attempt was unsure', () => {
    const policy = withKeys();
    expect(chooseSttPath({ ...base, policy, previousConfidence: 0.9 }).kind).toBe('webspeech');
    expect(chooseSttPath({ ...base, policy, previousConfidence: 0.3 }).kind).toBe('server');
  });
  it('under Privacy first never picks a model that sends data out, and says so', () => {
    const r = chooseSttPath({ ...base, policy: withKeys({ preset: 'privacy_first' }) });
    expect(r.kind).toBe('none');
    expect(r.reason).toContain('tap or text input');
  });
  it('with no network, will not choose anything that needs one', () => {
    expect(chooseSttPath({ ...base, network: 'none' }).kind).toBe('none');
  });
  it('respects the district setting', () => {
    const policy = withKeys({ preset: 'best_accuracy', districtAllowsCloud: false });
    expect(chooseSttPath({ ...base, policy }).kind).toBe('none');
  });
});

describe('voice activity detection settings', () => {
  it('maps the admin settings onto the Silero options', () => {
    const o = vadOptions({ ...DEFAULT_VAD_CONFIG, speechThreshold: 0.6, endSilenceMs: 2000 });
    expect(o).toMatchObject({
      positiveSpeechThreshold: 0.6,
      redemptionMs: 2000,
      preSpeechPadMs: 300,
      minSpeechMs: 250,
      submitUserSpeechOnPause: true,
    });
    expect(o.negativeSpeechThreshold).toBeCloseTo(0.45); // 0.15 below, as Silero's authors set it
  });
  it('never lets the "not speech" threshold go to zero', () => {
    expect(
      vadOptions({ ...DEFAULT_VAD_CONFIG, speechThreshold: 0.1 }).negativeSpeechThreshold,
    ).toBeGreaterThan(0);
  });
  it('reads the remote settings (longer silence for people who pause to think)', () => {
    const s = {
      ...DEFAULT_SETTINGS,
      voice: { ...DEFAULT_SETTINGS.voice, endSilenceMs: 3000, maxTurnMs: 30000 },
    };
    expect(vadConfigFrom(s)).toMatchObject({
      endSilenceMs: 3000,
      maxTurnMs: 30000,
      preSpeechPadMs: 300,
    });
  });
});

describe('base64 for audio uploads', () => {
  it('matches Buffer for small and very large inputs (no call-stack overflow)', () => {
    const small = new Uint8Array([1, 2, 3, 250, 251, 252]);
    expect(bytesToBase64(small)).toBe(Buffer.from(small).toString('base64'));
    const big = new Uint8Array(1_000_000).map((_, i) => i % 251);
    expect(bytesToBase64(big)).toBe(Buffer.from(big).toString('base64'));
  });
});

describe('speaker', () => {
  const synth = (voices: string[]) => {
    const spoken: UtteranceLike[] = [];
    const s: SynthesisLike = {
      getVoices: () => voices.map((lang) => ({ lang })),
      speak: (u) => {
        spoken.push(u);
        void Promise.resolve().then(() => u.onend?.());
      },
      cancel: vi.fn(),
    };
    return { s, spoken };
  };
  const mk = (voices: string[], packed: Record<string, string> = {}) => {
    const { s, spoken } = synth(voices);
    const store: AudioPackStore = { get: async (id, lang) => packed[`${lang}:${id}`] ?? null };
    const played: string[] = [];
    const player = { play: async (src: string) => void played.push(src), stop: vi.fn() };
    const utter = (text: string): UtteranceLike => ({
      lang: '',
      rate: 1,
      text,
      voice: null,
      onend: null,
      onerror: null,
    });
    const speaker = new VoiceSpeaker(store, player, new BrowserTts(s, utter));
    return { speaker, spoken, played, s };
  };
  const o = { lang: 'hi', rate: 1, short: false, quiet: false };

  it('captions every line and speaks it with the browser voice', async () => {
    const t = mk(['hi-IN']);
    const r = await t.speaker.speak([{ promptId: 'saved' }], o);
    expect(r).toMatchObject({ captions: ['लिख लिया।'], spoken: true, noVoice: false });
    expect(t.spoken).toHaveLength(1);
  });
  it('prefers a recorded prompt, but never for text with names or numbers in it', async () => {
    const t = mk(['hi-IN'], {
      'hi:saved': '/audio/hi/saved.mp3',
      'hi:ask_weightKg': '/audio/hi/ask_weightKg.mp3',
    });
    await t.speaker.speak(
      [{ promptId: 'saved' }, { promptId: 'ask_weightKg', vars: { name: 'गीता' } }],
      o,
    );
    expect(t.played).toEqual(['/audio/hi/saved.mp3']); // the one with a name goes to the browser voice
    expect(t.spoken.map((u) => u.text)).toEqual(['गीता का वज़न कितना था?']);
  });
  it('reports no voice for the language, so the screen can show the text instead', async () => {
    const t = mk(['en-US']);
    const r = await t.speaker.speak([{ promptId: 'saved' }], o);
    expect(r).toMatchObject({ captions: ['लिख लिया।'], spoken: false, noVoice: true });
  });
  it('in quiet mode shows private lines but does not say them aloud', async () => {
    const t = mk(['hi-IN']);
    const items: SpeakItem[] = [
      {
        promptId: 'confirm_readback',
        vars: { name: 'गीता', summary: '7 महीने, बीपी 150 बाय 100' },
        sensitive: true,
      },
      { promptId: 'saved' },
    ];
    const r = await t.speaker.speak(items, { ...o, quiet: true });
    expect(r.captions[0]).toContain('बीपी 150 बाय 100');
    expect(t.spoken.map((u) => u.text)).toEqual(['लिख लिया।']);
  });
  it('uses the short text for experienced users and the requested rate', async () => {
    const t = mk(['hi-IN']);
    await t.speaker.speak([{ promptId: 'ask_weightKg', vars: { name: 'गीता' } }], {
      ...o,
      short: true,
      rate: 0.7,
    });
    expect(t.spoken[0]).toMatchObject({ text: 'वज़न कितना था?', rate: 0.7 });
  });
  it('stop() cancels speech and abandons the rest of the lines (barge-in)', async () => {
    const t = mk(['hi-IN']);
    const p = t.speaker.speak(
      [{ promptId: 'saved' }, { promptId: 'saved' }, { promptId: 'saved' }],
      o,
    );
    t.speaker.stop();
    await p;
    expect(t.s.cancel).toHaveBeenCalled();
    expect(t.spoken.length).toBeLessThan(3);
  });
});

describe('prompt recording manifest', () => {
  it('only offers recordings the manifest lists, and asks the network once', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ packs: { hi: ['saved'] } })));
    const store = new ManifestAudioStore(fetchMock as unknown as typeof fetch);
    expect(await store.get('saved', 'hi')).toBe('/audio/hi/saved.mp3');
    expect(await store.get('other', 'hi')).toBeNull();
    expect(await store.get('saved', 'mr')).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('treats a missing or broken manifest as "no recordings", never an error', async () => {
    expect(
      await new ManifestAudioStore(
        (async () => new Response('x', { status: 404 })) as unknown as typeof fetch,
      ).get('saved', 'hi'),
    ).toBeNull();
    expect(
      await new ManifestAudioStore((async () => {
        throw new Error('offline');
      }) as unknown as typeof fetch).get('saved', 'hi'),
    ).toBeNull();
  });
});

describe('API client', () => {
  const client = (fetchImpl: typeof fetch, token: string | null = 't0k') => {
    const onUnauthorized = vi.fn();
    return {
      api: new ApiClient({ fetch: fetchImpl, getToken: () => token, onUnauthorized }),
      onUnauthorized,
    };
  };
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

  it('sends the token and JSON, and returns the parsed reply', async () => {
    const f = vi.fn(async () => json(200, { dueList: [] }));
    const { api } = client(f as unknown as typeof fetch);
    expect(await api.dueList('a1')).toEqual({ dueList: [] });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/ashas/a1/due-list');
    expect(init.headers).toEqual({ authorization: 'Bearer t0k' });
  });
  it('turns a network failure into a retryable error', async () => {
    const { api } = client((async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch);
    const e = await api.me().catch((x: unknown) => x as ApiError);
    expect(e).toMatchObject({ code: 'NETWORK', network: true, status: 0 });
  });
  it('reads the server error shape and signals a sign-out on 401', async () => {
    const { api, onUnauthorized } = client((async () =>
      json(401, {
        error: { code: 'UNAUTHORIZED', message: 'Please sign in.' },
      })) as unknown as typeof fetch);
    const e = await api.me().catch((x: unknown) => x as ApiError);
    expect(e).toMatchObject({
      status: 401,
      code: 'UNAUTHORIZED',
      message: 'Please sign in.',
      network: false,
    });
    expect(onUnauthorized).toHaveBeenCalled();
  });
  it('treats a gateway error as transient (the server is restarting), but a 400 as final', async () => {
    const gw = client((async () => json(502, {})) as unknown as typeof fetch).api;
    expect(await gw.me().catch((x: unknown) => x as ApiError)).toMatchObject({ network: true });
    const bad = client((async () =>
      json(400, { error: { code: 'BAD_REQUEST', message: 'x' } })) as unknown as typeof fetch).api;
    expect(await bad.me().catch((x: unknown) => x as ApiError)).toMatchObject({ network: false });
  });
  it('handles an empty 204 reply and a body-less error page', async () => {
    const { api } = client(
      (async () => new Response(null, { status: 204 })) as unknown as typeof fetch,
    );
    expect(await api.logout()).toBeUndefined();
    const html = client(
      (async () => new Response('<html>oops</html>', { status: 500 })) as unknown as typeof fetch,
    ).api;
    expect(await html.me().catch((x: unknown) => x as ApiError)).toMatchObject({
      status: 500,
      code: 'HTTP_500',
    });
  });
});
