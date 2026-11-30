import { describe, expect, it, vi } from 'vitest';
import { floatToWav, inspectWav } from '../audio';
import {
  ConversationRequest,
  ConversationResponse,
  dangerFor,
  rulesTurn,
  sanitizeFields,
} from '../conversation';
import {
  AudioPackTts,
  BrowserTts,
  BrowserWebSpeechStt,
  NoRecordingError,
  NoVoiceError,
  SpeechUnavailableError,
  bcp47,
  speakWithChain,
} from './browser';
import type {
  AudioPackStore,
  AudioPlayerLike,
  RecognitionLike,
  SynthesisLike,
  UtteranceLike,
  VoiceLike,
} from './browser';

class FakeRecognition implements RecognitionLike {
  lang = '';
  continuous = true;
  interimResults = true;
  maxAlternatives = 0;
  onresult: RecognitionLike['onresult'] = null;
  onerror: RecognitionLike['onerror'] = null;
  onend: RecognitionLike['onend'] = null;
  started = false;
  constructor(private script: (r: FakeRecognition) => void) {}
  start() {
    this.started = true;
    void Promise.resolve().then(() => this.script(this));
  }
  stop() {}
  abort() {}
}

describe('BrowserWebSpeechStt (stt-browser-webspeech)', () => {
  it('maps our language codes to browser tags', () => {
    expect(bcp47('hi')).toBe('hi-IN');
    expect(bcp47('pa')).toBe('pa-guru-IN');
    expect(bcp47('xx')).toBe('xx');
  });

  it('returns the final transcript and confidence, with the right language settings', async () => {
    const rec = new FakeRecognition((r) => {
      r.onresult?.({
        results: [
          { 0: { transcript: ' सुनीता देवी बीपी 130/90 ', confidence: 0.91 }, isFinal: true },
        ],
      });
      r.onend?.();
    });
    const stt = new BrowserWebSpeechStt(() => rec);
    const out = await stt.listen({ language: 'hi' });
    expect(out).toEqual({ text: 'सुनीता देवी बीपी 130/90', confidence: 0.91, language: 'hi' });
    expect([rec.lang, rec.continuous, rec.interimResults, rec.maxAlternatives]).toEqual([
      'hi-IN',
      false,
      false,
      1,
    ]);
  });

  it('treats no speech as an empty result, not an error', async () => {
    const stt = new BrowserWebSpeechStt(
      () =>
        new FakeRecognition((r) => {
          r.onerror?.({ error: 'no-speech' });
          r.onend?.();
        }),
    );
    expect((await stt.listen({ language: 'hi' })).text).toBe('');
  });

  it.each([
    ['not-allowed', 'not-allowed'],
    ['service-not-allowed', 'not-allowed'],
    ['network', 'network'],
    ['audio-capture', 'other'],
  ] as const)('reports %s as %s', async (error, reason) => {
    const stt = new BrowserWebSpeechStt(
      () =>
        new FakeRecognition((r) => {
          r.onerror?.({ error });
          r.onend?.();
        }),
    );
    await expect(stt.listen({ language: 'hi' })).rejects.toMatchObject({ reason });
  });

  it('says clearly when the phone has no speech recognition', async () => {
    const stt = new BrowserWebSpeechStt(() => null);
    expect(stt.isSupported()).toBe(false);
    await expect(stt.listen({ language: 'hi' })).rejects.toBeInstanceOf(SpeechUnavailableError);
  });
});

class FakeSynth implements SynthesisLike {
  spoken: UtteranceLike[] = [];
  cancelled = 0;
  constructor(
    private voices: VoiceLike[],
    private outcome: 'end' | { error: string } = 'end',
  ) {}
  getVoices() {
    return this.voices;
  }
  speak(u: UtteranceLike) {
    this.spoken.push(u);
    void Promise.resolve().then(() =>
      this.outcome === 'end' ? u.onend?.() : u.onerror?.(this.outcome),
    );
  }
  cancel() {
    this.cancelled++;
  }
}
const utter = (text: string): UtteranceLike => ({
  lang: '',
  rate: 1,
  text,
  voice: null,
  onend: null,
  onerror: null,
});

