import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import type { DEFAULT_SETTINGS } from '@asha/domain';
import { floatToWav } from '@asha/voice-core';
import {
  auditLogs,
  modelRegistry,
  providerKeys,
  providerUsage,
  routingDecisions,
} from '../../db/schema';
import { createTestApp } from '../../testkit';
import type { TestApp, TestOptions } from '../../testkit';
import { probeSelfHosted } from './probe';
import { seedAi } from './registry';
import type { AnthropicLike } from './types';

const wav = (seconds = 1) =>
  Buffer.from(floatToWav(new Float32Array(16_000 * seconds))).toString('base64');
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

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
const claudeReply = (fields: Record<string, unknown> = {}) => ({
  parsed_output: {
    intent: 'record_visit',
    confidence: 0.9,
    nextUtterance: 'वज़न कितना था?',
    fields: { ...allNull, ...fields },
  },
  stop_reason: 'end_turn',
  usage: { input_tokens: 400, output_tokens: 100 },
});
/** A fake Claude client that records every call. */
function fakeClaude(parse: AnthropicLike['messages']['parse']) {
  const calls = vi.fn();
  const factory = (key: string): AnthropicLike => ({
    messages: {
      parse: (p, o) => {
        calls(key, p);
        return parse(p, o);
      },
    },
    models: { retrieve: async (id) => ({ id }) },
  });
  return { factory, calls };
}

const turnBody = (text = 'बीपी 130 बाय 90') => ({
  request: {
    language: 'hi',
    text,
    phase: 'collecting',
    visitType: 'pregnancy',
    askKey: 'bp',
    filledFields: { pregnancyMonths: 7 },
    missingFields: ['bp', 'weightKg'],
    shortPrompts: false,
  },
});

let current: TestApp | undefined;
async function boot(opts: TestOptions = {}) {
  const t = await createTestApp(opts);
  current = t;
  const [admin, asha, anm] = [
    await t.login('admin-demo'),
    await t.login('asha-rekha'),
    await t.login('anm-sarita'),
  ];
  const setPrivacy = async (patch: Partial<typeof DEFAULT_SETTINGS.privacy>) => {
    const cur = (await request(t.app).get('/api/config')).body.settings as typeof DEFAULT_SETTINGS;
    const res = await t
      .as(admin)
      .put('/api/admin/settings', { values: { ...cur, privacy: { ...cur.privacy, ...patch } } });
    expect(res.status).toBe(200);
  };
  return { t, admin, asha, anm, setPrivacy };
}
afterEach(async () => {
  await current?.close();
  current = undefined;
});

