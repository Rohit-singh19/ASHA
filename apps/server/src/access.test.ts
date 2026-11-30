import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { users } from './db/schema';
import { createTestApp } from './testkit';
import type { TestApp } from './testkit';

let t: TestApp;
let rekha: string;
let meena: string;
let anm: string;
let admin: string;
let otherAnm: string;

beforeAll(async () => {
  t = await createTestApp();
  // An ANM from a different facility, to prove hierarchy scoping.
  await t.ctx.db.insert(users).values({
    id: 'anm-other',
    name: 'दूसरी एएनएम',
    role: 'anm',
    language: 'hi',
    orgPath: ['st-demo', 'd-demo', 'b-demo', 'f-other'],
  });
  rekha = await t.login('asha-rekha');
  meena = await t.login('asha-meena');
  anm = await t.login('anm-sarita');
  admin = await t.login('admin-demo');
  otherAnm = await t.login('anm-other');
});
afterAll(() => t.close());

describe('demo login', () => {
  it('lists demo users for one-tap role selection', async () => {
    const r = await request(t.app).get('/api/auth/demo-users');
    expect(r.body.users.map((u: { id: string }) => u.id)).toContain('asha-rekha');
  });
  it('signs in and returns the current user', async () => {
    const me = await t.as(rekha).get('/api/auth/me');
    expect(me.body.user).toMatchObject({ id: 'asha-rekha', role: 'asha' });
  });
  it('rejects an unknown user', async () => {
    const r = await request(t.app).post('/api/auth/demo').send({ userId: 'nobody' });
    expect(r.status).toBe(404);
  });
  it('rejects a bad body', async () => {
    const r = await request(t.app).post('/api/auth/demo').send({});
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('VALIDATION_ERROR');
  });
  it('rejects an invalid token', async () => {
    const r = await t.as('not-a-token').get('/api/auth/me');
    expect(r.status).toBe(401);
  });
  it('ends the session on logout', async () => {
    const token = await t.login('asha-rekha');
    expect((await t.as(token).post('/api/auth/logout')).status).toBe(204);
    expect((await t.as(token).get('/api/auth/me')).status).toBe(401);
  });
  it('can be switched off', async () => {
    const off = await createTestApp({ env: { DEMO_LOGIN: 'false' } });
    expect(
      (await request(off.app).post('/api/auth/demo').send({ userId: 'asha-rekha' })).status,
    ).toBe(404);
    await off.close();
  });
});

describe('hierarchy and role scoping', () => {
  it('an ASHA sees only her own beneficiaries', async () => {
    const r = await t.as(rekha).get('/api/beneficiaries');
    expect(r.body.beneficiaries).toHaveLength(5);
    expect(
      r.body.beneficiaries.every((b: { ashaUserId: string }) => b.ashaUserId === 'asha-rekha'),
    ).toBe(true);
    expect(r.body.beneficiaries[0].village).toBe('राजपुर');
  });
  it('an ANM sees every ASHA in her facility', async () => {
    const r = await t.as(anm).get('/api/beneficiaries');
    expect(r.body.beneficiaries).toHaveLength(12);
    expect((await t.as(anm).get('/api/ashas')).body.ashas).toHaveLength(3);
  });
  it('an ANM from another facility sees nothing of this one', async () => {
    expect((await t.as(otherAnm).get('/api/beneficiaries')).body.beneficiaries).toHaveLength(0);
    expect((await t.as(otherAnm).get('/api/ashas')).body.ashas).toHaveLength(0);
    expect((await t.as(otherAnm).get('/api/beneficiaries/ben-geeta')).status).toBe(403);
    expect((await t.as(otherAnm).get('/api/ashas/asha-rekha/due-list')).status).toBe(403);
  });
  it("an ASHA cannot read another ASHA's beneficiary or due list", async () => {
    expect((await t.as(meena).get('/api/beneficiaries/ben-geeta')).status).toBe(403);
    expect((await t.as(meena).get('/api/ashas/asha-rekha/due-list')).status).toBe(403);
    expect((await t.as(meena).get('/api/ashas/asha-rekha/incentives')).status).toBe(403);
  });
  it('a supervisor can read an ASHA in scope', async () => {
    expect((await t.as(anm).get('/api/ashas/asha-rekha/due-list')).status).toBe(200);
  });
  it('an ASHA cannot use supervisor or admin endpoints', async () => {
    expect((await t.as(rekha).get('/api/dashboard/summary')).status).toBe(403);
    expect((await t.as(rekha).get('/api/admin/settings')).status).toBe(403);
    expect((await t.as(rekha).get('/api/alerts/stream')).status).toBe(403);
    expect((await t.as(anm).get('/api/admin/settings')).status).toBe(403);
  });
  it("shows an org tree limited to the actor's scope", async () => {
    const own = await t.as(otherAnm).get('/api/org/tree');
    expect(own.body.units.map((u: { id: string }) => u.id)).not.toContain('v-rajpur');
  });
  it("audits every read of a beneficiary's history", async () => {
    await t.as(anm).get('/api/beneficiaries/ben-geeta');
    const log = await t.as(admin).get('/api/admin/audit-log');
    const hit = log.body.entries.find(
      (e: { action: string; targetId: string }) =>
        e.action === 'beneficiary.read' && e.targetId === 'ben-geeta',
    );
    expect(hit).toBeTruthy();
    expect(JSON.stringify(hit)).not.toContain('bpSystolic'); // ids only, never health values
  });
});

