import { evaluateDanger, hasUrgentSign, missingAskKeys, visitTypeForCategory } from '@asha/domain';
import type { LanguageCode, VisitFields } from '@asha/domain';
import type { PromptId } from '@asha/i18n';
import { matchBeneficiary, matchByContext, pickBeneficiary } from '../nlu/beneficiary';
import type { BeneficiaryRef } from '../nlu/beneficiary';
import { extractVisitFields } from '../nlu/fields';
import { detectIntent } from '../nlu/intents';
import type { Intent } from '../nlu/intents';
import { getLexicon } from '../nlu/lexicon';
import { scanNumbers } from '../nlu/numbers';
import { tokenize } from '../nlu/text';
import { summarizeVisit } from './prompts';
import type {
  DialogContext,
  DialogEffect,
  DialogEvent,
  DialogResult,
  DialogState,
  NavTarget,
  Phase,
  SpeakItem,
} from './types';

/** "Undo within 10 seconds of saving" (spec 4.4). */
export const UNDO_WINDOW_MS = 10_000;

const OVERLAYS: readonly Phase[] = ['listening', 'help', 'repair'];
/** Commands that work everywhere, including during onboarding and emergencies. */
const ALWAYS: readonly Intent[] = [
  'emergency',
  'help',
  'repeat',
  'slower',
  'stop',
  'quiet_mode',
  'full_guidance',
];
/** Questions answered yes/no rather than with a number. */
const YES_NO_KEYS = new Set(['feedingWell']);

const HELP_FOR: Partial<Record<Phase, PromptId>> = {
  idle: 'help_idle',
  collecting: 'help_collecting',
  confirming: 'help_confirming',
  undo_window: 'help_undo_window',
  saved: 'help_saved',
  emergency: 'help_emergency',
  onboarding: 'help_onboarding',
};

export function createDialogState(init: {
  lang: LanguageCode;
  userName: string;
  shortPrompts?: boolean;
  quietMode?: boolean;
}): DialogState {
  return {
    phase: 'idle',
    lang: init.lang,
    userName: init.userName,
    shortPrompts: init.shortPrompts ?? false,
    quietMode: init.quietMode ?? false,
    returnTo: null,
    beneficiary: null,
    candidates: [],
    visitType: null,
    fields: {},
    history: [],
    askKey: null,
    awaitingCorrection: false,
    pendingTexts: [],
    transcript: [],
    repairLevel: 0,
    lastSpoken: [],
    lastSaved: null,
    emergencyId: null,
  };
}

function resetVisit(s: DialogState): DialogState {
  return {
    ...s,
    beneficiary: null,
    candidates: [],
    visitType: null,
    fields: {},
    history: [],
    askKey: null,
    awaitingCorrection: false,
    pendingTexts: [],
    transcript: [],
  };
}

function pickOrdinal(text: string, lang: string, count: number): number | null {
  const lex = getLexicon(lang);
  const tokens = tokenize(text);
  for (const t of tokens) {
    const n = lex.ordinals.get(t);
    if (n && n <= count) return n;
  }
  const spans = scanNumbers(tokens, lex);
  const only = spans.length === 1 ? spans[0] : undefined;
  return only && Number.isInteger(only.value) && only.value >= 1 && only.value <= count
    ? only.value
    : null;
}

/** Everything the reducer does, threaded through one small mutable builder. */
class Turn {
  speak: SpeakItem[] = [];
  effects: DialogEffect[] = [];
  repaired = false;
  say(promptId: PromptId, vars?: SpeakItem['vars'], sensitive?: boolean): void {
    const item: SpeakItem = { promptId };
    if (vars) item.vars = vars;
    if (sensitive) item.sensitive = true;
    this.speak.push(item);
  }
  do(effect: DialogEffect): void {
    this.effects.push(effect);
  }
}

function nameVars(s: DialogState): { name: string } {
  return { name: s.beneficiary?.name ?? '' };
}

/** The question the ASHA is currently being asked, so repair can gently ask it again. */
function askAgain(s: DialogState, t: Turn): void {
  switch (s.phase) {
    case 'onboarding':
      t.say('onboarding_practice', { name: s.userName });
      break;
    case 'collecting':
      if (s.candidates.length) {
        t.say('disambiguate', { count: s.candidates.length, names: candidateNames(s.candidates) });
      } else if (s.askKey === 'consent') t.say('consent_ask', nameVars(s));
      else if (s.askKey && s.askKey !== 'who') t.say(`ask_${s.askKey}` as PromptId, nameVars(s));
      else t.say('ask_who');
      break;
    case 'confirming':
      if (s.awaitingCorrection) t.say('ask_what_wrong');
      else readBack(s, t);
      break;
    default:
      break;
  }
}

