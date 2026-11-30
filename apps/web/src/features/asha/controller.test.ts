import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BeneficiaryDto, SyncBatch, SyncResponse } from '@asha/api-client';
import { UNDO_WINDOW_MS } from '@asha/voice-core';
import type { SpeakItem } from '@asha/voice-core';
import { IdbStore } from '../../offline/store';
import { SyncEngine } from '../../offline/sync';
import { AshaController } from './controller';
import type { Init, Ports, Prefs } from './controller';

let n = 0;
const person = (
  id: string,
  name: string,
  category: BeneficiaryDto['category'],
  consentGiven = true,
): BeneficiaryDto => ({
  id,
  name,
  category,
  village: 'राजपुर',
  husbandName: null,
  consentGiven,
  ashaUserId: 'a1',
});
const PEOPLE = [
  person('b-geeta', 'गीता कुमारी', 'pregnant'),
  person('b-sunita', 'सुनीता देवी', 'pregnant'),
  person('b-radha', 'राधा देवी', 'newborn'),
  person('b-neelam', 'नीलम देवी', 'pregnant', false),
];

interface Timer {
  fn: () => void;
  at: number;
  id: number;
}

async function harness(
  over: { prefs?: Partial<Prefs>; completed?: number; online?: boolean } = {},
) {
  const store = new IdbStore(`ctl-${++n}-${Math.random()}`);
  await store.setBeneficiaries(PEOPLE);
  const clock = { t: Date.parse('2026-11-28T05:00:00.000Z') };
  const online = { value: over.online ?? true };
  const api = {
    sync: vi.fn(async (b: SyncBatch): Promise<SyncResponse> => ({
      results: {
        visits: b.visits.map((v) => ({ id: v.clientId, status: 'created' as const })),
        emergencies: b.emergencies.map((e) => ({ id: e.id, status: 'created' as const })),
        consents: b.consents.map((c) => ({ id: c.id, status: 'created' as const })),
      },
      refreshed: { beneficiaries: PEOPLE, dueList: [], alerts: [] },
    })),
    patchProfile: vi.fn(async () => ({
      userId: 'a1',
      onboarded: true,
      shortPrompts: false,
      quietMode: false,
      speechRate: 1,
      completedVisits: 0,
    })),
    patchEmergency: vi.fn(async () => ({})),
    incentives: vi.fn(async () => ({
      month: '2026-11',
      mock: true,
      tasks: [],
      completeRupees: 350,
      paidRupees: 0,
      pendingRupees: 0,
      totalRupees: 350,
    })),
  };
  const sync = new SyncEngine({
    store,
    api: { sync: api.sync },
    now: () => new Date(clock.t),
    isOnline: () => online.value,
    random: () => 0.5,
  });
  const spoken: { items: SpeakItem[]; quiet: boolean; short: boolean; rate: number }[] = [];
  const speaker = {
    speak: vi.fn(
      async (items: SpeakItem[], o: { quiet: boolean; short: boolean; rate: number }) => {
        spoken.push({ items, quiet: o.quiet, short: o.short, rate: o.rate });
        return { captions: [], spoken: true, noVoice: false };
      },
    ),
    stop: vi.fn(),
  };
  const timers: Timer[] = [];
  let timerId = 0;
  const navs: string[] = [];
  const tels: string[] = [];
  let ids = 0;
  const ports: Ports = {
    store,
    sync,
    api,
    speaker,
    nav: (p) => navs.push(p),
    tel: (x) => tels.push(x),
    now: () => new Date(clock.t),
    newId: () => `id-${++ids}`,
    isOnline: () => online.value,
    checkReachable: async () => online.value,
    setTimer: (fn, ms) => {
      const t = { fn, at: clock.t + ms, id: ++timerId };
      timers.push(t);
      return t.id;
    },
    clearTimer: (h) => {
      const i = timers.findIndex((t) => t.id === h);
      if (i >= 0) timers.splice(i, 1);
    },
  };
  const prefs: Prefs = {
    language: 'hi',
    quietMode: false,
    shortPrompts: null,
    speechRate: 1,
    onboarded: true,
    ...over.prefs,
  };
  const init: Init = {
    user: { id: 'a1', name: 'रेखा' },
    prefs,
    village: 'राजपुर',
    completedVisits: over.completed ?? 0,
    shortPromptAfterVisits: 10,
  };
  const ctl = new AshaController(ports, init);
  /** Move time forward and fire any timers that came due. */
  const advance = async (ms: number) => {
    clock.t += ms;
    for (const t of [...timers].filter((x) => x.at <= clock.t)) {
      timers.splice(timers.indexOf(t), 1);
      t.fn();
    }
    await new Promise((r) => setTimeout(r, 20));
  };
  const lastIds = () => spoken[spoken.length - 1]?.items.map((i) => i.promptId) ?? [];
  const settle = () => new Promise((r) => setTimeout(r, 5));
  return {
    ctl,
    store,
    api,
    sync,
    speaker,
    spoken,
    timers,
    navs,
    tels,
    online,
    advance,
    lastIds,
    settle,
    clock,
    init,
  };
}

