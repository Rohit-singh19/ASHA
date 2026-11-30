import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import { eq } from 'drizzle-orm';
import { alerts, ashaProfiles, users, visits } from './db/schema';
import { createTestApp, pregnancyVisit } from './testkit';
import type { TestApp } from './testkit';

let t: TestApp;
let rekha: string;
let meena: string;
let anm: string;
let admin: string;
let otherAnm: string;

beforeAll(async () => {
  t = await createTestApp();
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

describe('recording visits', () => {
  it('stores a normal visit and raises no alert', async () => {
    const r = await t.as(rekha).post('/api/visits', pregnancyVisit('v-normal'));
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ created: true, dangerCodes: [], alertId: null });
  });

  it('is idempotent by client id: sending twice stores one visit', async () => {
    const body = pregnancyVisit('v-idem');
    const first = await t.as(rekha).post('/api/visits', body);
    const second = await t.as(rekha).post('/api/visits', body);
    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.body.created).toBe(false);
    const rows = await t.ctx.db.select().from(visits).where(eq(visits.clientId, 'v-idem'));
    expect(rows).toHaveLength(1);
  });

  it('the server computes danger itself and raises the alert, whatever the client says', async () => {
    const r = await t.as(rekha).post('/api/visits', {
      ...pregnancyVisit('v-danger', { bpSystolic: 150, bpDiastolic: 100, swelling: true }),
      // A client cannot talk the server out of a danger sign.
      dangerCodes: [],
      dangerSigns: [],
    });
    expect(r.body.dangerCodes).toEqual(['high_bp', 'swelling_with_high_bp']);
    expect(r.body.alertId).toBe('alert-v-danger');
    const [alert] = await t.ctx.db.select().from(alerts).where(eq(alerts.id, 'alert-v-danger'));
    expect(alert).toMatchObject({ urgent: true, status: 'open', beneficiaryId: 'ben-geeta' });
  });

  it('marks a plain high BP as danger but not urgent', async () => {
    await t
      .as(rekha)
      .post('/api/visits', pregnancyVisit('v-bp', { bpSystolic: 145, bpDiastolic: 85 }));
    const [alert] = await t.ctx.db.select().from(alerts).where(eq(alerts.id, 'alert-v-bp'));
    expect(alert?.urgent).toBe(false);
  });

  it('rejects implausible, unknown or wrong-type fields', async () => {
    const heavy = await t
      .as(rekha)
      .post('/api/visits', pregnancyVisit('v-bad1', { weightKg: 540 }));
    expect(heavy.status).toBe(400);
    const unknown = await t
      .as(rekha)
      .post('/api/visits', pregnancyVisit('v-bad2', { shoeSize: 6 }));
    expect(unknown.status).toBe(400);
    const wrongType = await t.as(rekha).post('/api/visits', {
      ...pregnancyVisit('v-bad3'),
      visitType: 'newborn',
    });
    expect(wrongType.status).toBe(400);
    expect(wrongType.body.error.message).toContain('pregnancy');
    expect(await t.ctx.db.select().from(visits).where(eq(visits.clientId, 'v-bad1'))).toHaveLength(
      0,
    );
  });

  it('requires a valid body', async () => {
    expect((await t.as(rekha).post('/api/visits', { clientId: 'x' })).status).toBe(400);
  });

  it("does not let an ASHA record for another ASHA's beneficiary, or reuse her visit id", async () => {
    expect((await t.as(meena).post('/api/visits', pregnancyVisit('v-steal'))).status).toBe(403);
    expect((await t.as(meena).post('/api/visits', pregnancyVisit('v-normal'))).status).toBe(403);
    expect((await t.as(anm).post('/api/visits', pregnancyVisit('v-anm'))).status).toBe(403);
  });

  it('keeps corrections as new versions and never overwrites the original', async () => {
    const fix = await t.as(rekha).post('/api/visits', {
      ...pregnancyVisit('v-fix', { weightKg: 61 }),
      supersedes: 'v-normal',
    });
    expect(fix.status).toBe(201);
    const [orig] = await t.ctx.db.select().from(visits).where(eq(visits.clientId, 'v-normal'));
    const [fixed] = await t.ctx.db.select().from(visits).where(eq(visits.clientId, 'v-fix'));
    expect(orig?.fields.weightKg).toBe(60);
    expect(fixed).toMatchObject({ version: 2, supersedes: 'v-normal' });
    const missing = await t
      .as(rekha)
      .post('/api/visits', { ...pregnancyVisit('v-fix2'), supersedes: 'nope' });
    expect(missing.status).toBe(400);
  });

  it('counts completed visits and earns the incentive through the event bus (mock rates)', async () => {
    const before = (await t.as(rekha).get('/api/ashas/asha-rekha/incentives')).body;
    const [profile] = await t.ctx.db
      .select()
      .from(ashaProfiles)
      .where(eq(ashaProfiles.userId, 'asha-rekha'));
    expect(profile?.completedVisits).toBeGreaterThan(0);
    await t.as(rekha).post('/api/visits', pregnancyVisit('v-money'));
    const after = (await t.as(rekha).get('/api/ashas/asha-rekha/incentives')).body;
    expect(after.mock).toBe(true);
    expect(after.totalRupees - before.totalRupees).toBe(100);
    // Re-sending does not double-pay.
    await t.as(rekha).post('/api/visits', pregnancyVisit('v-money'));
    expect((await t.as(rekha).get('/api/ashas/asha-rekha/incentives')).body.totalRupees).toBe(
      after.totalRupees,
    );
  });

  it("lists an ASHA's own visits and a supervisor's scoped visits", async () => {
    const mine = await t.as(rekha).get('/api/visits?beneficiaryId=ben-geeta');
    expect(mine.body.visits.length).toBeGreaterThan(2);
    expect((await t.as(meena).get('/api/visits?beneficiaryId=ben-geeta')).body.visits).toHaveLength(
      0,
    );
    expect((await t.as(otherAnm).get('/api/visits')).body.visits).toHaveLength(0);
  });
});

