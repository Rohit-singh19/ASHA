import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig } from './config';
import { seedIfEmpty } from './db/seed';
import { EventBus } from './events/bus';
import { istDayStart, istMonth } from './time';
import { createTestApp } from './testkit';
import type { TestApp } from './testkit';

describe('config', () => {
  it('starts with an empty environment (no .env, no keys)', () => {
    const c = loadConfig({});
    expect(c.PORT).toBe(3000);
    expect(c.WISPR_API_KEY).toBeUndefined();
    expect(c.DEMO_LOGIN).toBe(true);
  });
  it('treats blank keys as not set', () => {
    expect(loadConfig({ WISPR_API_KEY: '   ' }).WISPR_API_KEY).toBeUndefined();
  });
  it('rejects an invalid port with a clear message', () => {
    expect(() => loadConfig({ PORT: 'abc' })).toThrow(/PORT/);
  });
});

describe('time (India)', () => {
  it('finds the start of the Indian day', () => {
    // 01:00 UTC on 28 Nov is 06:30 IST on 28 Nov; the IST day began at 18:30 UTC on 27 Nov.
    expect(istDayStart(new Date('2026-11-28T01:00:00Z')).toISOString()).toBe(
      '2026-11-27T18:30:00.000Z',
    );
    // 20:00 UTC on 28 Nov is already 01:30 IST on 29 Nov.
    expect(istDayStart(new Date('2026-11-28T20:00:00Z')).toISOString()).toBe(
      '2026-11-28T18:30:00.000Z',
    );
    expect(istMonth(new Date('2026-11-30T20:00:00Z'))).toBe('2026-12');
  });
});

describe('event bus', () => {
  it('delivers events to handlers and observers in order', async () => {
    const bus = new EventBus();
    const seen: string[] = [];
    bus.on('alert.handled', (p) => void seen.push(`on:${p.alertId}`));
    bus.onAny((name) => void seen.push(`any:${name}`));
    await bus.emit('alert.handled', { alertId: 'a1', handledBy: 'u', orgPath: ['x'] });
    expect(seen).toEqual(['any:alert.handled', 'on:a1']);
  });
  it('contains a failing handler instead of breaking the caller', async () => {
    const errors: unknown[] = [];
    const bus = new EventBus((e) => void errors.push(e));
    const seen: string[] = [];
    bus.on('alert.handled', () => {
      throw new Error('boom');
    });
    bus.on('alert.handled', () => void seen.push('second'));
    await expect(
      bus.emit('alert.handled', { alertId: 'a', handledBy: 'u', orgPath: [] }),
    ).resolves.toBeUndefined();
    expect(errors).toHaveLength(1);
    expect(seen).toEqual(['second']);
  });
  it('stops delivering after unsubscribe', async () => {
    const bus = new EventBus();
    let n = 0;
    const off = bus.on('alert.handled', () => void n++);
    off();
    await bus.emit('alert.handled', { alertId: 'a', handledBy: 'u', orgPath: [] });
    expect(n).toBe(0);
  });
});

describe('database, migrations and seed', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp();
  });
  afterAll(() => t.close());

  it('seeds the demo hierarchy, people and beneficiaries', async () => {
    const asha = await t.login('asha-rekha');
    const anm = await t.login('anm-sarita');
    const tree = await t.as(anm).get('/api/org/tree');
    expect(tree.body.units.map((u: { level: string }) => u.level).sort()).toEqual(
      ['block', 'district', 'facility', 'state', 'village', 'village', 'village'].sort(),
    );
    const all = await t.as(anm).get('/api/beneficiaries');
    expect(all.body.beneficiaries.length).toBeGreaterThanOrEqual(10);
    const names: string[] = all.body.beneficiaries.map((b: { name: string }) => b.name);
    expect(names).toContain('सुनीता देवी');
    expect(names).toContain('सुनिता देवी'); // the near-duplicate
    expect((await t.as(asha).get('/api/ashas')).body.ashas).toHaveLength(1);
  });
  it('does not seed twice', async () => {
    expect(await seedIfEmpty(t.ctx)).toBe(false);
  });
  it('seeds default settings as version 1', async () => {
    const r = await request(t.app).get('/api/config');
    expect(r.body.settingsVersion).toBe(1);
    expect(r.body.settings.voice.endSilenceMs).toBe(1500);
  });
});

