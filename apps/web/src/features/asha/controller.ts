import type { ApiClient, BeneficiaryDto } from '@asha/api-client';
import type { DangerCode, LanguageCode, VisitFields } from '@asha/domain';
import {
  UNDO_WINDOW_MS,
  createDialogState,
  detectIntent,
  dialogReducer,
  matchBeneficiary,
  pickBeneficiary,
  renderPrompt,
} from '@asha/voice-core';
import type {
  BeneficiaryRef,
  DialogContext,
  DialogEffect,
  DialogEvent,
  DialogState,
  NavTarget,
  SpeakItem,
} from '@asha/voice-core';
import type { LocalVisit, Store } from '../../offline/store';
import type { SyncEngine } from '../../offline/sync';
import type { Speaker } from '../../voice/speaker';

/**
 * Runs the ASHA conversation. It owns the dialog state (a pure reducer from voice-core) and
 * performs the effects the reducer asks for: save a visit on the phone first and queue it,
 * hold it for the 10-second undo window, raise an emergency, remember her preferences.
 *
 * It knows nothing about React, the microphone or the browser: everything it touches comes
 * in through `Ports`, so the whole flow is tested without a UI (and a React Native app can
 * reuse it).
 */

export interface Prefs {
  language: LanguageCode;
  quietMode: boolean;
  /** null = automatic (short prompts after enough successful visits). */
  shortPrompts: boolean | null;
  speechRate: number;
  onboarded: boolean;
}

export interface SavedCard {
  clientId: string;
  beneficiaryId: string;
  beneficiaryName: string;
  visitType: string;
  fields: VisitFields;
  synced: boolean;
}

export interface EmergencyView {
  id: string;
  patient: string | null;
  village: string | null;
  details: string[];
}

export interface UiState {
  phase: DialogState['phase'];
  /** The question waiting for an answer ("bp", "consent", "feedingWell"...), if any. */
  asking: string | null;
  /** What the app just said, as text. Shown large and always, so nothing depends on audio. */
  caption: string[];
  /** When the caption was set (ms), so a new screen can tell a fresh reply from a stale one. */
  captionAt: number;
  /** The last thing she said (spoken or typed), so the chat can show her side of the talk. */
  heard: { text: string; at: number } | null;
  speaking: boolean;
  noVoice: boolean;
  language: LanguageCode;
  quiet: boolean;
  short: boolean;
  speechRate: number;
  /** The visit being collected, for the live picture card. */
  collecting: {
    name: string | null;
    category: string | null;
    village: string | null;
    visitType: string | null;
    fields: VisitFields;
  };
  saved: SavedCard | null;
  danger: { codes: DangerCode[]; urgent: boolean } | null;
  emergency: EmergencyView | null;
  smsSimulated: boolean;
  offerCallAnm: boolean;
  incentiveTotal: number | null;
  dueCount: number;
}

export interface Ports {
  store: Store;
  sync: Pick<SyncEngine, 'syncNow' | 'refresh'>;
  api: Pick<ApiClient, 'patchProfile' | 'patchEmergency' | 'incentives'>;
  speaker: Speaker;
  nav: (path: string) => void;
  tel: (number: string) => void;
  now: () => Date;
  newId: () => string;
  isOnline: () => boolean;
  /** A quick, real check that our server answers (not just that the phone has a network). */
  checkReachable: (timeoutMs: number) => Promise<boolean>;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
}

export interface Init {
  user: { id: string; name: string };
  prefs: Prefs;
  village: string | null;
  /** From the profile: visits she has completed, to decide when prompts get shorter. */
  completedVisits: number;
  shortPromptAfterVisits: number;
}

export const NAV_PATHS: Record<NavTarget, string> = {
  home: '/asha',
  due_list: '/asha/list',
  incentives: '/asha/money',
  record_visit: '/asha/visit',
};

const MIN_RATE = 0.6;
const RATE_STEP = 0.15;

export const toRef = (b: BeneficiaryDto): BeneficiaryRef => ({
  id: b.id,
  name: b.name,
  category: b.category,
  ...(b.village ? { village: b.village } : {}),
  ...(b.husbandName ? { husbandName: b.husbandName } : {}),
  consentGiven: b.consentGiven,
});