const FULL = 'गीता कुमारी सात महीने बीपी 110/70 वज़न 60 किलो';

describe('onboarding', () => {
  it('greets a new user, explains the mic, asks for a practice sentence, then marks her onboarded', async () => {
    const h = await harness({ prefs: { onboarded: false } });
    await h.ctl.start();
    expect(h.lastIds()).toEqual(['onboarding_greet', 'onboarding_mic', 'onboarding_practice']);
    expect(h.ctl.getUi().caption[0]).toContain('रेखा');
    await h.ctl.utterance('मेरा नाम रेखा है');
    expect(h.lastIds()).toEqual(['onboarding_done', 'screen_home']);
    expect(await h.store.getKv<Prefs>('prefs')).toMatchObject({ onboarded: true });
    expect(h.api.patchProfile).toHaveBeenCalledWith('a1', { onboarded: true });
    expect(h.navs).toContain('/asha');
  });
  it('speaks one line when home opens for an onboarded user', async () => {
    const h = await harness();
    await h.ctl.start();
    expect(h.lastIds()).toEqual(['screen_home']);
    expect(h.ctl.getUi().phase).toBe('idle');
  });
});

describe('recording a visit', () => {
  let h: Awaited<ReturnType<typeof harness>>;
  beforeEach(async () => {
    h = await harness();
    await h.ctl.start();
  });

  it('saves on the phone the moment she says yes: card, local copy and a held outbox item', async () => {
    await h.ctl.utterance(FULL);
    expect(h.lastIds()).toEqual(['confirm_readback']);
    await h.ctl.utterance('हाँ');
    const ui = h.ctl.getUi();
    expect(ui.saved).toMatchObject({
      beneficiaryName: 'गीता कुमारी',
      synced: false,
      fields: { pregnancyMonths: 7, weightKg: 60 },
    });
    expect(ui.danger).toBeNull();
    const local = await h.store.listVisits();
    expect(local).toHaveLength(1);
    const [item] = await h.store.outboxAll();
    expect(item).toMatchObject({ kind: 'visit', state: 'queued' });
    expect(item?.holdUntil).toBe(
      new Date(Date.parse('2026-11-28T05:00:00.000Z') + UNDO_WINDOW_MS).toISOString(),
    );
    expect(h.api.sync).not.toHaveBeenCalled(); // not before the undo window closes
  });

  it('sends it after the undo window and updates the card to synced', async () => {
    await h.ctl.utterance(FULL);
    await h.ctl.utterance('हाँ');
    await h.advance(UNDO_WINDOW_MS + 100);
    expect(h.api.sync).toHaveBeenCalledTimes(1);
    expect(h.api.sync.mock.calls[0]?.[0].visits).toHaveLength(1);
    // The store clears asynchronously after the send; wait for it rather than racing it.
    await vi.waitFor(async () => expect(await h.store.outboxAll()).toEqual([]));
    expect(h.ctl.getUi().saved?.synced).toBe(true);
    expect(h.ctl.getUi().phase).toBe('saved');
  });

  it('undo inside the window removes the record before it ever leaves the phone', async () => {
    await h.ctl.utterance(FULL);
    await h.ctl.utterance('हाँ');
    await h.ctl.utterance('पिछला बदलो');
    expect(h.lastIds()).toEqual(['undone']);
    expect(h.ctl.getUi().saved).toBeNull();
    expect(await h.store.listVisits()).toEqual([]);
    expect(await h.store.outboxAll()).toEqual([]);
    expect(h.timers).toHaveLength(0);
    await h.advance(UNDO_WINDOW_MS + 100);
    expect(h.api.sync).not.toHaveBeenCalled();
  });

  it('shows a danger sign at once, on the phone, with no network at all', async () => {
    h = await harness({ online: false });
    await h.ctl.start();
    await h.ctl.utterance('गीता कुमारी सात महीने बीपी 150/100 वज़न 60 किलो पैर में सूजन है');
    await h.ctl.utterance('हाँ');
    expect(h.ctl.getUi().danger).toEqual({
      codes: ['high_bp', 'swelling_with_high_bp'],
      urgent: true,
    });
    // Offline we do not claim the ANM was told.
    expect(h.lastIds()).toEqual(['saved_offline', 'danger_urgent_offline']);
    expect(await h.store.outboxAll()).toHaveLength(1);
  });

  it('does not claim the ANM was informed when the phone shows a network but our server does not answer', async () => {
    const checks: number[] = [];
    h = await harness();
    // Replace the reachability check: the browser says online, the server is down.
    (
      h.ctl as unknown as { p: { checkReachable: (ms: number) => Promise<boolean> } }
    ).p.checkReachable = async (ms) => {
      checks.push(ms);
      return false;
    };
    await h.ctl.start();
    await h.ctl.utterance('गीता कुमारी सात महीने बीपी 150/100 वज़न 60 किलो');
    await h.ctl.utterance('हाँ');
    expect(checks).toEqual([1500]); // checked once, quickly, at the read-back
    expect(h.lastIds()).toEqual(['saved_offline', 'danger_urgent_offline']);
  });

  it('tells her the ANM was informed when it is online', async () => {
    await h.ctl.utterance('गीता कुमारी सात महीने बीपी 150/100 वज़न 60 किलो');
    await h.ctl.utterance('हाँ');
    expect(h.lastIds()).toEqual(['saved', 'danger_detected']);
  });

  it('keeps visits queued offline and delivers them when the network returns', async () => {
    h = await harness({ online: false });
    await h.ctl.start();
    await h.ctl.utterance(FULL);
    await h.ctl.utterance('हाँ');
    await h.advance(UNDO_WINDOW_MS + 100);
    expect(h.api.sync).not.toHaveBeenCalled();
    expect(await h.store.outboxAll()).toHaveLength(1);
    h.online.value = true;
    await h.sync.syncNow();
    expect(h.api.sync).toHaveBeenCalledTimes(1);
    expect(await h.store.outboxAll()).toEqual([]);
  });

  it('asks only for what is missing and shows the live card as it fills', async () => {
    await h.ctl.utterance('गीता कुमारी');
    expect(h.lastIds()).toEqual(['ask_pregnancyMonths']);
    await h.ctl.utterance('7 महीने');
    await h.ctl.utterance('120/80');
    expect(h.ctl.getUi().collecting).toMatchObject({
      name: 'गीता कुमारी',
      fields: { pregnancyMonths: 7, bpSystolic: 120 },
    });
    expect(h.lastIds()).toEqual(['ask_weightKg']);
  });

  it('corrects one field by voice', async () => {
    await h.ctl.utterance(FULL);
    await h.ctl.utterance('नहीं, वज़न 54');
    await h.ctl.utterance('हाँ');
    expect(h.ctl.getUi().saved?.fields.weightKg).toBe(54);
  });

  it('records the visit exactly once however many times she says yes', async () => {
    await h.ctl.utterance(FULL);
    await h.ctl.utterance('हाँ');
    await h.ctl.utterance('हाँ');
    expect(await h.store.listVisits()).toHaveLength(1);
  });

  it('serialises events: fast taps never interleave', async () => {
    await Promise.all([
      h.ctl.utterance('गीता कुमारी'),
      h.ctl.utterance('7 महीने'),
      h.ctl.utterance('120/80'),
      h.ctl.utterance('58'),
    ]);
    expect(h.ctl.getUi().phase).toBe('confirming');
  });
});

