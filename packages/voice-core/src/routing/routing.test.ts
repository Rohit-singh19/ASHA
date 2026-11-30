import { describe, expect, it } from 'vitest';
import { RoutingRule } from '@asha/domain';
import type { ModelRegistryEntry, Preset } from '@asha/domain';
import { decideRoute, splitBucket } from './engine';
import type { RoutingRequest } from './engine';
import { SEED_REGISTRY, SEED_RULES } from './seed';

/** Seed registry with some models switched on, as an operator would after deployment. */
function registry(over: Record<string, Partial<ModelRegistryEntry>> = {}): ModelRegistryEntry[] {
  return SEED_REGISTRY.map((m) => ({ ...m, ...(over[m.id] ?? {}) }));
}
const selfHosted = {
  'stt-indicconformer': { enabled: true, health: 'healthy' as const, recentLatencyMs: 900 },
  'stt-whispercpp-server': { enabled: true, health: 'healthy' as const, recentLatencyMs: 700 },
  'conv-ollama': { enabled: true, health: 'healthy' as const },
};
const cloudKeys = {
  'stt-wispr': { keySet: true, health: 'healthy' as const, recentLatencyMs: 400 },
  'conv-anthropic': { keySet: true, health: 'healthy' as const },
};

const req = (over: Partial<RoutingRequest> = {}): RoutingRequest => ({
  capability: 'stt',
  intent: 'visit',
  language: 'hi',
  network: 'good',
  containsHealthData: true,
  districtAllowsCloud: true,
  preset: 'cost_saver',
  ...over,
});

describe('keyless defaults (nothing configured)', () => {
  it('uses browser speech for STT with no keys', () => {
    const d = decideRoute(req(), SEED_RULES, registry());
    expect(d.primary).toBe('stt-browser-webspeech');
    expect(d.reason).toContain('Browser speech');
  });
  it('uses the rules engine for conversation', () => {
    expect(decideRoute(req({ capability: 'conversation' }), SEED_RULES, registry()).primary).toBe(
      'conv-rules',
    );
  });
  it('uses the audio pack, then browser voice, for TTS', () => {
    const d = decideRoute(req({ capability: 'tts' }), SEED_RULES, registry());
    expect([d.primary, ...d.fallbacks]).toEqual(['tts-audio-pack', 'tts-browser']);
  });
  it('reports cloud models as "key not set" instead of using them', () => {
    const d = decideRoute(req({ preset: 'best_accuracy' }), SEED_RULES, registry());
    expect(d.primary).toBe('stt-browser-webspeech');
    expect(d.rejected).toContainEqual({ modelId: 'stt-wispr', why: 'key not set' });
  });
});