describe('health, config and errors', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await createTestApp({ env: { WISPR_API_KEY: 'super-secret-wispr-key' } });
  });
  afterAll(() => t.close());

  it('reports liveness and readiness', async () => {
    expect((await request(t.app).get('/api/health')).body).toEqual({ status: 'ok' });
    expect((await request(t.app).get('/api/ready')).body).toEqual({ status: 'ready' });
  });
  it('exposes Prometheus metrics', async () => {
    await request(t.app).get('/api/health');
    const r = await request(t.app).get('/metrics');
    expect(r.status).toBe(200);
    expect(r.text).toContain('http_request_duration_seconds');
    expect(r.text).toContain('sync_backlog_items');
  });
  it('tells clients which keys are set as booleans only, never the key', async () => {
    const r = await request(t.app).get('/api/config');
    expect(r.body.keys.wispr).toBe(true);
    expect(r.body.keys.anthropic).toBe(false);
    expect(JSON.stringify(r.body)).not.toContain('super-secret-wispr-key');
  });
  it('lists the active models on the public config, as names and booleans only', async () => {
    const r = await request(t.app).get('/api/config');
    const names = r.body.models.map((m: { name: string }) => m.name);
    expect(names).toEqual(expect.arrayContaining(['Rules engine', 'Wispr Flow']));
    expect(r.body.models.find((m: { name: string }) => m.name === 'Wispr Flow')).toMatchObject({
      requiresKey: true,
      keySet: true,
    });
    expect(
      r.body.models.find((m: { name: string }) => m.name === 'Claude (Anthropic API)'),
    ).toMatchObject({ keySet: false });
    // Disabled models (self-hosted, not built yet) are not "active".
    expect(names).not.toContain('AI4Bharat IndicConformer server');
    expect(JSON.stringify(r.body.models)).not.toMatch(/baseUrl|modelId|http/);
  });
  it('sends a content security policy that allows the voice features and nothing broader', async () => {
    const csp = (await request(t.app).get('/api/health')).headers['content-security-policy'] ?? '';
    expect(csp).toContain("script-src 'self' 'wasm-unsafe-eval'");
    expect(csp).toContain("worker-src 'self' blob:");
    expect(csp).toContain("media-src 'self' blob:");
    expect(csp).not.toContain("'unsafe-eval'"); // only WebAssembly, never eval of strings
    expect(csp).toContain("connect-src 'self'");
  });
  it('uses the standard error shape and request ids', async () => {
    const r = await request(t.app).get('/api/beneficiaries').set('x-request-id', 'req-123');
    expect(r.status).toBe(401);
    expect(r.body).toEqual({ error: { code: 'UNAUTHORIZED', message: 'Please sign in.' } });
    expect(r.headers['x-request-id']).toBe('req-123');
    expect((await request(t.app).get('/api/health')).headers['x-request-id']).toBeTruthy();
  });
  it('returns a 404 in the standard shape for unknown endpoints', async () => {
    const token = await t.login('anm-sarita');
    const r = await t.as(token).get('/api/nope');
    expect(r.status).toBe(404);
    expect(r.body.error.code).toBe('NOT_FOUND');
  });
  it('rejects malformed JSON and oversized bodies without crashing', async () => {
    const bad = await request(t.app)
      .post('/api/auth/demo')
      .set('content-type', 'application/json')
      .send('{oops');
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('BAD_REQUEST');
    const big = await request(t.app)
      .post('/api/auth/demo')
      .send({ userId: 'x'.repeat(400_000) });
    expect(big.status).toBe(413);
    expect(big.body.error.code).toBe('TOO_LARGE');
  });
  it('sets security headers', async () => {
    const r = await request(t.app).get('/api/health');
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['x-powered-by']).toBeUndefined();
  });
});