describe('alerts', () => {
  it('shows open alerts to the ANM with names, and to the ASHA on her own visits only', async () => {
    const a = await t.as(anm).get('/api/alerts?status=open');
    const ids = a.body.alerts.map((x: { id: string }) => x.id);
    expect(ids).toContain('alert-v-danger');
    const hit = a.body.alerts.find((x: { id: string }) => x.id === 'alert-v-danger');
    expect(hit).toMatchObject({
      beneficiaryName: 'गीता कुमारी',
      ashaName: 'रेखा कुमारी',
      village: 'राजपुर',
    });
    expect((await t.as(rekha).get('/api/alerts?status=open')).body.alerts.length).toBeGreaterThan(
      0,
    );
    expect((await t.as(meena).get('/api/alerts?status=open')).body.alerts).toHaveLength(0);
    expect((await t.as(otherAnm).get('/api/alerts')).body.alerts).toHaveLength(0);
  });

  it('carries the readings behind each alert so the ANM can triage at a glance', async () => {
    const a = await t.as(anm).get('/api/alerts?status=open');
    const hit = a.body.alerts.find((x: { id: string }) => x.id === 'alert-v-danger');
    expect(hit).toMatchObject({
      category: 'pregnant',
      fields: { bpSystolic: 150, bpDiastolic: 100, swelling: true },
    });
    expect(typeof hit.visitAt).toBe('string');
  });

  it('lets a supervisor handle an alert once, and the ASHA then sees it handled', async () => {
    const h = await t.as(anm).post('/api/alerts/alert-v-danger/handle');
    expect(h.body).toMatchObject({
      changed: true,
      alert: { status: 'handled', handledBy: 'anm-sarita' },
    });
    expect((await t.as(anm).post('/api/alerts/alert-v-danger/handle')).body.changed).toBe(false);
    const mine = await t.as(rekha).get('/api/alerts');
    expect(mine.body.alerts.find((x: { id: string }) => x.id === 'alert-v-danger').status).toBe(
      'handled',
    );
  });

  it('forbids handling for an ASHA or an ANM outside the scope; 404 for unknown', async () => {
    expect((await t.as(rekha).post('/api/alerts/alert-v-bp/handle')).status).toBe(403);
    expect((await t.as(otherAnm).post('/api/alerts/alert-v-bp/handle')).status).toBe(403);
    expect((await t.as(anm).post('/api/alerts/nope/handle')).status).toBe(404);
  });

  it('audits handling', async () => {
    const log = await t.as(admin).get('/api/admin/audit-log');
    expect(log.body.entries.some((e: { action: string }) => e.action === 'alert.handle')).toBe(
      true,
    );
  });
});