/**
 * Say how the look-alikes differ: by village if they live in different villages, otherwise
 * by husband's name, so "which one?" always has an answer she can give.
 */
function candidateNames(list: readonly BeneficiaryRef[]): string {
  const sameVillage = new Set(list.map((b) => b.village ?? '')).size === 1;
  return list
    .map((b) => {
      const extra = sameVillage ? b.husbandName : b.village;
      return extra ? `${b.name} (${extra})` : b.name;
    })
    .join(', ');
}

function readBack(s: DialogState, t: Turn): void {
  if (!s.visitType) return;
  t.say(
    'confirm_readback',
    { ...nameVars(s), summary: summarizeVisit(s.lang, s.visitType, s.fields) },
    true,
  );
}

/** Repair ladder: re-ask gently, then three spoken choices, then offer the ANM. Never blames. */
function repair(s: DialogState, t: Turn): DialogState {
  const level = Math.min(s.repairLevel + 1, 3) as 1 | 2 | 3;
  if (level === 1) {
    t.say('repair_reask');
    askAgain(s, t);
  } else if (level === 2) {
    t.say('repair_choices');
  } else {
    t.say('repair_call_anm');
    t.do({ type: 'offerCallAnm' });
  }
  t.repaired = true;
  return { ...s, phase: 'repair', returnTo: s.phase, repairLevel: level };
}

/** Ask for the next missing field, or read the visit back when nothing is missing. */
function advance(s: DialogState, t: Turn): DialogState {
  if (!s.visitType) return s;
  // Before recording anything about her, the beneficiary must have agreed (DPDP Act).
  if (s.beneficiary && s.beneficiary.consentGiven === false) {
    t.say('consent_ask', nameVars(s));
    return { ...s, phase: 'collecting', askKey: 'consent', awaitingCorrection: false };
  }
  const missing = missingAskKeys(s.visitType, s.fields);
  const next = missing[0];
  if (next) {
    t.say(`ask_${next}` as PromptId, nameVars(s));
    return { ...s, phase: 'collecting', askKey: next, awaitingCorrection: false };
  }
  readBack(s, t);
  return { ...s, phase: 'confirming', askKey: null, awaitingCorrection: false };
}

interface IngestResult {
  s: DialogState;
  progress: boolean;
  /** True when ingest already spoke (disambiguation or "who?"). */
  spoke: boolean;
}

/**
 * Take one utterance of visit data: find who it is about, extract fields, remember
 * the old values so it can be undone.
 */
function ingest(prev: DialogState, text: string, ctx: DialogContext, t: Turn): IngestResult {
  let s: DialogState = { ...prev, transcript: [...prev.transcript, text] };
  let progress = false;

  if (!s.beneficiary) {
    const pool = s.candidates.length ? s.candidates : ctx.beneficiaries;
    let chosen: BeneficiaryRef | undefined;
    let tie: BeneficiaryRef[] | undefined;
    if (s.candidates.length) {
      const n = pickOrdinal(text, s.lang, s.candidates.length);
      if (n) chosen = s.candidates[n - 1];
      if (!chosen) {
        const byContext = matchByContext(text, s.candidates);
        if (byContext.length === 1) chosen = byContext[0];
      }
    }
    if (!chosen) {
      const pick = pickBeneficiary(matchBeneficiary(text, pool, s.lang));
      if (pick.kind === 'unique') chosen = pick.match.beneficiary;
      else if (pick.kind === 'ambiguous') tie = pick.matches.map((m) => m.beneficiary);
    }
    if (chosen) {
      s = {
        ...s,
        beneficiary: chosen,
        visitType: visitTypeForCategory[chosen.category],
        candidates: [],
      };
      progress = true;
    } else if (tie) {
      t.say('disambiguate', { count: tie.length, names: candidateNames(tie) });
      return {
        s: {
          ...s,
          candidates: tie,
          pendingTexts: [...s.pendingTexts, text],
          phase: 'collecting',
          askKey: 'who',
        },
        progress: true,
        spoke: true,
      };
    } else if (Object.keys(extractVisitFields(text, s.lang).fields).length > 0) {
      // She gave numbers but no name we know: keep them and ask who it is about.
      t.say('ask_who');
      return {
        s: { ...s, pendingTexts: [...s.pendingTexts, text], phase: 'collecting', askKey: 'who' },
        progress: true,
        spoke: true,
      };
    } else {
      return { s, progress: false, spoke: false };
    }
  }

  const type = s.visitType;
  if (!type) return { s, progress, spoke: false };
  const before: VisitFields = { ...s.fields };
  const fields: VisitFields = { ...s.fields };
  let changed = false;
  const texts = [...s.pendingTexts, text];
  texts.forEach((txt, i) => {
    const last = i === texts.length - 1;
    const ex = extractVisitFields(txt, s.lang, { visitType: type, askKey: last ? s.askKey : null });
    for (const [k, v] of Object.entries(ex.fields) as [keyof VisitFields, number | boolean][]) {
      if (fields[k] !== v) {
        fields[k] = v;
        changed = true;
      }
    }
  });
  if (changed) {
    s = { ...s, fields, history: [...s.history, before] };
    progress = true;
  }
  return { s: { ...s, pendingTexts: [] }, progress, spoke: false };
}