describe('presets', () => {
  it('Cost saver prefers self-hosted over cloud', () => {
    const d = decideRoute(req(), SEED_RULES, registry(selfHosted));
    // Regional speech on our own whisper.cpp server comes first; IndicConformer is its fallback.
    expect(d.primary).toBe('stt-whispercpp-server');
    expect(d.fallbacks).toContain('stt-indicconformer');
    expect(d.reason).toContain('Cost saver');
  });
  it('Cost saver escalates to cloud on low confidence', () => {
    const d = decideRoute(
      req({ previousConfidence: 0.4 }),
      SEED_RULES,
      registry({ ...selfHosted, ...cloudKeys }),
    );
    expect(d.primary).toBe('stt-wispr');
  });
  it('Cost saver does not escalate when confidence was fine', () => {
    const d = decideRoute(
      req({ previousConfidence: 0.9 }),
      SEED_RULES,
      registry({ ...selfHosted, ...cloudKeys }),
    );
    expect(d.primary).toBe('stt-whispercpp-server');
  });
  it('Best accuracy puts Wispr first when its key is set', () => {
    const d = decideRoute(
      req({ preset: 'best_accuracy' }),
      SEED_RULES,
      registry({ ...selfHosted, ...cloudKeys }),
    );
    expect(d.primary).toBe('stt-wispr');
    expect(d.fallbacks[0]).toBe('stt-indicconformer');
  });
  it('Best accuracy puts Claude first for conversation', () => {
    const d = decideRoute(
      req({ preset: 'best_accuracy', capability: 'conversation' }),
      SEED_RULES,
      registry(cloudKeys),
    );
    expect(d.primary).toBe('conv-anthropic');
    expect(d.fallbacks).toContain('conv-rules');
  });
  it('Privacy first never picks a model that sends data out', () => {
    const d = decideRoute(
      req({ preset: 'privacy_first' }),
      SEED_RULES,
      registry({ ...selfHosted, ...cloudKeys }),
    );
    expect(d.primary).toBe('stt-whispercpp-server');
    expect([d.primary, ...d.fallbacks]).not.toContain('stt-wispr');
    expect([d.primary, ...d.fallbacks]).not.toContain('stt-browser-webspeech');
  });
  it('Privacy first with nothing on our infrastructure says to use tap or text input', () => {
    const d = decideRoute(req({ preset: 'privacy_first' }), SEED_RULES, registry());
    expect(d.primary).toBeNull();
    expect(d.reason).toContain('tap or text input');
    expect(d.rejected.some((r) => r.why.includes('Privacy first'))).toBe(true);
  });
  it('Privacy first uses the local LLM, and the rules engine if it is down', () => {
    const ok = decideRoute(
      req({ preset: 'privacy_first', capability: 'conversation' }),
      SEED_RULES,
      registry(selfHosted),
    );
    expect(ok.primary).toBe('conv-ollama');
    const down = decideRoute(
      req({ preset: 'privacy_first', capability: 'conversation' }),
      SEED_RULES,
      registry(),
    );
    expect(down.primary).toBe('conv-rules');
  });
  it('Low network prefers on-device speech', () => {
    const r = registry({ 'stt-whispercpp-wasm': { enabled: true } });
    const d = decideRoute(req({ preset: 'low_network', network: 'poor' }), SEED_RULES, r);
    expect(d.primary).toBe('stt-whispercpp-wasm');
  });
});

describe('network', () => {
  it('with no network, only models that work offline are considered', () => {
    const d = decideRoute(
      req({ network: 'none', preset: 'best_accuracy' }),
      SEED_RULES,
      registry({ ...selfHosted, ...cloudKeys }),
    );
    expect(d.primary).toBeNull(); // webspeech needs network; wasm pack not enabled
    expect(d.rejected).toContainEqual({ modelId: 'stt-wispr', why: 'needs network' });
  });
  it('with no network, conversation and TTS still work (rules, audio pack)', () => {
    expect(
      decideRoute(req({ network: 'none', capability: 'conversation' }), SEED_RULES, registry())
        .primary,
    ).toBe('conv-rules');
    expect(
      decideRoute(req({ network: 'none', capability: 'tts' }), SEED_RULES, registry()).primary,
    ).toBe('tts-audio-pack');
  });
  it('with no network, the on-device speech pack is used when enabled', () => {
    const d = decideRoute(
      req({ network: 'none' }),
      SEED_RULES,
      registry({ 'stt-whispercpp-wasm': { enabled: true } }),
    );
    expect(d.primary).toBe('stt-whispercpp-wasm');
  });
});

describe('privacy and data residency', () => {
  it('blocks cloud models for health data when the district does not allow it', () => {
    const d = decideRoute(
      req({ preset: 'best_accuracy', districtAllowsCloud: false }),
      SEED_RULES,
      registry({ ...selfHosted, ...cloudKeys }),
    );
    expect(d.primary).toBe('stt-indicconformer');
    expect(d.rejected).toContainEqual({
      modelId: 'stt-wispr',
      why: 'district does not allow data to leave our infrastructure',
    });
  });
  it('allows cloud for requests without health data even if the district blocks health data', () => {
    const d = decideRoute(
      req({ preset: 'best_accuracy', districtAllowsCloud: false, containsHealthData: false }),
      SEED_RULES,
      registry(cloudKeys),
    );
    expect(d.primary).toBe('stt-wispr');
  });
});