describe('consent', () => {
  it('asks a new woman for consent first, queues the consent record and continues', async () => {
    const h = await harness();
    await h.ctl.start();
    await h.ctl.utterance('नीलम देवी सात महीने बीपी 120/80 वज़न 55 किलो');
    expect(h.lastIds()).toEqual(['consent_ask']);
    expect(h.ctl.getUi().saved).toBeNull();
    await h.ctl.utterance('हाँ');
    expect(h.lastIds()).toEqual(['consent_recorded', 'confirm_readback']);
    const items = await h.store.outboxAll();
    expect(items.map((i) => i.kind)).toEqual(['consent']);
    expect((await h.store.getBeneficiaries()).find((b) => b.id === 'b-neelam')?.consentGiven).toBe(
      true,
    );
    await h.settle();
    expect(h.api.sync).toHaveBeenCalled(); // consent is not held
  });
  it('writes nothing when she says no', async () => {
    const h = await harness();
    await h.ctl.start();
    await h.ctl.utterance('नीलम देवी सात महीने बीपी 120/80');
    await h.ctl.utterance('नहीं');
    expect(h.lastIds()).toEqual(['consent_declined']);
    expect(await h.store.outboxAll()).toEqual([]);
    expect(h.navs[h.navs.length - 1]).toBe('/asha');
  });
});