function emergency(s: DialogState, text: string, ctx: DialogContext, t: Turn): DialogState {
  let id = s.emergencyId;
  if (s.phase !== 'emergency' || !id) {
    id = ctx.newId();
    t.do({
      type: 'raiseEmergency',
      emergencyId: id,
      beneficiaryId: s.beneficiary?.id ?? null,
      transcript: text,
    });
    t.do({ type: 'notifyAnm', emergencyId: id });
  }
  t.do({ type: 'dial', number: '108' });
  t.say('emergency_calling');
  return { ...resetVisit(s), phase: 'emergency', emergencyId: id, returnTo: null };
}

function goTo(s: DialogState, to: NavTarget, t: Turn): DialogState {
  t.do({ type: 'navigate', to });
  return { ...resetVisit(s), phase: 'idle', returnTo: null, lastSaved: null };
}

function save(s: DialogState, ctx: DialogContext, t: Turn): DialogState {
  if (!s.beneficiary || !s.visitType) return s;
  const signs = evaluateDanger(s.fields);
  const record = {
    clientId: ctx.newId(),
    beneficiaryId: s.beneficiary.id,
    visitType: s.visitType,
    fields: s.fields,
    recordedAt: ctx.nowIso,
    transcript: s.transcript.join(' | '),
    dangerSigns: signs,
  };
  t.do({ type: 'saveVisit', record });
  if (signs.length > 0) {
    t.do({
      type: 'raiseAlert',
      visitClientId: record.clientId,
      signs,
      urgent: hasUrgentSign(signs),
    });
  }
  t.do({ type: 'startUndoTimer', ms: UNDO_WINDOW_MS });
  t.say(ctx.online ? 'saved' : 'saved_offline');
  // Offline we cannot honestly say the ANM was informed, so tell her to call.
  if (signs.length > 0) t.say(ctx.online ? 'danger_detected' : 'danger_urgent_offline');
  return { ...resetVisit(s), phase: 'undo_window', lastSaved: record };
}

/** An explicit "विज़िट लिखो": start collecting even if no name was said yet. */
function startVisit(s: DialogState, text: string, ctx: DialogContext, t: Turn): DialogState {
  const fresh = { ...resetVisit(s), phase: 'collecting' as const, askKey: 'who', lastSaved: null };
  t.do({ type: 'navigate', to: 'record_visit' });
  const r = ingest(fresh, text, ctx, t);
  if (r.spoke) return r.s;
  if (r.progress) return advance(r.s, t);
  t.say('screen_record_visit');
  return r.s;
}

function interpret(
  event: DialogEvent,
  lang: string,
): { intent: Intent; confidence: number; text: string } {
  switch (event.type) {
    case 'utterance': {
      const r = detectIntent(event.text, lang);
      return { ...r, text: event.text };
    }
    case 'intent':
      return { intent: event.intent, confidence: 1, text: '' };
    default:
      return { intent: 'unknown', confidence: 0, text: '' };
  }
}

const isIdleLike = (p: Phase): boolean => p === 'idle' || p === 'saved' || p === 'undo_window';