describe('conversation turn: routing, fallback and safety', () => {
  it('works with no keys at all: the rules engine answers, and the decision and usage are logged', async () => {
    const { t, asha } = await boot();
    const r = await t.as(asha).post('/api/conversation/turn', turnBody());
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ modelId: 'conv-rules', source: 'model' });
    expect(r.body.response.extractedFields).toEqual({ bpSystolic: 130, bpDiastolic: 90 });
    expect(r.body.response.promptId).toBe('ask_weightKg');
    expect(r.body.danger.map((d: { code: string }) => d.code)).toEqual(['high_bp']); // 130/90: diastolic >= 90
    expect(r.body.reason).toContain('Rules engine');

    const [decision] = await t.ctx.db
      .select()
      .from(routingDecisions)
      .where(eq(routingDecisions.id, r.body.decisionId));
    expect(decision).toMatchObject({
      capability: 'conversation',
      primary: 'conv-rules',
      preset: 'cost_saver',
    });
    expect(decision?.attempts).toEqual([
      expect.objectContaining({ modelId: 'conv-rules', outcome: 'ok' }),
    ]);
    const usage = await t.ctx.db
      .select()
      .from(providerUsage)
      .where(eq(providerUsage.modelId, 'conv-rules'));
    expect(usage).toHaveLength(1);
    expect(usage[0]).toMatchObject({ success: true, capability: 'conversation' });
  });

  it('uses Claude when its key is set and the preset is Best accuracy, and still computes danger itself', async () => {
    const claude = fakeClaude(async () => claudeReply({ bpSystolic: 150, bpDiastolic: 95 }));
    const { t, asha, setPrivacy } = await boot({
      env: { ANTHROPIC_API_KEY: 'sk-ant-test-key' },
      anthropicFactory: claude.factory,
    });
    await setPrivacy({ routingPreset: 'best_accuracy' });
    const r = await t.as(asha).post('/api/conversation/turn', turnBody());
    expect(r.body.modelId).toBe('conv-anthropic');
    expect(r.body.response.nextUtterance).toBe('वज़न कितना था?');
    expect(claude.calls).toHaveBeenCalledWith(
      'sk-ant-test-key',
      expect.objectContaining({ model: 'claude-haiku-5-5' }),
    );
    // Danger came from the fixed rules on the extracted numbers; the model said nothing about danger.
    expect(r.body.danger.map((d: { code: string }) => d.code)).toEqual(['high_bp']);
    expect(JSON.stringify(r.body)).not.toContain('sk-ant-test-key');
  });

  it('falls back to the rules engine when the model returns garbage, and counts the fallback', async () => {
    const claude = fakeClaude(async () => ({
      parsed_output: { intent: 'nonsense' },
      stop_reason: 'end_turn',
      usage: { input_tokens: 1, output_tokens: 1 },
    }));
    const { t, asha, setPrivacy } = await boot({
      env: { ANTHROPIC_API_KEY: 'k-test-1234' },
      anthropicFactory: claude.factory,
    });
    await setPrivacy({ routingPreset: 'best_accuracy' });
    const r = await t.as(asha).post('/api/conversation/turn', turnBody());
    expect(r.body.modelId).toBe('conv-rules');
    expect(r.body.attempts).toEqual([
      expect.objectContaining({
        modelId: 'conv-anthropic',
        outcome: 'failed',
        code: 'invalid_output',
      }),
      expect.objectContaining({ modelId: 'conv-rules', outcome: 'ok' }),
    ]);
    const failed = await t.ctx.db
      .select()
      .from(providerUsage)
      .where(eq(providerUsage.modelId, 'conv-anthropic'));
    expect(failed[0]).toMatchObject({ success: false, errorCode: 'invalid_output' });
    expect(
      await t.ctx.metrics.registry.getSingleMetricAsString('provider_fallbacks_total'),
    ).toContain('capability="conversation"} 1');
  });

  it('never calls Claude under the Privacy first preset, even with a key', async () => {
    const claude = fakeClaude(async () => claudeReply());
    const { t, asha, setPrivacy } = await boot({
      env: { ANTHROPIC_API_KEY: 'k-test-1234' },
      anthropicFactory: claude.factory,
    });
    await setPrivacy({ routingPreset: 'privacy_first' });
    const r = await t.as(asha).post('/api/conversation/turn', turnBody());
    expect(r.body.modelId).toBe('conv-rules');
    expect(claude.calls).not.toHaveBeenCalled();
  });

  it('never calls Claude when the district does not allow data to leave our infrastructure', async () => {
    const claude = fakeClaude(async () => claudeReply());
    const { t, asha, setPrivacy } = await boot({
      env: { ANTHROPIC_API_KEY: 'k-test-1234' },
      anthropicFactory: claude.factory,
    });
    await setPrivacy({ routingPreset: 'best_accuracy', districtAllowsCloud: false });
    const r = await t.as(asha).post('/api/conversation/turn', turnBody());
    expect(r.body.modelId).toBe('conv-rules');
    expect(claude.calls).not.toHaveBeenCalled();
    const [d] = await t.ctx.db
      .select()
      .from(routingDecisions)
      .where(eq(routingDecisions.id, r.body.decisionId));
    expect(d?.rejected).toContainEqual({
      modelId: 'conv-anthropic',
      why: 'district does not allow data to leave our infrastructure',
    });
  });

  it('opens the circuit after repeated failures, skips the model, then retries after the cooldown', async () => {
    const parse = vi.fn().mockRejectedValue(Object.assign(new Error('boom'), { status: 529 }));
    const claude = fakeClaude(parse);
    const { t, asha, setPrivacy } = await boot({
      env: { ANTHROPIC_API_KEY: 'k-test-1234' },
      anthropicFactory: claude.factory,
    });
    await setPrivacy({ routingPreset: 'best_accuracy' });
    for (let i = 0; i < 3; i++) await t.as(asha).post('/api/conversation/turn', turnBody());
    expect(parse).toHaveBeenCalledTimes(3);

    // Circuit is open: routing leaves Claude out entirely, so no call is made.
    const skipped = await t.as(asha).post('/api/conversation/turn', turnBody());
    expect(parse).toHaveBeenCalledTimes(3);
    expect(skipped.body.modelId).toBe('conv-rules');
    const [d] = await t.ctx.db
      .select()
      .from(routingDecisions)
      .where(eq(routingDecisions.id, skipped.body.decisionId));
    expect(d?.rejected).toContainEqual({ modelId: 'conv-anthropic', why: 'circuit open' });

    t.clock.now = new Date(t.clock.now.getTime() + 31_000);
    await t.as(asha).post('/api/conversation/turn', turnBody());
    expect(parse).toHaveBeenCalledTimes(4); // one trial after the cooldown
  });

  it('times out a slow model and falls back, without hanging the request', async () => {
    const never = fakeClaude(() => new Promise(() => {}));
    const { t, asha, admin, setPrivacy } = await boot({
      env: { ANTHROPIC_API_KEY: 'k-test-1234' },
      anthropicFactory: never.factory,
    });
    await setPrivacy({ routingPreset: 'best_accuracy' });
    await t.as(admin).patch('/api/admin/models/conv-anthropic', { timeoutMs: 500 });
    const started = Date.now();
    const r = await t.as(asha).post('/api/conversation/turn', turnBody());
    expect(Date.now() - started).toBeLessThan(3000);
    expect(r.body.attempts[0]).toMatchObject({
      modelId: 'conv-anthropic',
      outcome: 'failed',
      code: 'timeout',
    });
    expect(r.body.modelId).toBe('conv-rules');
  });

  it('skips a model whose daily budget is used up', async () => {
    const claude = fakeClaude(async () => claudeReply());
    const { t, asha, admin, setPrivacy } = await boot({
      env: { ANTHROPIC_API_KEY: 'k-test-1234' },
      anthropicFactory: claude.factory,
    });
    await setPrivacy({ routingPreset: 'best_accuracy' });
    await t.as(admin).patch('/api/admin/models/conv-anthropic', { costPerUnit: 1 }); // 1 per 1k tokens (estimate)
    await t.as(admin).put('/api/admin/budgets/conv-anthropic', { capPerDay: 0.4 });
    const first = await t.as(asha).post('/api/conversation/turn', turnBody()); // 500 tokens = 0.5
    expect(first.body.modelId).toBe('conv-anthropic');
    const second = await t.as(asha).post('/api/conversation/turn', turnBody());
    expect(second.body.modelId).toBe('conv-rules');
    const [d] = await t.ctx.db
      .select()
      .from(routingDecisions)
      .where(eq(routingDecisions.id, second.body.decisionId));
    expect(d?.rejected).toContainEqual({ modelId: 'conv-anthropic', why: 'budget used up' });
    const usage = await t.as(admin).get('/api/admin/usage');
    expect(usage.body.budgets['conv-anthropic']).toMatchObject({ capPerDay: 0.4 });
    expect(usage.body.budgets['conv-anthropic'].spentToday).toBeCloseTo(0.5);
  });

  it('validates the request and requires sign-in', async () => {
    const { t, asha } = await boot();
    expect(
      (await t.as(asha).post('/api/conversation/turn', { request: { language: 'hi' } })).status,
    ).toBe(400);
    expect((await request(t.app).post('/api/conversation/turn').send(turnBody())).status).toBe(401);
  });

  it('rate limits per user', async () => {
    const { t, asha, anm } = await boot({ env: { VOICE_RATE_LIMIT_PER_MIN: '2' } });
    expect((await t.as(asha).post('/api/conversation/turn', turnBody())).status).toBe(200);
    expect((await t.as(asha).post('/api/conversation/turn', turnBody())).status).toBe(200);
    const limited = await t.as(asha).post('/api/conversation/turn', turnBody());
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe('RATE_LIMITED');
    // Another user is not affected.
    expect((await t.as(anm).post('/api/conversation/turn', turnBody())).status).toBe(200);
  });
});