describe('emergency', () => {
  it('opens the phone dialler for 108, queues the emergency unheld, syncs now and shows big details', async () => {
    const h = await harness();
    await h.ctl.start();
    await h.ctl.utterance('इमरजेंसी');
    expect(h.tels).toEqual(['108']);
    expect(h.lastIds()).toEqual(['emergency_calling']);
    expect(h.navs[h.navs.length - 1]).toBe('/asha/emergency');
    const [item] = await h.store.outboxAll();
    expect(item).toMatchObject({ kind: 'emergency', holdUntil: null });
    await h.settle();
    expect(h.api.sync).toHaveBeenCalledTimes(1);
    expect(h.api.sync.mock.calls[0]?.[0].emergencies).toHaveLength(1);
    const ui = h.ctl.getUi();
    expect(ui.emergency).toMatchObject({ patient: null, village: 'राजपुर' });
    expect(ui.smsSimulated).toBe(true);
    expect(ui.phase).toBe('emergency');
  });
  it('works from the big red button and with no network, still queueing it', async () => {
    const h = await harness({ online: false });
    await h.ctl.start();
    await h.ctl.intent('emergency');
    expect(h.tels).toEqual(['108']);
    expect(await h.store.outboxAll()).toHaveLength(1);
  });
  it('adds the patient when she names them, and keeps other words as details', async () => {
    const h = await harness({ online: false });
    await h.ctl.start();
    await h.ctl.utterance('इमरजेंसी');
    await h.ctl.utterance('राधा देवी');
    expect(h.ctl.getUi().emergency?.patient).toBe('राधा देवी');
    const [item] = await h.store.outboxAll();
    expect(item?.kind === 'emergency' && item.payload.beneficiaryId).toBe('b-radha');
    await h.ctl.utterance('पुराने मंदिर के पास खून बह रहा है');
    expect(h.ctl.getUi().emergency?.details).toEqual(['पुराने मंदिर के पास खून बह रहा है']);
    const [after] = await h.store.outboxAll();
    expect(after?.kind === 'emergency' && after.payload.problem).toContain('पुराने मंदिर');
  });
  it('tells the server about the patient when the emergency has already been sent', async () => {
    const h = await harness();
    await h.ctl.start();
    await h.ctl.utterance('इमरजेंसी');
    await h.settle();
    await h.sync.syncNow();
    await h.ctl.utterance('राधा देवी');
    expect(h.api.patchEmergency).toHaveBeenCalledWith('id-1', { beneficiaryId: 'b-radha' });
  });
});