describe('live stream (SSE)', () => {
  /** Open the stream on a real socket and collect event names until closed. */
  async function openStream(token: string, base: string) {
    const ctrl = new AbortController();
    const res = await fetch(`${base}/api/alerts/stream?token=${token}`, { signal: ctrl.signal });
    const events: string[] = [];
    let buf = '';
    const reader = res.body?.getReader();
    const pump = (async () => {
      try {
        for (;;) {
          const chunk = await reader?.read();
          if (!chunk || chunk.done) return;
          buf += new TextDecoder().decode(chunk.value);
          for (const m of buf.matchAll(/event: (\S+)\ndata: (.*)\n/g))
            events.push(`${m[1]} ${m[2]}`);
          buf = buf.slice(buf.lastIndexOf('\n\n') + 2);
        }
      } catch {
        /* aborted */
      }
    })();
    return { res, events, close: () => ctrl.abort(), done: pump };
  }

  it('pushes a new alert to supervisors in scope only, with ids and no health values', async () => {
    const server = t.app.listen(0);
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const mine = await openStream(anm, base);
    const other = await openStream(otherAnm, base);
    expect(mine.res.headers.get('content-type')).toContain('text/event-stream');

    await t
      .as(rekha)
      .post('/api/visits', pregnancyVisit('v-live', { bpSystolic: 160, bpDiastolic: 100 }));
    await t.as(rekha).post('/api/emergencies', { id: 'em-live' });
    await new Promise((r) => setTimeout(r, 400));

    expect(mine.events).toEqual([
      'alert.created {"id":"alert-v-live","urgent":false}',
      'emergency.raised {"id":"em-live","urgent":true}',
    ]);
    expect(other.events).toEqual([]);
    expect(mine.events.join()).not.toContain('160');
    mine.close();
    other.close();
    await Promise.all([mine.done, other.done]);
    await new Promise((r) => server.close(r));
  });

  it('refuses an ASHA and an unauthenticated caller', async () => {
    expect((await t.as(rekha).get('/api/alerts/stream')).status).toBe(403);
    const anon = await t.as('bad').get('/api/alerts/stream');
    expect(anon.status).toBe(401);
  });
});

describe('emergencies', () => {
  it('raises idempotently, shows the ANM village and names, and lets her handle it', async () => {
    const body = {
      id: 'em-1',
      beneficiaryId: 'ben-geeta',
      problem: 'तेज़ दर्द',
      landmark: 'पुराना मंदिर',
    };
    const a = await t.as(rekha).post('/api/emergencies', body);
    expect(a.status).toBe(201);
    expect((await t.as(rekha).post('/api/emergencies', body)).body.created).toBe(false);
    const list = await t.as(anm).get('/api/emergencies');
    const e = list.body.emergencies.find((x: { id: string }) => x.id === 'em-1');
    expect(e).toMatchObject({
      ashaName: 'रेखा कुमारी',
      beneficiaryName: 'गीता कुमारी',
      village: 'राजपुर',
      status: 'open',
    });
    const h = await t.as(anm).post('/api/emergencies/em-1/handle');
    expect(h.body.emergency.status).toBe('handled');
    expect((await t.as(otherAnm).post('/api/emergencies/em-1/handle')).status).toBe(403);
  });

  it('can add the patient after raising (she names them once the call is going)', async () => {
    await t.as(rekha).post('/api/emergencies', { id: 'em-2' });
    const r = await t
      .as(rekha)
      .patch('/api/emergencies/em-2', { beneficiaryId: 'ben-radha', landmark: 'स्कूल' });
    expect(r.body.emergency).toMatchObject({ beneficiaryId: 'ben-radha', landmark: 'स्कूल' });
    expect(
      (await t.as(rekha).patch('/api/emergencies/em-2', { beneficiaryId: 'ben-kamla' })).status,
    ).toBe(403);
    expect((await t.as(meena).patch('/api/emergencies/em-2', { problem: 'x' })).status).toBe(403);
  });

  it('keeps emergencies scoped', async () => {
    expect((await t.as(otherAnm).get('/api/emergencies')).body.emergencies).toHaveLength(0);
    expect((await t.as(meena).get('/api/emergencies')).body.emergencies).toHaveLength(0);
  });
});