describe('BrowserTts (tts-browser)', () => {
  it('speaks with the voice for the language at the requested rate', async () => {
    const synth = new FakeSynth([{ lang: 'en-US' }, { lang: 'hi-IN' }]);
    const tts = new BrowserTts(synth, utter);
    expect(tts.canSpeak('hi')).toBe(true);
    await tts.speak('नमस्ते', { language: 'hi', rate: 0.8 });
    expect(synth.spoken[0]).toMatchObject({ text: 'नमस्ते', lang: 'hi-IN', rate: 0.8 });
  });
  it('falls back to any voice of the same language family', async () => {
    const tts = new BrowserTts(new FakeSynth([{ lang: 'mr' }]), utter);
    expect(tts.canSpeak('mr')).toBe(true);
  });
  it('reports no voice so the UI can show large text instead', async () => {
    const tts = new BrowserTts(new FakeSynth([{ lang: 'en-US' }]), utter);
    expect(tts.canSpeak('hi')).toBe(false);
    await expect(tts.speak('x', { language: 'hi', rate: 1 })).rejects.toBeInstanceOf(NoVoiceError);
  });
  it('treats a barge-in cancel as success and a real failure as failure', async () => {
    const cancelled = new BrowserTts(
      new FakeSynth([{ lang: 'hi-IN' }], { error: 'interrupted' }),
      utter,
    );
    await expect(cancelled.speak('x', { language: 'hi', rate: 1 })).resolves.toBeUndefined();
    const broken = new BrowserTts(
      new FakeSynth([{ lang: 'hi-IN' }], { error: 'synthesis-failed' }),
      utter,
    );
    await expect(broken.speak('x', { language: 'hi', rate: 1 })).rejects.toThrow(
      'synthesis-failed',
    );
  });
  it('stops instantly on barge-in', () => {
    const synth = new FakeSynth([]);
    new BrowserTts(synth, utter).stop();
    expect(synth.cancelled).toBe(1);
  });
});

describe('AudioPackTts (tts-audio-pack) and the TTS chain', () => {
  const player = (): AudioPlayerLike & { played: [string, number][]; stopped: number } => ({
    played: [],
    stopped: 0,
    async play(src, rate) {
      this.played.push([src, rate]);
    },
    stop() {
      this.stopped++;
    },
  });
  const store = (known: Record<string, string>): AudioPackStore => ({
    async get(id, lang) {
      return known[`${lang}:${id}`] ?? null;
    },
  });

  it('plays the recording for a fixed prompt', async () => {
    const p = player();
    const tts = new AudioPackTts(store({ 'hi:saved': '/audio/hi/saved.mp3' }), p);
    await tts.speak('लिख लिया।', { language: 'hi', rate: 1.1, promptId: 'saved' });
    expect(p.played).toEqual([['/audio/hi/saved.mp3', 1.1]]);
  });
  it('throws NoRecordingError for dynamic text or an unrecorded prompt', async () => {
    const tts = new AudioPackTts(store({}), player());
    await expect(tts.speak('x', { language: 'hi', rate: 1 })).rejects.toBeInstanceOf(
      NoRecordingError,
    );
    await expect(
      tts.speak('x', { language: 'hi', rate: 1, promptId: 'saved' }),
    ).rejects.toBeInstanceOf(NoRecordingError);
  });
  it('stops the player on barge-in', () => {
    const p = player();
    new AudioPackTts(store({}), p).stop();
    expect(p.stopped).toBe(1);
  });
  it('speaks with the audio pack when it has the prompt, otherwise falls back to the browser voice', async () => {
    const pack = new AudioPackTts(store({ 'hi:saved': '/a.mp3' }), player());
    const synth = new FakeSynth([{ lang: 'hi-IN' }]);
    const browser = new BrowserTts(synth, utter);
    expect(
      await speakWithChain([pack, browser], 'लिख लिया।', {
        language: 'hi',
        rate: 1,
        promptId: 'saved',
      }),
    ).toBe('tts-audio-pack');
    expect(await speakWithChain([pack, browser], 'गीता का वज़न', { language: 'hi', rate: 1 })).toBe(
      'tts-browser',
    );
    expect(synth.spoken).toHaveLength(1);
  });
  it('returns null when nothing can speak (the UI shows large text)', async () => {
    const pack = new AudioPackTts(store({}), player());
    const browser = new BrowserTts(new FakeSynth([]), utter);
    expect(await speakWithChain([pack, browser], 'x', { language: 'hi', rate: 1 })).toBeNull();
  });
});