export class AshaController {
  private state: DialogState;
  private ui: UiState;
  private listeners = new Set<(u: UiState) => void>();
  private chain: Promise<void> = Promise.resolve();
  private undoTimer: unknown = null;
  private prefs: Prefs;

  constructor(
    private p: Ports,
    private init: Init,
  ) {
    this.prefs = { ...init.prefs };
    const short = this.effectiveShort();
    this.state = createDialogState({
      lang: this.prefs.language,
      userName: init.user.name,
      shortPrompts: short,
      quietMode: this.prefs.quietMode,
    });
    this.ui = {
      phase: this.state.phase,
      asking: null,
      caption: [],
      captionAt: 0,
      heard: null,
      speaking: false,
      noVoice: false,
      language: this.prefs.language,
      quiet: this.prefs.quietMode,
      short,
      speechRate: this.prefs.speechRate,
      collecting: { name: null, category: null, village: null, visitType: null, fields: {} },
      saved: null,
      danger: null,
      emergency: null,
      smsSimulated: false,
      offerCallAnm: false,
      incentiveTotal: null,
      dueCount: 0,
    };
  }

  private effectiveShort(): boolean {
    if (this.prefs.shortPrompts !== null) return this.prefs.shortPrompts;
    return this.init.completedVisits >= this.init.shortPromptAfterVisits;
  }

  // ---- UI subscription ---------------------------------------------------------------