describe('sync', () => {
  it('accepts a mixed batch, reports each item, and one bad item does not block the rest', async () => {
    const batch = {
      emergencies: [{ id: 'em-sync' }],
      consents: [{ id: 'c-sync', beneficiaryId: 'ben-radha' }],
      visits: [
        pregnancyVisit('s-1'),
        pregnancyVisit('s-bad', { weightKg: 999 }),
        pregnancyVisit('s-danger', { bpSystolic: 170, bpDiastolic: 110 }),
      ],
    };
    const r = await t.as(rekha).post('/api/sync', batch);
    expect(r.status).toBe(200);
    expect(r.body.results.visits.map((x: { status: string }) => x.status)).toEqual([
      'created',
      'rejected',
      'created',
    ]);
    expect(r.body.results.visits[1].error.code).toBe('BAD_REQUEST');
    expect(r.body.results.emergencies[0].status).toBe('created');
    expect(r.body.results.consents[0].status).toBe('created');
    expect(r.body.refreshed.beneficiaries.length).toBeGreaterThanOrEqual(5);
    expect(r.body.refreshed.alerts.some((a: { id: string }) => a.id === 'alert-s-danger')).toBe(
      true,
    );
    expect(Array.isArray(r.body.refreshed.dueList)).toBe(true);
  });

  it('is safe to resend: the same batch makes duplicates, not copies', async () => {
    const batch = {
      visits: [
        pregnancyVisit('s-1'),
        pregnancyVisit('s-danger', { bpSystolic: 170, bpDiastolic: 110 }),
      ],
    };
    const r = await t.as(rekha).post('/api/sync', batch);
    expect(r.body.results.visits.map((x: { status: string }) => x.status)).toEqual([
      'duplicate',
      'duplicate',
    ]);
    expect(
      await t.ctx.db.select().from(alerts).where(eq(alerts.visitClientId, 's-danger')),
    ).toHaveLength(1);
  });

  it('limits batch size and requires an ASHA', async () => {
    const big = { visits: Array.from({ length: 201 }, (_, i) => pregnancyVisit(`big-${i}`)) };
    expect((await t.as(rekha).post('/api/sync', big)).status).toBe(400);
    expect((await t.as(anm).post('/api/sync', {})).status).toBe(403);
  });
});

describe('dashboard', () => {
  it('summarises each ASHA for the ANM, flags low-confidence records, and labels incentives as mock', async () => {
    await t.as(rekha).post('/api/visits', { ...pregnancyVisit('v-lowconf'), confidence: 0.4 });
    const r = await t.as(anm).get('/api/dashboard/summary');
    expect(r.body.incentivesAreMock).toBe(true);
    expect(r.body.ashas.map((a: { id: string }) => a.id).sort()).toEqual([
      'asha-meena',
      'asha-poonam',
      'asha-rekha',
    ]);
    const rk = r.body.ashas.find((a: { id: string }) => a.id === 'asha-rekha');
    expect(rk.visitsToday).toBeGreaterThan(0);
    expect(rk.openAlerts).toBeGreaterThan(0);
    expect(rk.overdue).toBeGreaterThan(0);
    expect(r.body.lowConfidenceVisits.map((v: { clientId: string }) => v.clientId)).toContain(
      'v-lowconf',
    );
    expect(r.body.openEmergencies).toBeGreaterThan(0);
    expect((await t.as(otherAnm).get('/api/dashboard/summary')).body.ashas).toHaveLength(0);
  });
});