describe('beneficiaries and consent', () => {
  it('registers a beneficiary idempotently and requires consent to be recorded', async () => {
    const body = { id: 'ben-new', name: 'नई महिला', category: 'pregnant', husbandName: 'कोई' };
    const a = await t.as(rekha).post('/api/beneficiaries', body);
    expect(a.status).toBe(201);
    expect(a.body.beneficiary.consentGiven).toBe(false);
    expect(a.body.beneficiary.orgPath).toEqual([
      'st-demo',
      'd-demo',
      'b-demo',
      'f-demo',
      'v-rajpur',
    ]);
    const again = await t.as(rekha).post('/api/beneficiaries', body);
    expect(again.status).toBe(200);
    expect(again.body.created).toBe(false);

    const c = await t.as(rekha).post('/api/consents', { id: 'c-new', beneficiaryId: 'ben-new' });
    expect(c.status).toBe(201);
    const after = await t.as(rekha).get('/api/beneficiaries/ben-new');
    expect(after.body.beneficiary.consentGiven).toBe(true);
    expect(
      (await t.as(rekha).post('/api/consents', { id: 'c-new', beneficiaryId: 'ben-new' })).body
        .created,
    ).toBe(false);
  });
  it("does not let an ASHA take over another ASHA's beneficiary id or record consent for her", async () => {
    expect(
      (
        await t
          .as(meena)
          .post('/api/beneficiaries', { id: 'ben-new', name: 'x', category: 'child' })
      ).status,
    ).toBe(403);
    expect(
      (await t.as(meena).post('/api/consents', { id: 'c-x', beneficiaryId: 'ben-geeta' })).status,
    ).toBe(403);
  });
  it('only ASHAs register beneficiaries', async () => {
    expect(
      (await t.as(anm).post('/api/beneficiaries', { name: 'x', category: 'child' })).status,
    ).toBe(403);
  });
  it('rejects an invalid category', async () => {
    expect(
      (await t.as(rekha).post('/api/beneficiaries', { name: 'x', category: 'alien' })).status,
    ).toBe(400);
  });
});

describe('due list', () => {
  it('lists who is overdue or due today, overdue first, and leaves out recent visits', async () => {
    const r = await t.as(rekha).get('/api/ashas/asha-rekha/due-list');
    const byId = Object.fromEntries(
      r.body.dueList.map((d: { beneficiaryId: string }) => [d.beneficiaryId, d]),
    );
    expect(Object.keys(byId).sort()).toEqual(
      ['ben-pinki', 'ben-radha', 'ben-sunita-r']
        .concat(
          // ben-new has never been visited, so it is due today (added by the registration test).
          byId['ben-new'] ? ['ben-new'] : [],
        )
        .sort(),
    );
    expect(byId['ben-geeta']).toBeUndefined(); // visited 8 days ago, monthly rhythm
    expect(byId['ben-sunita-d']).toBeUndefined(); // 12 days ago
    expect(byId['ben-radha'].overdue).toBe(true); // newborn, last visit 6 days ago, 3-day rhythm
    expect(byId['ben-sunita-r'].daysSinceLastVisit).toBe(33);
    expect(r.body.dueList[0].overdue).toBe(true);
  });
});

describe('ASHA profile (preferences and onboarding)', () => {
  it('lets an ASHA read her profile and a supervisor read it too', async () => {
    const mine = await t.as(rekha).get('/api/ashas/asha-rekha/profile');
    expect(mine.body).toMatchObject({
      userId: 'asha-rekha',
      onboarded: false,
      shortPrompts: false,
      quietMode: false,
      speechRate: 1,
    });
    expect((await t.as(anm).get('/api/ashas/asha-rekha/profile')).status).toBe(200);
  });
  it('keeps onboarding done once finished, and saves her preferences', async () => {
    const r = await t.as(rekha).patch('/api/ashas/asha-rekha/profile', {
      onboarded: true,
      quietMode: true,
      speechRate: 0.8,
    });
    expect(r.body).toMatchObject({ onboarded: true, quietMode: true, speechRate: 0.8 });
    // Onboarding cannot be un-done from the app.
    expect(
      (await t.as(rekha).patch('/api/ashas/asha-rekha/profile', { onboarded: false })).status,
    ).toBe(400);
    expect((await t.as(rekha).get('/api/ashas/asha-rekha/profile')).body.onboarded).toBe(true);
  });
  it('rejects out-of-range values', async () => {
    expect(
      (await t.as(rekha).patch('/api/ashas/asha-rekha/profile', { speechRate: 5 })).status,
    ).toBe(400);
  });
  it('lets only the ASHA herself change it: not a supervisor, not another ASHA, not another facility', async () => {
    expect(
      (await t.as(anm).patch('/api/ashas/asha-rekha/profile', { quietMode: false })).status,
    ).toBe(403);
    expect(
      (await t.as(meena).patch('/api/ashas/asha-rekha/profile', { quietMode: false })).status,
    ).toBe(403);
    expect((await t.as(meena).get('/api/ashas/asha-rekha/profile')).status).toBe(403);
    expect((await t.as(otherAnm).get('/api/ashas/asha-rekha/profile')).status).toBe(403);
  });
});