describe('speech to text: routing', () => {
  const audioBody = (over: Record<string, unknown> = {}) => ({
    audio: wav(),
    language: 'hi',
    hints: ['सुनीता देवी'],
    ...over,
  });

  it('with no keys the policy points the device at its own engine and calls nothing', async () => {
    const fetchMock = vi.fn();
    const { t, asha } = await boot({ fetch: fetchMock as unknown as typeof fetch });
    const r = await t.as(asha).post('/api/voice/transcribe', audioBody());
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      text: null,
      fallback: 'device',
      deviceModels: ['stt-browser-webspeech'],
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('uses Wispr when its key is set and the preset is Best accuracy, recording audio seconds', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      json(200, {
        id: 'u',
        text: 'सुनीता देवी बीपी 130/90',
        detected_language: 'hi',
        generated_tokens: 9,
      }),
    );
    const { t, asha, setPrivacy } = await boot({
      env: { WISPR_API_KEY: 'wispr-secret-key' },
      fetch: fetchMock as unknown as typeof fetch,
    });
    await setPrivacy({ routingPreset: 'best_accuracy' });
    const r = await t.as(asha).post('/api/voice/transcribe', audioBody({ audio: wav(2) }));
    expect(r.body).toMatchObject({
      text: 'सुनीता देवी बीपी 130/90',
      modelId: 'stt-wispr',
      language: 'hi',
    });
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect((init.headers as Record<string, string>)['authorization']).toBe(
      'Bearer wispr-secret-key',
    );
    expect(JSON.parse(init.body as string).context.dictionary_context).toEqual(['सुनीता देवी']);
    const [u] = await t.ctx.db
      .select()
      .from(providerUsage)
      .where(eq(providerUsage.modelId, 'stt-wispr'));
    expect(u).toMatchObject({ success: true, audioSeconds: 2, tokens: 9 });
    expect(JSON.stringify(r.body)).not.toContain('wispr-secret-key');
  });

  it('never stores or logs the audio or the transcript', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(200, { text: 'गोपनीय बात' }));
    const { t, asha, setPrivacy } = await boot({
      env: { WISPR_API_KEY: 'wispr-secret-key' },
      fetch: fetchMock as unknown as typeof fetch,
    });
    await setPrivacy({ routingPreset: 'best_accuracy' });
    const body = audioBody();
    await t.as(asha).post('/api/voice/transcribe', body);
    const dump = JSON.stringify([
      await t.ctx.db.select().from(providerUsage),
      await t.ctx.db.select().from(routingDecisions),
      await t.ctx.db.select().from(auditLogs),
    ]);
    expect(dump).not.toContain('गोपनीय');
    expect(dump).not.toContain(body.audio.slice(0, 40));
  });

  it('falls back to the device when the cloud service fails, and records the failure', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(500, { detail: 'Error running inference' }));
    const { t, asha, setPrivacy } = await boot({
      env: { WISPR_API_KEY: 'k-wispr-123' },
      fetch: fetchMock as unknown as typeof fetch,
    });
    await setPrivacy({ routingPreset: 'best_accuracy' });
    const r = await t.as(asha).post('/api/voice/transcribe', audioBody());
    expect(r.body).toMatchObject({ text: null, fallback: 'device' });
    expect(r.body.attempts).toContainEqual(
      expect.objectContaining({ modelId: 'stt-wispr', outcome: 'failed', code: 'http_500' }),
    );
    const [u] = await t.ctx.db
      .select()
      .from(providerUsage)
      .where(eq(providerUsage.modelId, 'stt-wispr'));
    expect(u).toMatchObject({ success: false, errorCode: 'http_500' });
  });

  it('escalates to Wispr under Cost saver only when the previous attempt had low confidence', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(200, { text: 'ठीक' }));
    const { t, asha } = await boot({
      env: { WISPR_API_KEY: 'k-wispr-123' },
      fetch: fetchMock as unknown as typeof fetch,
    });
    expect(
      (await t.as(asha).post('/api/voice/transcribe', audioBody({ previousConfidence: 0.9 }))).body
        .text,
    ).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(
      (await t.as(asha).post('/api/voice/transcribe', audioBody({ previousConfidence: 0.3 }))).body
        .modelId,
    ).toBe('stt-wispr');
  });

  it('under Privacy first with nothing on our own servers, says to use tap or text input', async () => {
    const fetchMock = vi.fn();
    const { t, asha, setPrivacy } = await boot({
      env: { WISPR_API_KEY: 'k-wispr-123' },
      fetch: fetchMock as unknown as typeof fetch,
    });
    await setPrivacy({ routingPreset: 'privacy_first' });
    const r = await t.as(asha).post('/api/voice/transcribe', audioBody());
    expect(r.body).toMatchObject({ text: null, fallback: 'tap_input', deviceModels: [] });
    expect(r.body.reason).toContain('tap or text input');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects audio that is not a 16 kHz mono 16-bit WAV, before routing anything', async () => {
    const { t, asha } = await boot();
    const notWav = Buffer.alloc(2000, 1).toString('base64');
    const r = await t.as(asha).post('/api/voice/transcribe', audioBody({ audio: notWav }));
    expect(r.status).toBe(400);
    expect(r.body.error.message).toContain('not a WAV');
    expect(await t.ctx.db.select().from(routingDecisions)).toHaveLength(0);
    expect(
      (await t.as(asha).post('/api/voice/transcribe', audioBody({ audio: wav(40) }))).status,
    ).toBe(400); // too long
    expect((await t.as(asha).post('/api/voice/transcribe', { language: 'hi' })).status).toBe(400);
  });

  it('accepts a large audio body on this route only, and rejects absurd ones', async () => {
    const { t, asha } = await boot();
    expect(
      (await t.as(asha).post('/api/voice/transcribe', audioBody({ audio: wav(20) }))).status,
    ).toBe(200); // ~430 KB of base64
    const huge = await t
      .as(asha)
      .post('/api/voice/transcribe', { audio: 'A'.repeat(3_500_000), language: 'hi' });
    expect([400, 413]).toContain(huge.status);
    expect(
      (await t.as(asha).post('/api/conversation/turn', { request: { text: 'x'.repeat(300_000) } }))
        .status,
    ).toBe(413);
  });

  it('requires sign-in', async () => {
    const { t } = await boot();
    expect((await request(t.app).post('/api/voice/transcribe').send(audioBody())).status).toBe(401);
  });

  it('emergencies pick the fastest healthy model whatever the preset', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(200, { text: 'एंबुलेंस' }));
    const { t, asha, setPrivacy } = await boot({
      env: { WISPR_API_KEY: 'k-wispr-123' },
      fetch: fetchMock as unknown as typeof fetch,
    });
    await setPrivacy({ routingPreset: 'privacy_first' });
    await t.ctx.db
      .update(modelRegistry)
      .set({ recentLatencyMs: 300 })
      .where(eq(modelRegistry.id, 'stt-wispr'));
    const r = await t.as(asha).post('/api/voice/transcribe', audioBody({ intent: 'emergency' }));
    expect(r.body).toMatchObject({ text: 'एंबुलेंस', modelId: 'stt-wispr' });
    expect(r.body.reason).toContain('emergency');
  });
});