export function dialogReducer(
  prev: DialogState,
  event: DialogEvent,
  ctx: DialogContext,
): DialogResult {
  const t = new Turn();
  let s: DialogState = { ...prev };

  // Events that are not utterances.
  if (event.type === 'start') {
    s = { ...resetVisit(s), repairLevel: 0 };
    if (!ctx.onboarded) {
      t.say('onboarding_greet', { name: s.userName });
      t.say('onboarding_mic');
      t.say('onboarding_practice', { name: s.userName });
      s.phase = 'onboarding';
    } else {
      t.say('screen_home', { name: s.userName });
      t.do({ type: 'navigate', to: 'home' });
      s.phase = 'idle';
    }
    return finish(prev, s, t);
  }
  if (event.type === 'micOpened') {
    if (s.phase !== 'listening') {
      s = {
        ...s,
        returnTo: s.phase === 'help' || s.phase === 'repair' ? s.returnTo : s.phase,
        phase: 'listening',
      };
    }
    return { state: s, speak: [], effects: [] };
  }
  if (event.type === 'undoExpired') {
    if (s.phase === 'undo_window') s = { ...s, phase: 'saved', lastSaved: null };
    else if (s.returnTo === 'undo_window') s = { ...s, returnTo: 'saved', lastSaved: null };
    return { state: s, speak: [], effects: [] };
  }

  // Overlay phases hand back to the phase underneath, then the event is handled there.
  if (OVERLAYS.includes(s.phase)) s = { ...s, phase: s.returnTo ?? 'idle', returnTo: null };

  const { intent, confidence, text } = interpret(event, s.lang);
  const silent = event.type === 'silence';
  const dictation =
    intent === 'unknown' ||
    intent === 'correction' ||
    (intent === 'record_visit' && confidence < 0.8);

  // Onboarding: the first thing she says (anything) completes the practice step.
  if (s.phase === 'onboarding' && !ALWAYS.includes(intent) && !silent) {
    t.do({ type: 'completeOnboarding' });
    t.say('onboarding_done');
    t.say('screen_home', { name: s.userName });
    t.do({ type: 'navigate', to: 'home' });
    return finish(prev, { ...s, phase: 'idle' }, t);
  }

  switch (intent) {
    case 'emergency':
      s = emergency(s, text, ctx, t);
      break;
    case 'help': {
      const id = HELP_FOR[s.phase] ?? 'help_idle';
      t.say(id);
      s = { ...s, returnTo: s.phase, phase: 'help' };
      break;
    }
    case 'repeat':
      if (s.lastSpoken.length === 0) t.say('nothing_to_repeat');
      else s.lastSpoken.forEach((i) => t.speak.push(i));
      return { state: s, speak: t.speak, effects: t.effects };
    case 'slower':
      t.do({ type: 'setSpeechRate', change: 'slower' });
      t.say('slower_ok');
      break;
    case 'stop':
      t.do({ type: 'stopSpeech' });
      t.say('stopped');
      break;
    case 'quiet_mode': {
      const on = !s.quietMode;
      t.do({ type: 'setQuietMode', on });
      t.say(on ? 'quiet_on' : 'quiet_off');
      s = { ...s, quietMode: on };
      break;
    }
    case 'full_guidance':
      t.do({ type: 'setShortPrompts', on: false });
      t.say('full_guidance_on');
      s = { ...s, shortPrompts: false };
      break;
    case 'home':
      t.say('went_home');
      s = goTo(s, 'home', t);
      break;
    case 'back':
      if (isIdleLike(s.phase) || s.phase === 'emergency') t.say('went_home');
      else t.say('went_back');
      s = goTo(s, 'home', t);
      break;
    case 'due_list':
      if (ctx.dueCount > 0) t.say('due_list_intro', { count: ctx.dueCount });
      else t.say('due_list_empty');
      t.say('screen_due_list');
      s = goTo(s, 'due_list', t);
      break;
    case 'incentives':
      if (ctx.incentiveMonthTotal === null) t.say('incentives_loading');
      else t.say('incentives_summary', { amount: ctx.incentiveMonthTotal }, true);
      t.do({ type: 'showIncentives' });
      s = goTo(s, 'incentives', t);
      break;
    case 'undo':
      s = undo(s, t);
      break;
    case 'confirm_yes':
      s = confirmYes(s, ctx, t);
      break;
    case 'confirm_no':
      s = confirmNo(s, t);
      break;
    default:
      s =
        intent === 'record_visit' && !dictation
          ? startVisit(s, text, ctx, t)
          : dictate(s, text, silent, ctx, t);
  }
  return finish(prev, s, t);
}

