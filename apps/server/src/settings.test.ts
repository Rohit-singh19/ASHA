import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '@asha/domain';
import { createTestApp } from './testkit';
import type { TestApp } from './testkit';

let t: TestApp;
let admin: string;
let anm: string;

beforeAll(async () => {
  t = await createTestApp();
  admin = await t.login('admin-demo');
  anm = await t.login('anm-sarita');
});
afterAll(() => t.close());

describe('versioned settings', () => {
  it('applies a change immediately, without a restart', async () => {
    const values = {
      ...DEFAULT_SETTINGS,
      voice: { ...DEFAULT_SETTINGS.voice, endSilenceMs: 2500 },
    };
    const put = await t.as(admin).put('/api/admin/settings', { values, note: 'slower speakers' });
    expect(put.body.version).toBe(2);
    const cfg = await request(t.app).get('/api/config');
    expect(cfg.body.settingsVersion).toBe(2);
    expect(cfg.body.settings.voice.endSilenceMs).toBe(2500);
  });

  it('rejects out-of-range or malformed settings and keeps the old ones', async () => {
    const bad = { ...DEFAULT_SETTINGS, voice: { ...DEFAULT_SETTINGS.voice, endSilenceMs: 10 } };
    expect((await t.as(admin).put('/api/admin/settings', { values: bad })).status).toBe(400);
    expect((await t.as(admin).put('/api/admin/settings', { values: { voice: {} } })).status).toBe(
      400,
    );
    expect((await request(t.app).get('/api/config')).body.settingsVersion).toBe(2);
  });

  it('rolls back by writing a new version, so history is kept', async () => {
    const r = await t.as(admin).post('/api/admin/settings/rollback', { version: 1 });
    expect(r.body.version).toBe(3);
    const cfg = await request(t.app).get('/api/config');
    expect(cfg.body.settings.voice.endSilenceMs).toBe(1500);
    const list = await t.as(admin).get('/api/admin/settings');
    expect(list.body.versions.map((v: { version: number }) => v.version)).toEqual([3, 2, 1]);
    expect(list.body.versions[0].note).toBe('rollback to v1');
    expect((await t.as(admin).post('/api/admin/settings/rollback', { version: 99 })).status).toBe(
      404,
    );
  });

  it('is admin only, and every change is audited', async () => {
    expect((await t.as(anm).put('/api/admin/settings', { values: DEFAULT_SETTINGS })).status).toBe(
      403,
    );
    const log = await t.as(admin).get('/api/admin/audit-log');
    const changes = log.body.entries.filter(
      (e: { action: string }) => e.action === 'settings.change',
    );
    expect(changes.length).toBeGreaterThanOrEqual(2);
    expect((await request(t.app).get('/api/admin/settings')).status).toBe(401);
  });
});

describe('admin PIN', () => {
  it('is not asked for when ADMIN_PIN is not set', async () => {
    const r = await t.as(admin).get('/api/admin/session');
    expect(r.body).toEqual({ pinRequired: false });
  });
  it('is required on every admin endpoint once ADMIN_PIN is set, on top of the admin role', async () => {
    const p = await createTestApp({ env: { ADMIN_PIN: '482913' } });
    const token = await p.login('admin-demo');
    const none = await p.as(token).get('/api/admin/settings');
    expect(none.status).toBe(403);
    expect(none.body.error.code).toBe('ADMIN_PIN_REQUIRED');
    const wrong = await request(p.app)
      .get('/api/admin/models')
      .set('Authorization', `Bearer ${token}`)
      .set('x-admin-pin', '000000');
    expect(wrong.status).toBe(403);
    const ok = await request(p.app)
      .get('/api/admin/models')
      .set('Authorization', `Bearer ${token}`)
      .set('x-admin-pin', '482913');
    expect(ok.status).toBe(200);
    const session = await request(p.app)
      .get('/api/admin/session')
      .set('Authorization', `Bearer ${token}`)
      .set('x-admin-pin', '482913');
    expect(session.body).toEqual({ pinRequired: true });
    // The PIN does not replace the role: an ANM with the right PIN is still refused.
    const anmToken = await p.login('anm-sarita');
    const anm2 = await request(p.app)
      .get('/api/admin/models')
      .set('Authorization', `Bearer ${anmToken}`)
      .set('x-admin-pin', '482913');
    expect(anm2.status).toBe(403);
    expect(anm2.body.error.code).toBe('FORBIDDEN');
    await p.close();
  });
});