describe('admin: models and keys', () => {
  it('is for programme admins only', async () => {
    const { t, asha, anm } = await boot();
    for (const token of [asha, anm]) {
      expect((await t.as(token).get('/api/admin/models')).status).toBe(403);
      expect((await t.as(token).get('/api/admin/routing')).status).toBe(403);
      expect((await t.as(token).get('/api/admin/usage')).status).toBe(403);
      expect(
        (await t.as(token).post('/api/admin/routing/simulate', { capability: 'stt' })).status,
      ).toBe(403);
    }
    expect((await request(t.app).get('/api/admin/models')).status).toBe(401);
  });

  it('lists models with key status, health and data flow, and no secrets', async () => {
    const { t, admin } = await boot({ env: { WISPR_API_KEY: 'wispr-secret-key' } });
    const r = await t.as(admin).get('/api/admin/models');
    const byId = Object.fromEntries(r.body.models.map((m: { id: string }) => [m.id, m]));
    expect(byId['stt-wispr']).toMatchObject({
      keySet: true,
      keySource: 'env',
      dataLeavesInfrastructure: true,
    });
    expect(byId['conv-anthropic']).toMatchObject({
      keySet: false,
      keySource: null,
      requiresKey: true,
    });
    expect(byId['conv-rules']).toMatchObject({ keyless: true, enabled: true });
    expect(r.body.appSecretSet).toBe(false);
    expect(JSON.stringify(r.body)).not.toContain('wispr-secret-key');
  });

  it('refuses to store a key when APP_SECRET is not set, with a clear message', async () => {
    const { t, admin } = await boot();
    const r = await t
      .as(admin)
      .put('/api/admin/models/stt-wispr/key', { key: 'a-valid-looking-key' });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe('APP_SECRET_NOT_SET');
    expect(r.body.error.message).toContain('environment variable');
  });

  it('stores a key encrypted, uses it for requests, never returns or logs it, and can remove it', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(200, { text: 'ok' }));
    const { t, admin, asha, setPrivacy } = await boot({
      env: { APP_SECRET: 'a-long-app-secret' },
      fetch: fetchMock as unknown as typeof fetch,
    });
    await setPrivacy({ routingPreset: 'best_accuracy' });
    const stored = await t
      .as(admin)
      .put('/api/admin/models/stt-wispr/key', { key: 'stored-wispr-key-xyz' });
    expect(stored.body).toEqual({ keySet: true, keySource: 'stored' });

    const [row] = await t.ctx.db
      .select()
      .from(providerKeys)
      .where(eq(providerKeys.modelId, 'stt-wispr'));
    expect(row?.ciphertext).not.toContain('stored-wispr-key-xyz');
    const models = await t.as(admin).get('/api/admin/models');
    expect(JSON.stringify(models.body)).not.toContain('stored-wispr-key-xyz');
    expect(models.body.models.find((m: { id: string }) => m.id === 'stt-wispr')).toMatchObject({
      keySet: true,
      keySource: 'stored',
    });
    expect(JSON.stringify(await t.ctx.db.select().from(auditLogs))).not.toContain(
      'stored-wispr-key-xyz',
    );
    expect(
      (await t.ctx.db.select().from(auditLogs)).some((a) => a.action === 'model.key.set'),
    ).toBe(true);

    await t.as(asha).post('/api/voice/transcribe', { audio: wav(), language: 'hi' });
    expect(
      ((fetchMock.mock.calls[0] as [string, RequestInit])[1].headers as Record<string, string>)[
        'authorization'
      ],
    ).toBe('Bearer stored-wispr-key-xyz');

    expect((await t.as(admin).delete('/api/admin/models/stt-wispr/key')).status).toBe(204);
    expect(
      (await t.as(admin).get('/api/admin/models')).body.models.find(
        (m: { id: string }) => m.id === 'stt-wispr',
      ).keySet,
    ).toBe(false);
  });

  it('treats a stored key as not set if APP_SECRET later changes', async () => {
    const { t, admin } = await boot({ env: { APP_SECRET: 'first-secret-value' } });
    await t.as(admin).put('/api/admin/models/stt-wispr/key', { key: 'stored-wispr-key-xyz' });
    const { resolveApiKey } = await import('./registry');
    const entry = (await import('./registry')).getModel;
    const model = await entry(t.ctx, 'stt-wispr');
    expect(await resolveApiKey(t.ctx, model!)).toBe('stored-wispr-key-xyz');
    const rotated = { ...t.ctx, config: { ...t.ctx.config, APP_SECRET: 'different-secret' } };
    expect(await resolveApiKey(rotated, model!)).toBeUndefined();
  });

  it('validates key input', async () => {
    const { t, admin } = await boot({ env: { APP_SECRET: 'a-long-app-secret' } });
    expect((await t.as(admin).put('/api/admin/models/stt-wispr/key', { key: 'x' })).status).toBe(
      400,
    );
    expect(
      (await t.as(admin).put('/api/admin/models/nope/key', { key: 'a-valid-looking-key' })).status,
    ).toBe(404);
  });

  it('edits a model and audits which fields changed', async () => {
    const { t, admin } = await boot();
    const r = await t
      .as(admin)
      .patch('/api/admin/models/stt-wispr', { name: 'Wispr (renamed)', timeoutMs: 5000 });
    expect(r.body.model).toMatchObject({ name: 'Wispr (renamed)', timeoutMs: 5000 });
    const log = (await t.ctx.db.select().from(auditLogs)).find((a) => a.action === 'model.update');
    expect(log?.detail).toEqual({ fields: ['name', 'timeoutMs'] });
    expect((await t.as(admin).patch('/api/admin/models/stt-wispr', { timeoutMs: 5 })).status).toBe(
      400,
    );
    expect((await t.as(admin).patch('/api/admin/models/nope', { name: 'x' })).status).toBe(404);
  });

  it('will not leave a capability without a keyless model', async () => {
    const { t, admin } = await boot();
    for (const id of ['stt-browser-webspeech', 'conv-rules']) {
      const r = await t.as(admin).patch(`/api/admin/models/${id}`, { enabled: false });
      // webspeech is the only enabled keyless STT model (the on-device pack is not built yet).
      expect(r.status).toBe(400);
      expect(r.body.error.message).toContain('keyless');
    }
    // TTS has two keyless models, so one may be disabled but not both.
    expect(
      (await t.as(admin).patch('/api/admin/models/tts-browser', { enabled: false })).status,
    ).toBe(200);
    expect(
      (await t.as(admin).patch('/api/admin/models/tts-audio-pack', { enabled: false })).status,
    ).toBe(400);
    expect((await t.as(admin).delete('/api/admin/models/conv-rules')).status).toBe(400);
  });

  it('creates and deletes a custom model', async () => {
    const { t, admin } = await boot();
    const body = {
      id: 'stt-custom',
      name: 'Custom STT',
      adapter: 'whispercpp-server',
      runsOn: 'self-hosted',
      capability: 'stt',
      languages: ['hi'],
      timeoutMs: 8000,
      dataLeavesInfrastructure: false,
      baseUrl: 'http://stt.local:9000',
      enabled: false,
    };
    expect((await t.as(admin).post('/api/admin/models', body)).status).toBe(201);
    expect((await t.as(admin).post('/api/admin/models', body)).status).toBe(409);
    expect(
      (await t.as(admin).post('/api/admin/models', { ...body, id: 'x', adapter: 'nope' })).status,
    ).toBe(400);
    expect((await t.as(admin).delete('/api/admin/models/stt-custom')).status).toBe(204);
    expect((await t.as(admin).delete('/api/admin/models/stt-custom')).status).toBe(404);
  });

  it('tests a model: Claude via the Models API, Wispr by key presence, self-hosted by /health', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('ok', { status: 200 }));
    const claude = fakeClaude(async () => claudeReply());
    const { t, admin } = await boot({
      env: { ANTHROPIC_API_KEY: 'k-ant-1234', LOCAL_STT_WHISPER_URL: 'http://whisper.local:8080' },
      fetch: fetchMock as unknown as typeof fetch,
      anthropicFactory: claude.factory,
    });
    const ant = await t.as(admin).post('/api/admin/models/conv-anthropic/test');
    expect(ant.body).toMatchObject({ ok: true, detail: 'Model claude-haiku-5-5 is available.' });
    expect(
      (await t.ctx.db.select().from(modelRegistry).where(eq(modelRegistry.id, 'conv-anthropic')))[0]
        ?.health,
    ).toBe('healthy');

    const wispr = await t.as(admin).post('/api/admin/models/stt-wispr/test');
    expect(wispr.body).toMatchObject({ ok: false, detail: 'Key not set.' });
    expect(fetchMock).not.toHaveBeenCalled();

    const local = await t.as(admin).post('/api/admin/models/stt-whispercpp-server/test');
    expect(local.body).toMatchObject({ ok: true });
    // The whisper.cpp adapter's own check: the server's root page (it documents no /health).
    expect(fetchMock.mock.calls[0]?.[0]).toBe('http://whisper.local:8080');
    expect((await t.as(admin).post('/api/admin/models/nope/test')).status).toBe(404);
  });
});