  getUi(): UiState {
    return this.ui;
  }
  subscribe(l: (u: UiState) => void): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }
  private patchUi(patch: Partial<UiState>): void {
    this.ui = { ...this.ui, ...patch };
    this.listeners.forEach((l) => l(this.ui));
  }

  // ---- Events (serialised: one at a time, in order) -----------------------------------

  /** Open the app: onboarding for a new user, otherwise the home greeting. */
  start(): Promise<void> {
    return this.enqueue(() => this.run({ type: 'start' }));
  }
  utterance(text: string): Promise<void> {
    this.patchUi({ heard: { text, at: this.p.now().getTime() } });
    return this.enqueue(async () => {
      if (await this.emergencyDetail(text)) return;
      await this.run({ type: 'utterance', text });
    });
  }
  intent(intent: Extract<DialogEvent, { type: 'intent' }>['intent']): Promise<void> {
    return this.enqueue(() => this.run({ type: 'intent', intent }));
  }
  micOpened(): Promise<void> {
    return this.enqueue(() => this.run({ type: 'micOpened' }));
  }
  silence(): Promise<void> {
    return this.enqueue(() => this.run({ type: 'silence' }));
  }
  /** Barge-in: she tapped the mic while the app was talking. */
  stopSpeaking(): void {
    this.p.speaker.stop();
    this.patchUi({ speaking: false });
  }

  private enqueue(fn: () => Promise<void>): Promise<void> {
    const next = this.chain.then(fn, fn);
    this.chain = next.catch(() => {});
    return next;
  }

  /** Read the cached beneficiaries into what the dialog needs. */
  private async buildContext(): Promise<DialogContext> {
    const [people, due, money] = await Promise.all([
      this.p.store.getBeneficiaries(),
      this.p.store.getKv<unknown[]>('dueList'),
      this.p.store.getKv<number>('incentiveTotal'),
    ]);
    this.patchUi({ dueCount: due?.length ?? 0 });
    return {
      beneficiaries: people.map(toRef),
      // At the read-back we are about to say "saved" and maybe "the ANM has been informed": only
      // claim that if the server really answers right now.
      online:
        this.state.phase === 'confirming' ? await this.p.checkReachable(1500) : this.p.isOnline(),
      onboarded: this.prefs.onboarded,
      newId: this.p.newId,
      nowIso: this.p.now().toISOString(),
      dueCount: due?.length ?? 0,
      incentiveMonthTotal: money ?? null,
    };
  }

  private async run(event: DialogEvent): Promise<void> {
    const ctx = await this.buildContext();
    const result = dialogReducer(this.state, event, ctx);
    this.state = result.state;
    for (const effect of result.effects) await this.exec(effect);
    this.patchUi({
      phase: this.state.phase,
      asking: this.state.askKey,
      collecting: {
        name: this.state.beneficiary?.name ?? null,
        category: this.state.beneficiary?.category ?? null,
        village: this.state.beneficiary?.village ?? null,
        visitType: this.state.visitType,
        fields: this.state.fields,
      },
      quiet: this.state.quietMode,
      short: this.state.shortPrompts,
    });
    if (result.speak.length > 0) this.say(result.speak);
  }

  /** Show the words at once, then speak them. A later call replaces an earlier one. */
  private say(items: SpeakItem[]): void {
    const captions = items
      .map((i) => renderPrompt(this.state.lang, i, this.state.shortPrompts))
      .filter(Boolean);
    this.patchUi({
      caption: captions,
      captionAt: this.p.now().getTime(),
      speaking: true,
      noVoice: false,
    });
    void this.p.speaker
      .speak(items, {
        lang: this.state.lang,
        rate: this.prefs.speechRate,
        short: this.state.shortPrompts,
        quiet: this.state.quietMode,
      })
      .then((r) => {
        // Only the latest utterance may switch the "speaking" light off.
        if (this.ui.caption === captions)
          this.patchUi({ speaking: false, noVoice: r.noVoice && !r.spoken });
      })
      .catch(() => this.patchUi({ speaking: false }));
  }

  // ---- Effects -------------------------------------------------------------------------

  private async exec(e: DialogEffect): Promise<void> {
    switch (e.type) {
      case 'navigate':
        this.p.nav(NAV_PATHS[e.to]);
        if (e.to === 'home')
          this.patchUi({
            danger: null,
            saved: null,
            smsSimulated: false,
            offerCallAnm: false,
            emergency: null,
          });
        break;
      case 'saveVisit':
        await this.saveVisit(e.record);
        break;
      case 'raiseAlert':
        this.patchUi({ danger: { codes: e.signs.map((s) => s.code), urgent: e.urgent } });
        break;
      case 'startUndoTimer':
        if (this.undoTimer) this.p.clearTimer(this.undoTimer);
        this.undoTimer = this.p.setTimer(() => void this.undoWindowClosed(), e.ms);
        break;
      case 'undoSave':
        await this.undo(e.visitClientId);
        break;
      case 'recordConsent':
        await this.recordConsent(e.consentId, e.beneficiaryId);
        break;
      case 'raiseEmergency':
        await this.raiseEmergency(e.emergencyId, e.beneficiaryId, e.transcript);
        break;
      case 'updateEmergency':
        await this.updateEmergency(e.emergencyId, e.beneficiaryId);
        break;
      case 'dial':
        this.p.tel(e.number);
        break;
      case 'notifyAnm':
        // The prototype does not send a real SMS; the screen says so plainly.
        this.patchUi({ smsSimulated: true });
        break;
      case 'offerCallAnm':
        this.patchUi({ offerCallAnm: true });
        break;
      case 'showIncentives':
        await this.refreshIncentives();
        break;
      case 'stopSpeech':
        this.p.speaker.stop();
        break;
      case 'setSpeechRate':
        await this.savePrefs(
          { speechRate: Math.max(MIN_RATE, +(this.prefs.speechRate - RATE_STEP).toFixed(2)) },
          { speechRate: true },
        );
        break;
      case 'setQuietMode':
        await this.savePrefs({ quietMode: e.on }, { quietMode: true });
        break;
      case 'setShortPrompts':
        await this.savePrefs({ shortPrompts: e.on }, { shortPrompts: true });
        break;
      case 'completeOnboarding':
        await this.savePrefs({ onboarded: true }, { onboarded: true });
        break;
    }
  }

  private async saveVisit(
    rec: Extract<DialogEffect, { type: 'saveVisit' }>['record'],
  ): Promise<void> {
    const people = await this.p.store.getBeneficiaries();
    const name = people.find((b) => b.id === rec.beneficiaryId)?.name ?? '';
    const visit: LocalVisit = {
      clientId: rec.clientId,
      beneficiaryId: rec.beneficiaryId,
      beneficiaryName: name,
      visitType: rec.visitType,
      fields: rec.fields,
      recordedAt: rec.recordedAt,
      dangerCodes: rec.dangerSigns.map((s) => s.code),
      synced: false,
    };
    // Phone first, network second: the record exists the moment she says "yes".
    await this.p.store.putVisit(visit);
    await this.p.store.outboxPut({
      id: rec.clientId,
      kind: 'visit',
      payload: {
        clientId: rec.clientId,
        beneficiaryId: rec.beneficiaryId,
        visitType: rec.visitType,
        fields: rec.fields,
        recordedAt: rec.recordedAt,
      },
      createdAt: this.p.now().toISOString(),
      // Held for the undo window so "पिछला बदलो" can still remove it before it leaves the phone.
      holdUntil: new Date(this.p.now().getTime() + UNDO_WINDOW_MS).toISOString(),
      attempts: 0,
      nextAttemptAt: null,
      state: 'queued',
    });
    // Count it as waiting now, so the sync badge never says "all sent" about a record still here.
    await this.p.sync.refresh();
    this.patchUi({
      saved: {
        clientId: rec.clientId,
        beneficiaryId: rec.beneficiaryId,
        beneficiaryName: name,
        visitType: rec.visitType,
        fields: rec.fields,
        synced: false,
      },
      danger: null,
    });
  }

  /**
   * A background sync may have delivered the visit since the card was drawn: re-read it, so the
   * card never says "waiting to send" about something the server already has.
   */
  async refreshSaved(): Promise<void> {
    const saved = this.ui.saved;
    if (!saved) return;
    const v = await this.p.store.getVisit(saved.clientId);
    if (v && v.synced !== saved.synced) this.patchUi({ saved: { ...saved, synced: v.synced } });
  }

  /** The 10 seconds are up: the visit is final and can leave the phone. */
  private async undoWindowClosed(): Promise<void> {
    this.undoTimer = null;
    await this.enqueue(() => this.run({ type: 'undoExpired' }));
    await this.p.sync.syncNow();
    await this.refreshSaved();
  }

  private async undo(clientId: string): Promise<void> {
    if (this.undoTimer) this.p.clearTimer(this.undoTimer);
    this.undoTimer = null;
    await this.p.store.deleteVisit(clientId);
    await this.p.store.outboxRemove(clientId);
    await this.p.sync.refresh();
    this.patchUi({ saved: null, danger: null });
  }

  private async recordConsent(consentId: string, beneficiaryId: string): Promise<void> {
    await this.p.store.outboxPut({
      id: consentId,
      kind: 'consent',
      payload: { id: consentId, beneficiaryId, givenAt: this.p.now().toISOString() },
      createdAt: this.p.now().toISOString(),
      holdUntil: null,
      attempts: 0,
      nextAttemptAt: null,
      state: 'queued',
    });
    await this.p.sync.refresh();
    // Remember locally straight away, so she is not asked again before the server answers.
    const people = await this.p.store.getBeneficiaries();
    await this.p.store.setBeneficiaries(
      people.map((b) => (b.id === beneficiaryId ? { ...b, consentGiven: true } : b)),
    );
    void this.p.sync.syncNow();
  }

  private async raiseEmergency(
    id: string,
    beneficiaryId: string | null,
    transcript: string,
  ): Promise<void> {
    const people = await this.p.store.getBeneficiaries();
    const patient = beneficiaryId
      ? (people.find((b) => b.id === beneficiaryId)?.name ?? null)
      : null;
    await this.p.store.outboxPut({
      id,
      kind: 'emergency',
      payload: {
        id,
        beneficiaryId,
        problem: transcript.slice(0, 500),
        raisedAt: this.p.now().toISOString(),
      },
      createdAt: this.p.now().toISOString(),
      holdUntil: null, // an emergency never waits
      attempts: 0,
      nextAttemptAt: null,
      state: 'queued',
    });
    this.patchUi({
      emergency: { id, patient, village: this.init.village, details: [] },
      smsSimulated: false,
    });
    void this.p.sync.syncNow();
    this.p.nav('/asha/emergency');
  }

  private async updateEmergency(id: string, beneficiaryId: string): Promise<void> {
    const people = await this.p.store.getBeneficiaries();
    const name = people.find((b) => b.id === beneficiaryId)?.name ?? null;
    const em = this.ui.emergency;
    if (em && em.id === id) this.patchUi({ emergency: { ...em, patient: name } });
    const queued = await this.p.store.outboxGet(id);
    if (queued && queued.kind === 'emergency') {
      // Not sent yet: just correct the queued copy.
      await this.p.store.outboxPut({ ...queued, payload: { ...queued.payload, beneficiaryId } });
    } else if (this.p.isOnline()) {
      await this.p.api.patchEmergency(id, { beneficiaryId }).catch(() => {});
    }
  }

  /**
   * During an emergency, anything she says that is not a command or a patient's name is
   * a detail for the ANM (where, what happened). Kept on screen and sent along.
   */
  private async emergencyDetail(text: string): Promise<boolean> {
    if (this.state.phase !== 'emergency' || !this.ui.emergency) return false;
    // Only a real command ("होम", "मदद") passes through. Words that merely sound like visit
    // data ("खून बह रहा है") are exactly what a detail is made of.
    const heard = detectIntent(text, this.state.lang);
    if (heard.intent !== 'unknown' && heard.confidence >= 0.8) return false;
    const people = (await this.p.store.getBeneficiaries()).map(toRef);
    if (pickBeneficiary(matchBeneficiary(text, people, this.state.lang)).kind !== 'none')
      return false;
    const em = this.ui.emergency;
    this.patchUi({ emergency: { ...em, details: [...em.details, text.slice(0, 300)] } });
    const queued = await this.p.store.outboxGet(em.id);
    if (queued && queued.kind === 'emergency') {
      await this.p.store.outboxPut({
        ...queued,
        payload: {
          ...queued.payload,
          problem: [queued.payload.problem, text].filter(Boolean).join(' | ').slice(0, 500),
        },
      });
    } else if (this.p.isOnline()) {
      await this.p.api.patchEmergency(em.id, { problem: text.slice(0, 500) }).catch(() => {});
    }
    return true;
  }

  private async refreshIncentives(): Promise<void> {
    if (this.p.isOnline()) {
      try {
        const s = await this.p.api.incentives(this.init.user.id);
        await this.p.store.setKv('incentiveTotal', s.totalRupees);
        await this.p.store.setKv('incentives', s);
        this.patchUi({ incentiveTotal: s.totalRupees });
        return;
      } catch {
        /* fall through to the cached figure */
      }
    }
    const cached = await this.p.store.getKv<number>('incentiveTotal');
    this.patchUi({ incentiveTotal: cached ?? null });
  }

  // ---- Preferences ----------------------------------------------------------------------

  private async savePrefs(patch: Partial<Prefs>, remote: Record<string, boolean>): Promise<void> {
    this.prefs = { ...this.prefs, ...patch };
    await this.p.store.setKv('prefs', this.prefs);
    this.patchUi({ speechRate: this.prefs.speechRate });
    if (!this.p.isOnline()) return;
    // Best effort: the phone is the source of truth for her own settings.
    const body: Record<string, unknown> = {};
    if (remote['speechRate']) body['speechRate'] = this.prefs.speechRate;
    if (remote['quietMode']) body['quietMode'] = this.prefs.quietMode;
    if (remote['shortPrompts'] && this.prefs.shortPrompts !== null)
      body['shortPrompts'] = this.prefs.shortPrompts;
    if (remote['onboarded']) body['onboarded'] = true;
    await this.p.api.patchProfile(this.init.user.id, body).catch(() => {});
  }

  /** Switch language by voice or by the big language buttons. */
  async setLanguage(language: LanguageCode): Promise<void> {
    await this.enqueue(async () => {
      this.prefs = { ...this.prefs, language };
      await this.p.store.setKv('prefs', this.prefs);
      this.state = { ...this.state, lang: language };
      this.patchUi({ language });
    });
  }

  /** Say a short line in the chosen language, so the language buttons play a sample. */
  sample(): Promise<void> {
    return this.enqueue(async () => this.say([{ promptId: 'listening' }]));
  }

  /** Settings screen changes. */
  updatePrefs(patch: Partial<Prefs>): Promise<void> {
    return this.enqueue(async () => {
      await this.savePrefs(patch, {
        speechRate: 'speechRate' in patch,
        shortPrompts: 'shortPrompts' in patch,
        quietMode: 'quietMode' in patch,
      });
      const short = this.effectiveShort();
      this.state = { ...this.state, shortPrompts: short, quietMode: this.prefs.quietMode };
      this.patchUi({ short, quiet: this.prefs.quietMode });
    });
  }

  /** First name, for the greeting ("नमस्ते रेखा"). */
  getUserName(): string {
    return this.init.user.name.split(' ')[0] ?? this.init.user.name;
  }

  getPrefs(): Prefs {
    return this.prefs;
  }
}