describe('health, circuits and budgets', () => {
  it('skips an unhealthy provider and uses the next in the chain', () => {
    const r = registry({
      ...selfHosted,
      'stt-indicconformer': { ...selfHosted['stt-indicconformer'], health: 'down' },
    });
    const d = decideRoute(req(), SEED_RULES, r);
    expect(d.primary).toBe('stt-whispercpp-server');
    expect(d.rejected).toContainEqual({ modelId: 'stt-indicconformer', why: 'unhealthy' });
  });
  it('skips a provider whose circuit breaker is open', () => {
    const d = decideRoute(req(), SEED_RULES, registry(selfHosted), {
      openCircuits: ['stt-indicconformer'],
    });
    expect(d.primary).toBe('stt-whispercpp-server');
  });
  it('skips a provider that has used up its daily budget', () => {
    const d = decideRoute(
      req({ preset: 'best_accuracy' }),
      SEED_RULES,
      registry({ ...selfHosted, ...cloudKeys }),
      {
        budgets: { 'stt-wispr': { capPerDay: 10, spentToday: 10 } },
      },
    );
    expect(d.primary).toBe('stt-indicconformer');
    expect(d.rejected).toContainEqual({ modelId: 'stt-wispr', why: 'budget used up' });
  });
  it('still uses a provider that is under budget', () => {
    const d = decideRoute(
      req({ preset: 'best_accuracy' }),
      SEED_RULES,
      registry({ ...selfHosted, ...cloudKeys }),
      {
        budgets: { 'stt-wispr': { capPerDay: 10, spentToday: 9.99 } },
      },
    );
    expect(d.primary).toBe('stt-wispr');
  });
  it('treats a degraded provider as usable', () => {
    const d = decideRoute(
      req({ preset: 'best_accuracy' }),
      SEED_RULES,
      registry({ 'stt-wispr': { keySet: true, health: 'degraded' } }),
    );
    expect(d.primary).toBe('stt-wispr');
  });
  it('ends every chain with a keyless option so the app still works', () => {
    const d = decideRoute(
      req({ preset: 'best_accuracy', capability: 'conversation' }),
      SEED_RULES,
      registry(cloudKeys),
    );
    expect(d.fallbacks[d.fallbacks.length - 1]).toBe('conv-rules');
  });
  it('does not support a language the model lacks', () => {
    const d = decideRoute(req({ language: 'or' }), SEED_RULES, registry());
    expect(d.rejected).toContainEqual({ modelId: 'stt-browser-webspeech', why: 'no or support' });
  });
});

describe('emergencies', () => {
  it('ignore the preset and use the fastest healthy model', () => {
    const d = decideRoute(
      req({ intent: 'emergency', preset: 'privacy_first' }),
      SEED_RULES,
      registry({ ...selfHosted, ...cloudKeys }),
    );
    expect(d.primary).toBe('stt-wispr'); // 400ms beats 700ms and 900ms
    expect(d.reason).toContain('emergency');
  });
  it('still skip unhealthy models', () => {
    const d = decideRoute(
      req({ intent: 'emergency' }),
      SEED_RULES,
      registry({ ...selfHosted, ...cloudKeys, 'stt-wispr': { keySet: true, health: 'down' } }),
    );
    expect(d.primary).toBe('stt-whispercpp-server');
  });
  it('still respect the district data-residency setting', () => {
    const d = decideRoute(
      req({ intent: 'emergency', districtAllowsCloud: false }),
      SEED_RULES,
      registry({ ...selfHosted, ...cloudKeys }),
    );
    expect(d.primary).toBe('stt-whispercpp-server');
  });
  it('fall back to whatever works with no network', () => {
    const d = decideRoute(
      req({ intent: 'emergency', network: 'none' }),
      SEED_RULES,
      registry({ 'stt-whispercpp-wasm': { enabled: true } }),
    );
    expect(d.primary).toBe('stt-whispercpp-wasm');
  });
});