describe('admin: routing rules, simulator, decisions, usage', () => {
  it('lists rules, the four presets and the active preset', async () => {
    const { t, admin } = await boot();
    const r = await t.as(admin).get('/api/admin/routing');
    expect(r.body.presets.map((p: { id: string }) => p.id)).toEqual([
      'cost_saver',
      'best_accuracy',
      'privacy_first',
      'low_network',
    ]);
    expect(r.body.activePreset).toBe('cost_saver');
    expect(r.body.rules.length).toBeGreaterThanOrEqual(10);
    expect(r.body.rules.map((x: { priority: number }) => x.priority)).toEqual(
      [...r.body.rules.map((x: { priority: number }) => x.priority)].sort(
        (a: number, b: number) => a - b,
      ),
    );
  });

  it('creates, updates and deletes a rule, and rejects rules that point at the wrong models', async () => {
    const { t, admin } = await boot();
    const rule = {
      id: 'conv-custom',
      name: 'Custom',
      capability: 'conversation',
      priority: 1,
      primary: 'conv-rules',
      fallbacks: [],
    };
    expect((await t.as(admin).post('/api/admin/routing/rules', rule)).status).toBe(201);
    expect((await t.as(admin).post('/api/admin/routing/rules', rule)).status).toBe(409);
    expect(
      (await t.as(admin).post('/api/admin/routing/rules', { ...rule, id: 'r2', primary: 'nope' }))
        .body.error.message,
    ).toContain('Unknown model');
    expect(
      (
        await t
          .as(admin)
          .post('/api/admin/routing/rules', { ...rule, id: 'r3', primary: 'stt-wispr' })
      ).body.error.message,
    ).toContain('not a conversation model');
    expect(
      (await t.as(admin).put('/api/admin/routing/rules/conv-custom', { ...rule, name: 'Renamed' }))
        .body.rule.name,
    ).toBe('Renamed');
    expect((await t.as(admin).put('/api/admin/routing/rules/missing', rule)).status).toBe(404);
    expect((await t.as(admin).delete('/api/admin/routing/rules/conv-custom')).status).toBe(204);
    expect((await t.as(admin).delete('/api/admin/routing/rules/conv-custom')).status).toBe(404);
  });

  it('a rule an admin adds takes effect immediately and changes real decisions', async () => {
    const claude = fakeClaude(async () => claudeReply());
    const { t, admin, asha } = await boot({
      env: { ANTHROPIC_API_KEY: 'k-ant-1234' },
      anthropicFactory: claude.factory,
    });
    // Default (cost saver) uses the rules engine. Route Marathi to Claude first.
    await t.as(admin).post('/api/admin/routing/rules', {
      id: 'conv-marathi',
      name: 'Marathi to Claude',
      capability: 'conversation',
      priority: 1,
      conditions: { languages: ['mr'] },
      primary: 'conv-anthropic',
      fallbacks: ['conv-rules'],
    });
    const hi = await t.as(asha).post('/api/conversation/turn', turnBody());
    const mr = await t
      .as(asha)
      .post('/api/conversation/turn', { request: { ...turnBody().request, language: 'mr' } });
    expect(hi.body.modelId).toBe('conv-rules');
    expect(mr.body.modelId).toBe('conv-anthropic');
  });

  it('reorders rules within a capability and rejects bad reorders', async () => {
    const { t, admin } = await boot();
    const before = (await t.as(admin).get('/api/admin/routing')).body.rules.filter(
      (x: { capability: string }) => x.capability === 'conversation',
    );
    const ids = before.map((x: { id: string }) => x.id).reverse();
    const r = await t
      .as(admin)
      .post('/api/admin/routing/reorder', { capability: 'conversation', ids });
    expect(r.body.rules.map((x: { id: string }) => x.id)).toEqual(ids);
    expect(r.body.rules.map((x: { priority: number }) => x.priority)).toEqual(
      ids.map((_: string, i: number) => (i + 1) * 10),
    );
    expect(
      (
        await t
          .as(admin)
          .post('/api/admin/routing/reorder', { capability: 'conversation', ids: ['stt-default'] })
      ).status,
    ).toBe(400);
    expect(
      (
        await t
          .as(admin)
          .post('/api/admin/routing/reorder', { capability: 'conversation', ids: [ids[0], ids[0]] })
      ).status,
    ).toBe(400);
  });

  it('simulates a situation and explains the choice, without writing to the decision log', async () => {
    const { t, admin } = await boot({ env: { WISPR_API_KEY: 'k-wispr-123' } });
    const r = await t.as(admin).post('/api/admin/routing/simulate', {
      capability: 'stt',
      language: 'or',
      preset: 'best_accuracy',
    });
    expect(r.body.decision).toMatchObject({ primary: 'stt-wispr', preset: 'best_accuracy' });
    expect(r.body.decision.reason).toMatch(
      /^used Wispr Flow: rule ".+", preset Best accuracy, language or, network good/,
    );
    const priv = await t
      .as(admin)
      .post('/api/admin/routing/simulate', { capability: 'stt', preset: 'privacy_first' });
    expect(priv.body.decision.primary).toBeNull();
    // Only models in a rule that was actually evaluated are reported: here the catch-all rule's.
    expect(priv.body.decision.rejected).toContainEqual({
      modelId: 'stt-browser-webspeech',
      why: 'preset Privacy first keeps data on our infrastructure',
    });
    const offline = await t.as(admin).post('/api/admin/routing/simulate', {
      capability: 'stt',
      network: 'none',
      preset: 'best_accuracy',
    });
    expect(offline.body.decision.rejected).toContainEqual({
      modelId: 'stt-wispr',
      why: 'needs network',
    });
    expect(await t.ctx.db.select().from(routingDecisions)).toHaveLength(0);
    expect(
      (await t.as(admin).post('/api/admin/routing/simulate', { capability: 'nope' })).status,
    ).toBe(400);
  });

  it('lists logged decisions with their reasons, newest first, filterable by capability', async () => {
    const { t, admin, asha } = await boot();
    await t.as(asha).post('/api/conversation/turn', turnBody());
    t.clock.now = new Date(t.clock.now.getTime() + 1000);
    await t.as(asha).post('/api/voice/transcribe', { audio: wav(), language: 'hi' });
    const all = await t.as(admin).get('/api/admin/routing/decisions');
    expect(all.body.decisions.map((d: { capability: string }) => d.capability)).toEqual([
      'stt',
      'conversation',
    ]);
    expect(all.body.decisions[0].reason.length).toBeGreaterThan(10);
    const only = await t.as(admin).get('/api/admin/routing/decisions?capability=conversation');
    expect(only.body.decisions).toHaveLength(1);
  });

  it('aggregates usage by model and by day (India time) and flags costs as estimates', async () => {
    const { t, admin, asha } = await boot();
    await t.as(asha).post('/api/conversation/turn', turnBody());
    await t.as(asha).post('/api/conversation/turn', turnBody());
    const r = await t.as(admin).get('/api/admin/usage?days=3');
    expect(r.body.costsAreEstimates).toBe(true);
    expect(r.body.byModel).toEqual([
      expect.objectContaining({ modelId: 'conv-rules', calls: 2, failures: 0 }),
    ]);
    expect(r.body.byDay).toEqual([
      expect.objectContaining({ day: '2026-11-28', modelId: 'conv-rules', calls: 2 }),
    ]);
  });

  it('sets and clears a budget, and rejects unknown models', async () => {
    const { t, admin } = await boot();
    expect((await t.as(admin).put('/api/admin/budgets/stt-wispr', { capPerDay: 5 })).body).toEqual({
      modelId: 'stt-wispr',
      capPerDay: 5,
    });
    expect((await t.as(admin).get('/api/admin/usage')).body.budgets['stt-wispr']).toMatchObject({
      capPerDay: 5,
      spentToday: 0,
    });
    await t.as(admin).put('/api/admin/budgets/stt-wispr', { capPerDay: null });
    expect((await t.as(admin).get('/api/admin/usage')).body.budgets['stt-wispr']).toBeUndefined();
    expect((await t.as(admin).put('/api/admin/budgets/nope', { capPerDay: 1 })).status).toBe(404);
    expect((await t.as(admin).put('/api/admin/budgets/stt-wispr', { capPerDay: -1 })).status).toBe(
      400,
    );
  });
});