describe('WAV helpers', () => {
  it('round-trips a 16 kHz mono WAV', () => {
    const wav = floatToWav(new Float32Array(16_000).fill(0.5));
    const check = inspectWav(wav);
    expect(check.ok).toBe(true);
    if (check.ok)
      expect(check.info).toMatchObject({
        seconds: 1,
        sampleRate: 16000,
        channels: 1,
        bitsPerSample: 16,
      });
  });
  it('clips out-of-range samples instead of wrapping', () => {
    const wav = floatToWav(new Float32Array([2, -2]));
    const v = new DataView(wav.buffer);
    expect(v.getInt16(44, true)).toBe(0x7fff);
    expect(v.getInt16(46, true)).toBe(-0x8000);
  });
  it.each([
    ['not a WAV', new Uint8Array(100)],
    ['too short', new Uint8Array(10)],
  ])('rejects %s', (_n, bytes) => {
    expect(inspectWav(bytes).ok).toBe(false);
  });
  it('rejects wrong sample rate, channels, bit depth and over-long audio', () => {
    const base = floatToWav(new Float32Array(1600));
    const patch = (offset: number, size: 2 | 4, value: number) => {
      const c = base.slice();
      const v = new DataView(c.buffer);
      if (size === 2) v.setUint16(offset, value, true);
      else v.setUint32(offset, value, true);
      return c;
    };
    expect(inspectWav(patch(24, 4, 44100))).toMatchObject({
      ok: false,
      reason: 'The audio must be 16 kHz.',
    });
    expect(inspectWav(patch(22, 2, 2))).toMatchObject({
      ok: false,
      reason: 'The audio must be mono.',
    });
    expect(inspectWav(patch(34, 2, 8))).toMatchObject({
      ok: false,
      reason: 'The audio must be 16-bit PCM.',
    });
    expect(inspectWav(floatToWav(new Float32Array(16_000 * 3)), 2).ok).toBe(false);
    expect(inspectWav(floatToWav(new Float32Array(0))).ok).toBe(false);
  });
});

describe('conversation contract and the keyless rules turn', () => {
  const req = (over: Partial<ConversationRequest> = {}): ConversationRequest => ({
    language: 'hi',
    text: 'बीपी 150 बाय 100',
    phase: 'collecting',
    visitType: 'pregnancy',
    askKey: 'bp',
    filledFields: { pregnancyMonths: 7 },
    missingFields: ['bp', 'weightKg'],
    shortPrompts: false,
    ...over,
  });

  it('extracts fields and names the next stored prompt, with a valid response', () => {
    const r = rulesTurn(req());
    expect(r.extractedFields).toEqual({ bpSystolic: 150, bpDiastolic: 100 });
    expect(r.promptId).toBe('ask_weightKg');
    expect(r.nextUtterance).toBeNull();
    expect(ConversationResponse.safeParse(r).success).toBe(true);
  });
  it('asks for the read-back when nothing is missing, and for a name when there is no visit yet', () => {
    expect(rulesTurn(req({ filledFields: { pregnancyMonths: 7, weightKg: 54 } })).promptId).toBe(
      'confirm_readback',
    );
    expect(rulesTurn(req({ visitType: null, text: 'हेलो', filledFields: {} })).promptId).toBe(
      'ask_who',
    );
  });
  it('reports zero confidence when it understood nothing', () => {
    expect(rulesTurn(req({ text: 'xyz qrs', askKey: null })).confidence).toBe(0);
  });
  it('detects intents too', () => {
    expect(rulesTurn(req({ text: 'इमरजेंसी', askKey: null })).intent).toBe('emergency');
  });
  it('drops fields a model invents: unknown keys, wrong kinds, implausible values', () => {
    expect(
      sanitizeFields('pregnancy', {
        weightKg: 54,
        shoeSize: 6,
        swelling: 'yes',
        bpSystolic: 9000,
        fits: false,
      }),
    ).toEqual({ weightKg: 54, fits: false });
  });
  it('decides danger from the merged fields, not from anything the model said', () => {
    const r = { ...rulesTurn(req()), extractedFields: { bpSystolic: 150, bpDiastolic: 100 } };
    expect(dangerFor(req(), r).map((d) => d.code)).toEqual(['high_bp']);
  });
  it('rejects an oversized or malformed request', () => {
    expect(ConversationRequest.safeParse(req({ text: 'x'.repeat(2000) })).success).toBe(false);
    expect(ConversationRequest.safeParse({ language: 'hi' }).success).toBe(false);
  });
  it('calls the real speech objects through the injected factory only', () => {
    const create = vi.fn(() => null);
    new BrowserWebSpeechStt(create).isSupported();
    expect(create).toHaveBeenCalledTimes(1);
  });
});