describe('help, navigation and preferences', () => {
  it('uses short prompts after enough successful visits, and "पूरा बताओ" brings the full ones back for good', async () => {
    const h = await harness({ completed: 10 });
    await h.ctl.start();
    expect(h.ctl.getUi().short).toBe(true);
    expect(h.spoken[0]?.short).toBe(true);
    await h.ctl.utterance('पूरा बताओ');
    expect(h.ctl.getUi().short).toBe(false);
    expect(await h.store.getKv<Prefs>('prefs')).toMatchObject({ shortPrompts: false });
    expect(h.api.patchProfile).toHaveBeenCalledWith('a1', { shortPrompts: false });
  });
  it('speaks more slowly on "धीरे बोलो" and remembers it', async () => {
    const h = await harness();
    await h.ctl.start();
    await h.ctl.utterance('धीरे बोलो');
    expect(h.ctl.getPrefs().speechRate).toBe(0.85);
    await h.ctl.utterance('धीरे बोलो');
    await h.ctl.utterance('धीरे बोलो');
    await h.ctl.utterance('धीरे बोलो');
    expect(h.ctl.getPrefs().speechRate).toBe(0.6); // never slower than this
    expect(h.spoken[h.spoken.length - 1]?.rate).toBe(0.6);
  });
  it('quiet mode shows private details as text and tells the speaker not to say them', async () => {
    const h = await harness({ prefs: { quietMode: true } });
    await h.ctl.start();
    await h.ctl.utterance(FULL);
    const last = h.spoken[h.spoken.length - 1];
    expect(last?.quiet).toBe(true);
    expect(last?.items[0]).toMatchObject({ promptId: 'confirm_readback', sensitive: true });
    expect(h.ctl.getUi().caption[0]).toContain('वज़न 60 किलो'); // still shown, large
  });
  it('toggles quiet mode by voice and saves it', async () => {
    const h = await harness();
    await h.ctl.start();
    await h.ctl.utterance('धीरे मोड');
    expect(h.ctl.getUi().quiet).toBe(true);
    expect(await h.store.getKv<Prefs>('prefs')).toMatchObject({ quietMode: true });
  });
  it('reads the incentive total and caches it for offline use', async () => {
    const h = await harness();
    await h.ctl.start();
    await h.ctl.utterance('इस महीने मेरा कितना पैसा बना?');
    expect(h.api.incentives).toHaveBeenCalledWith('a1');
    expect(h.ctl.getUi().incentiveTotal).toBe(350);
    expect(h.navs[h.navs.length - 1]).toBe('/asha/money');
    expect(await h.store.getKv('incentiveTotal')).toBe(350);
  });
  it('falls back to the cached incentive figure with no network', async () => {
    const h = await harness({ online: false });
    await h.store.setKv('incentiveTotal', 200);
    await h.ctl.start();
    await h.ctl.intent('incentives');
    expect(h.ctl.getUi().incentiveTotal).toBe(200);
  });
  it('captions every spoken line so nothing depends on audio', async () => {
    const h = await harness();
    await h.ctl.start();
    expect(h.ctl.getUi().caption[0]).toContain('नमस्ते रेखा');
    await h.ctl.utterance('मदद');
    expect(h.ctl.getUi().caption[0]).toContain('आज की लिस्ट');
    expect(h.ctl.getUi().phase).toBe('help');
  });
  it('stops speaking at once when she taps the mic (barge-in)', async () => {
    const h = await harness();
    h.ctl.stopSpeaking();
    expect(h.speaker.stop).toHaveBeenCalled();
    expect(h.ctl.getUi().speaking).toBe(false);
  });
  it('climbs the repair ladder and offers the ANM at the end', async () => {
    const h = await harness();
    await h.ctl.start();
    await h.ctl.silence();
    await h.ctl.utterance('xyz');
    await h.ctl.utterance('xyz');
    expect(h.lastIds()).toEqual(['repair_call_anm']);
    expect(h.ctl.getUi().offerCallAnm).toBe(true);
  });
  it('switches language and uses it for the next prompt', async () => {
    const h = await harness();
    await h.ctl.start();
    await h.ctl.setLanguage('mr');
    expect(h.ctl.getUi().language).toBe('mr');
    expect(await h.store.getKv<Prefs>('prefs')).toMatchObject({ language: 'mr' });
    await h.ctl.utterance('आणीबाणी');
    expect(h.spoken[h.spoken.length - 1]?.items[0]?.promptId).toBe('emergency_calling');
  });
});

describe('keeping the screen honest about what has been sent', () => {
  it('counts a saved visit as waiting straight away, not only after the next sync', async () => {
    const h = await harness({ online: false });
    const refresh = vi.spyOn(h.sync, 'refresh');
    await h.ctl.start();
    await h.ctl.utterance('गीता कुमारी सात महीने बीपी 110/70 वज़न 60 किलो');
    await h.ctl.utterance('हाँ');
    expect(refresh).toHaveBeenCalled();
    expect(h.sync.getStatus().pending).toBe(1);
  });
  it('updates the card when a background sync delivers the visit later', async () => {
    const h = await harness({ online: false });
    await h.ctl.start();
    await h.ctl.utterance('गीता कुमारी सात महीने बीपी 110/70 वज़न 60 किलो');
    await h.ctl.utterance('हाँ');
    await h.advance(UNDO_WINDOW_MS + 100);
    expect(h.ctl.getUi().saved?.synced).toBe(false);
    h.online.value = true; // the network returns; the periodic sync (not the undo timer) delivers it
    await h.sync.syncNow();
    await h.ctl.refreshSaved();
    expect(h.ctl.getUi().saved?.synced).toBe(true);
  });
  it('removing an undone visit clears the waiting count', async () => {
    const h = await harness({ online: false });
    await h.ctl.start();
    await h.ctl.utterance('गीता कुमारी सात महीने बीपी 110/70 वज़न 60 किलो');
    await h.ctl.utterance('हाँ');
    await h.ctl.utterance('पिछला बदलो');
    expect(h.sync.getStatus().pending).toBe(0);
  });
});