describe('policy snapshot for clients', () => {
  it('gives a signed-in user the registry, rules and live settings without secrets or URLs', async () => {
    const { t, asha } = await boot({
      env: {
        WISPR_API_KEY: 'wispr-secret-key',
        LOCAL_STT_WHISPER_URL: 'http://whisper.local:8080',
      },
    });
    const r = await t.as(asha).get('/api/ai/policy');
    expect(r.status).toBe(200);
    expect(r.body.preset).toBe('cost_saver');
    expect(r.body.districtAllowsCloud).toBe(true);
    expect(r.body.registry.find((m: { id: string }) => m.id === 'stt-wispr')).toMatchObject({
      keySet: true,
      baseUrl: null,
      modelId: null,
    });
    const text = JSON.stringify(r.body);
    expect(text).not.toContain('wispr-secret-key');
    expect(text).not.toContain('whisper.local');
    expect((await request(t.app).get('/api/ai/policy')).status).toBe(401);
  });
});

describe('seeding and probing the registry', () => {
  it('seeds every model and preset rule, and is safe to run again', async () => {
    const { t } = await boot();
    const count = async () => (await t.ctx.db.select().from(modelRegistry)).length;
    const before = await count();
    expect(before).toBe(13);
    await seedAi(t.ctx);
    expect(await count()).toBe(before);
  });

  it("keeps an admin's edits across restarts", async () => {
    const { t, admin } = await boot();
    await t.as(admin).patch('/api/admin/models/stt-wispr', { name: 'My Wispr', enabled: false });
    await seedAi(t.ctx);
    const [row] = await t.ctx.db
      .select()
      .from(modelRegistry)
      .where(eq(modelRegistry.id, 'stt-wispr'));
    expect(row).toMatchObject({ name: 'My Wispr', enabled: false });
  });

  it('switches the whisper.cpp model on when its address is first set, and then leaves it to the admin', async () => {
    const row = async (t: Awaited<ReturnType<typeof boot>>['t']) =>
      (
        await t.ctx.db
          .select()
          .from(modelRegistry)
          .where(eq(modelRegistry.id, 'stt-whispercpp-server'))
      )[0];
    const without = await boot();
    expect(await row(without.t)).toMatchObject({ enabled: false, baseUrl: null });
    await without.t.close();

    const { t, admin } = await boot({ env: { LOCAL_STT_WHISPER_URL: 'http://whisper:8080' } });
    expect(await row(t)).toMatchObject({ enabled: true, baseUrl: 'http://whisper:8080' });
    // An admin turning it off stays off across restarts.
    await t.as(admin).patch('/api/admin/models/stt-whispercpp-server', { enabled: false });
    await seedAi(t.ctx);
    expect(await row(t)).toMatchObject({ enabled: false });
  });

  it('routes regional speech to whisper.cpp and conversation escalation to Gemini once they are available', async () => {
    const { t, admin, asha } = await boot({
      env: { LOCAL_STT_WHISPER_URL: 'http://whisper:8080', GEMINI_API_KEY: 'AIza-env-key' },
    });
    const models = (await t.as(admin).get('/api/admin/models')).body.models as {
      id: string;
      keySet: boolean;
      keySource: string | null;
    }[];
    expect(models.find((m) => m.id === 'conv-gemini')).toMatchObject({
      keySet: true,
      keySource: 'env',
    });
    const text = JSON.stringify(models);
    expect(text).not.toContain('AIza-env-key');

    const stt = await t.as(admin).post('/api/admin/routing/simulate', {
      capability: 'stt',
      language: 'hi',
      preset: 'cost_saver',
    });
    expect(stt.body.decision.primary).toBe('stt-whispercpp-server');
    const conv = await t.as(admin).post('/api/admin/routing/simulate', {
      capability: 'conversation',
      language: 'hi',
      preset: 'cost_saver',
      previousConfidence: 0.3,
    });
    expect(conv.body.decision.primary).toBe('conv-gemini');
    const calm = await t.as(admin).post('/api/admin/routing/simulate', {
      capability: 'conversation',
      language: 'hi',
      preset: 'cost_saver',
      previousConfidence: 0.9,
    });
    // Ordinary turns stay on the free, offline rules engine: Gemini is only for hard ones.
    expect(calm.body.decision.primary).toBe('conv-rules');
    expect(asha).toBeDefined();
  });

  it("takes self-hosted base URLs from the environment, without overwriting an admin's value", async () => {
    const { t, admin } = await boot({ env: { LOCAL_STT_INDIC_URL: 'http://indic.local:8000' } });
    const get = async () =>
      (await t.as(admin).get('/api/admin/models')).body.models.find(
        (m: { id: string }) => m.id === 'stt-indicconformer',
      ).baseUrl;
    expect(await get()).toBe('http://indic.local:8000');
    await t
      .as(admin)
      .patch('/api/admin/models/stt-indicconformer', { baseUrl: 'http://other.local:1' });
    await seedAi(t.ctx);
    expect(await get()).toBe('http://other.local:1');
  });

  it('probes self-hosted services at startup: reachable is healthy, unreachable is down, nothing is switched on', async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) =>
      String(url).includes('indic.local')
        ? new Response('ok')
        : Promise.reject(new Error('refused')),
    );
    const { t } = await boot({
      env: {
        LOCAL_STT_INDIC_URL: 'http://indic.local:8000',
        LOCAL_STT_WHISPER_URL: 'http://whisper.local:8080',
      },
      fetch: fetchMock as unknown as typeof fetch,
    });
    const results = await probeSelfHosted(t.ctx);
    expect(results).toEqual(
      expect.arrayContaining([
        { id: 'stt-indicconformer', ok: true, detail: 'Reachable.' },
        { id: 'stt-whispercpp-server', ok: false, detail: 'Could not be reached.' },
      ]),
    );
    const rows = await t.ctx.db.select().from(modelRegistry);
    const by = Object.fromEntries(rows.map((r) => [r.id, r]));
    expect(by['stt-indicconformer']).toMatchObject({ health: 'healthy', enabled: false });
    expect(by['stt-whispercpp-server']).toMatchObject({ health: 'down' });
    expect(fetchMock).toHaveBeenCalledWith('http://indic.local:8000/health', expect.anything());
  });
});