function undo(s: DialogState, t: Turn): DialogState {
  if (s.phase === 'undo_window' && s.lastSaved) {
    t.do({ type: 'undoSave', visitClientId: s.lastSaved.clientId });
    t.say('undone');
    return { ...s, phase: 'idle', lastSaved: null };
  }
  const last = s.history[s.history.length - 1];
  if ((s.phase === 'collecting' || s.phase === 'confirming') && last) {
    t.say('corrected');
    return advance({ ...s, fields: last, history: s.history.slice(0, -1) }, t);
  }
  t.say('undo_nothing');
  return s;
}

function confirmYes(s: DialogState, ctx: DialogContext, t: Turn): DialogState {
  if (s.phase === 'confirming') return save(s, ctx, t);
  if (s.phase === 'collecting' && s.askKey === 'consent' && s.beneficiary) {
    t.do({ type: 'recordConsent', consentId: ctx.newId(), beneficiaryId: s.beneficiary.id });
    t.say('consent_recorded');
    return advance({ ...s, beneficiary: { ...s.beneficiary, consentGiven: true } }, t);
  }
  if (s.phase === 'undo_window' || s.phase === 'saved') return s; // "ठीक है" after saving: nothing to do
  if (s.phase === 'collecting' && s.askKey && YES_NO_KEYS.has(s.askKey)) {
    return answerYesNo(s, true, t);
  }
  return repairOrIgnore(s, t);
}

function confirmNo(s: DialogState, t: Turn): DialogState {
  if (s.phase === 'collecting' && s.askKey === 'consent') {
    // No consent, no record: leave quietly, never argue.
    t.say('consent_declined');
    t.do({ type: 'navigate', to: 'home' });
    return { ...resetVisit(s), phase: 'idle' };
  }
  if (s.phase === 'confirming') {
    t.say('ask_what_wrong');
    return { ...s, awaitingCorrection: true };
  }
  if (s.phase === 'collecting' && s.askKey && YES_NO_KEYS.has(s.askKey)) {
    return answerYesNo(s, false, t);
  }
  return repairOrIgnore(s, t);
}

function answerYesNo(s: DialogState, value: boolean, t: Turn): DialogState {
  if (!s.askKey) return s;
  const key = s.askKey as keyof VisitFields;
  const next = { ...s, fields: { ...s.fields, [key]: value }, history: [...s.history, s.fields] };
  return advance(next, t);
}

function repairOrIgnore(s: DialogState, t: Turn): DialogState {
  return s.phase === 'emergency' ? s : repair(s, t);
}

/** Free speech: visit data, a name during an emergency, or something we did not understand. */
function dictate(
  s: DialogState,
  text: string,
  silent: boolean,
  ctx: DialogContext,
  t: Turn,
): DialogState {
  if (silent) return repairOrIgnore(s, t);

  if (s.phase === 'emergency') {
    const pick = pickBeneficiary(matchBeneficiary(text, ctx.beneficiaries, s.lang));
    if (pick.kind === 'unique' && s.emergencyId) {
      t.do({
        type: 'updateEmergency',
        emergencyId: s.emergencyId,
        beneficiaryId: pick.match.beneficiary.id,
      });
      t.say('emergency_patient_set', { name: pick.match.beneficiary.name }, true);
      return { ...s, beneficiary: pick.match.beneficiary };
    }
    return s;
  }

  if (isIdleLike(s.phase)) {
    const started = ingestStart(s, text, ctx, t);
    return started;
  }

  const wasConfirming = s.phase === 'confirming';
  const r = ingest(s, text, ctx, t);
  if (r.spoke) return r.s;
  if (!r.progress) return repair(s, t);
  if (wasConfirming) t.say('corrected');
  return advance(r.s, t);
}

/** From idle, free speech starts a visit only if it names someone or carries visit data. */
function ingestStart(s: DialogState, text: string, ctx: DialogContext, t: Turn): DialogState {
  const fresh = { ...resetVisit(s), phase: 'collecting' as const, askKey: 'who', lastSaved: null };
  const r = ingest(fresh, text, ctx, t);
  if (r.spoke) {
    t.do({ type: 'navigate', to: 'record_visit' });
    return r.s;
  }
  if (!r.progress) return repair(s, t);
  t.do({ type: 'navigate', to: 'record_visit' });
  return advance(r.s, t);
}

function finish(prev: DialogState, s: DialogState, t: Turn): DialogResult {
  const state: DialogState = {
    ...s,
    repairLevel: t.repaired ? s.repairLevel : 0,
    lastSpoken: t.speak.length > 0 ? t.speak : prev.lastSpoken,
  };
  return { state, speak: t.speak, effects: t.effects };
}