describe('rule conditions', () => {
  const custom = (conditions: Record<string, unknown>) => [
    RoutingRule.parse({
      id: 'c1',
      name: 'Custom',
      capability: 'stt',
      priority: 1,
      conditions,
      primary: 'stt-wispr',
    }),
    ...SEED_RULES,
  ];
  const r = registry(cloudKeys);
  it('matches on language', () => {
    expect(decideRoute(req({ language: 'mr' }), custom({ languages: ['mr'] }), r).primary).toBe(
      'stt-wispr',
    );
    expect(decideRoute(req({ language: 'hi' }), custom({ languages: ['mr'] }), r).primary).toBe(
      'stt-browser-webspeech',
    );
  });
  it('matches on user group', () => {
    expect(
      decideRoute(req({ userGroups: ['d1'] }), custom({ userGroups: ['d1'] }), r).primary,
    ).toBe('stt-wispr');
    expect(
      decideRoute(req({ userGroups: ['d2'] }), custom({ userGroups: ['d1'] }), r).primary,
    ).toBe('stt-browser-webspeech');
  });
  it('ignores disabled rules', () => {
    const rules = [
      {
        ...RoutingRule.parse({
          id: 'c1',
          name: 'Off',
          capability: 'stt',
          priority: 1,
          enabled: false,
          primary: 'stt-wispr',
        }),
      },
      ...SEED_RULES,
    ];
    expect(decideRoute(req(), rules, r).primary).toBe('stt-browser-webspeech');
  });
  it('runs lower priority numbers first', () => {
    const rules = [
      RoutingRule.parse({
        id: 'late',
        name: 'Late',
        capability: 'stt',
        priority: 50,
        primary: 'stt-browser-webspeech',
      }),
      RoutingRule.parse({
        id: 'early',
        name: 'Early',
        capability: 'stt',
        priority: 2,
        primary: 'stt-wispr',
      }),
    ];
    expect(decideRoute(req(), rules, r).ruleId).toBe('early');
  });
  it('splits users into stable A/B groups', () => {
    const rules = custom({ splitPercent: 50 });
    const users = Array.from({ length: 200 }, (_, i) => `user${i}`);
    const inB = users.filter(
      (u) => decideRoute(req({ userId: u }), rules, r).primary === 'stt-wispr',
    );
    expect(inB.length).toBeGreaterThan(60);
    expect(inB.length).toBeLessThan(140);
    // Same user, same arm, every time.
    for (const u of users.slice(0, 20)) {
      expect(decideRoute(req({ userId: u }), rules, r).primary).toBe(
        decideRoute(req({ userId: u }), rules, r).primary,
      );
    }
    expect(splitBucket('user1', 'c1')).toBe(splitBucket('user1', 'c1'));
  });
  it('does not apply a split rule without a user id', () => {
    expect(decideRoute(req(), custom({ splitPercent: 100 }), r).primary).toBe(
      'stt-browser-webspeech',
    );
  });
});

describe('decision reasons', () => {
  it('explains the decision in words, including language and network', () => {
    const d = decideRoute(
      req({ preset: 'privacy_first', language: 'or' }),
      SEED_RULES,
      registry({
        'stt-indicconformer': { enabled: true, health: 'healthy' },
      }),
    );
    expect(d.reason).toMatch(
      /^used AI4Bharat IndicConformer server: rule ".+", preset Privacy first, language or, network good/,
    );
  });
  it('is stable for every preset on the seed data', () => {
    const presets: Preset[] = ['cost_saver', 'best_accuracy', 'privacy_first', 'low_network'];
    for (const preset of presets)
      for (const capability of ['stt', 'conversation', 'tts'] as const) {
        const d = decideRoute(req({ preset, capability }), SEED_RULES, registry());
        expect(d.reason.length).toBeGreaterThan(0);
        expect(d.preset).toBe(preset);
      }
  });
});