describe('landing page', () => {
  it('shows the product, the active models and key status instead of a default server page', async () => {
    const { t } = await boot();
    const r = await request(t.app).get('/');
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toContain('text/html');
    expect(r.text).toContain('ASHA Saathi');
    expect(r.text).toContain('आशा साथी');
    expect(r.text).toContain('Rules engine');
    expect(r.text).toContain('Wispr Flow');
    expect(r.text).toContain('key not set');
    expect(r.text).not.toContain('Self-hosted'); // disabled models are not "active"
  });

  it('serves the built web app and its client routes when WEB_DIR has one, leaving the API alone', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'asha-web-'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>The App</title>');
    writeFileSync(join(dir, 'app.js'), 'console.log(1)');
    const { t } = await boot({ env: { WEB_DIR: dir } });
    expect((await request(t.app).get('/')).text).toContain('The App');
    expect((await request(t.app).get('/asha/visit')).text).toContain('The App');
    expect((await request(t.app).get('/app.js')).text).toContain('console.log');
    expect((await request(t.app).get('/api/health')).body).toEqual({ status: 'ok' });
    // Unknown API paths stay JSON errors (401 before sign-in), never the app's HTML.
    const unknown = await request(t.app).get('/api/nope');
    expect(unknown.status).toBe(401);
    expect(unknown.headers['content-type']).toContain('application/json');
    expect((await request(t.app).get('/metrics')).text).toContain('http_request_duration_seconds');
  });
});
