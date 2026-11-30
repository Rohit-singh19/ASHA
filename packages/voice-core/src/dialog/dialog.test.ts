import { describe, expect, it } from 'vitest';
import { PROMPT_IDS } from '@asha/i18n';
import type { BeneficiaryRef } from '../nlu/beneficiary';
import { renderPrompt, shouldUseShortPrompts, summarizeVisit } from './prompts';
import { createDialogState, dialogReducer } from './reducer';
import type { DialogContext, DialogEvent, DialogResult, DialogState, SpeakItem } from './types';

const people: BeneficiaryRef[] = [
  { id: 'b1', name: 'सुनीता देवी', category: 'pregnant', village: 'राजपुर' },
  { id: 'b2', name: 'सुनिता देवी', category: 'pregnant', village: 'शिवपुर' },
  { id: 'b3', name: 'गीता कुमारी', category: 'pregnant', village: 'राजपुर' },
  { id: 'b4', name: 'राधा देवी', category: 'newborn', village: 'राजपुर' },
];

let idCounter = 0;
const ctx = (over: Partial<DialogContext> = {}): DialogContext => ({
  beneficiaries: people,
  online: true,
  onboarded: true,
  newId: () => `id${++idCounter}`,
  nowIso: '2026-11-28T10:00:00.000Z',
  dueCount: 3,
  incentiveMonthTotal: 1250,
  ...over,
});

/** Run a script of events and keep every result, like a golden conversation. */
function run(
  events: (string | DialogEvent)[],
  opts: { state?: DialogState; ctx?: DialogContext } = {},
) {
  let state = opts.state ?? createDialogState({ lang: 'hi', userName: 'सुनीता' });
  const c = opts.ctx ?? ctx();
  const results: DialogResult[] = [];
  for (const e of events) {
    const ev: DialogEvent = typeof e === 'string' ? { type: 'utterance', text: e } : e;
    const r = dialogReducer(state, ev, c);
    state = r.state;
    results.push(r);
  }
  return { state, results, last: results[results.length - 1] as DialogResult };
}

const ids = (items: SpeakItem[]) => items.map((i) => i.promptId);
const effectTypes = (r: DialogResult) => r.effects.map((e) => e.type);

describe('start and onboarding', () => {
  it('greets and explains the mic for a new user, then asks for a practice sentence', () => {
    const { last, state } = run([{ type: 'start' }], { ctx: ctx({ onboarded: false }) });
    expect(ids(last.speak)).toEqual(['onboarding_greet', 'onboarding_mic', 'onboarding_practice']);
    expect(state.phase).toBe('onboarding');
  });
  it('completes onboarding after the practice sentence and encourages her', () => {
    const { last, state } = run([{ type: 'start' }, 'मेरा नाम सुनीता है'], {
      ctx: ctx({ onboarded: false }),
    });
    expect(ids(last.speak)).toEqual(['onboarding_done', 'screen_home']);
    expect(effectTypes(last)).toContain('completeOnboarding');
    expect(state.phase).toBe('idle');
  });
  it('speaks one line when home opens', () => {
    const { last } = run([{ type: 'start' }]);
    expect(ids(last.speak)).toEqual(['screen_home']);
    expect(last.speak[0]?.vars).toEqual({ name: 'सुनीता' });
  });
});

describe('golden conversation: a visit with a danger sign', () => {
  it('collects, asks only what is missing, reads back, saves, alerts and opens the undo window', () => {
    const { results, state } = run([
      'सुनीता देवी राजपुर, सात महीने, बीपी 130/90, पैर में सूजन है।',
      'चौवन',
      'हाँ',
    ]);
    // 1. Name + months + BP + swelling heard; only weight is missing.
    expect(ids(results[0]?.speak ?? [])).toEqual(['ask_weightKg']);
    // 2. A bare number answers the weight question; then read-back.
    expect(ids(results[1]?.speak ?? [])).toEqual(['confirm_readback']);
    expect(results[1]?.speak[0]?.sensitive).toBe(true);
    expect(results[1]?.speak[0]?.vars?.summary).toContain('वज़न 54 किलो');
    // 3. Yes saves.
    const save = results[2];
    expect(ids(save?.speak ?? [])).toEqual(['saved', 'danger_detected']);
    expect(effectTypes(save as DialogResult)).toEqual([
      'saveVisit',
      'raiseAlert',
      'startUndoTimer',
    ]);
    const rec = (
      save?.effects[0] as { type: 'saveVisit'; record: { fields: Record<string, unknown> } }
    ).record;
    expect(rec.fields).toEqual({
      pregnancyMonths: 7,
      bpSystolic: 130,
      bpDiastolic: 90,
      swelling: true,
      weightKg: 54,
    });
    expect(state.phase).toBe('undo_window');
  });
  it('tells her to call the ANM when a danger sign is found offline', () => {
    const { last } = run(['सुनीता देवी राजपुर सात महीने बीपी 150/100 वज़न 54 किलो', 'हाँ'], {
      ctx: ctx({ online: false }),
    });
    expect(ids(last.speak)).toEqual(['saved_offline', 'danger_urgent_offline']);
  });
  it('raises no alert for a normal visit', () => {
    const { last } = run(['गीता कुमारी सात महीने बीपी 110/70 वज़न 60 किलो', 'हाँ']);
    expect(ids(last.speak)).toEqual(['saved']);
    expect(effectTypes(last)).toEqual(['saveVisit', 'startUndoTimer']);
  });
  it('re-runs danger rules on the saved fields, not on what was said first', () => {
    const { last } = run([
      'गीता कुमारी सात महीने बीपी 110/70 वज़न 60 किलो',
      'नहीं, बीपी 150/100',
      'हाँ',
    ]);
    expect(ids(last.speak)).toContain('danger_detected');
  });
});

describe('collecting, correcting and undoing', () => {
  const full = 'गीता कुमारी सात महीने बीपी 110/70 वज़न 60 किलो';
  it('asks BP, weight and months one at a time when only a name is given', () => {
    const { results } = run(['गीता कुमारी', '7 महीने', '120/80', '58']);
    expect(ids(results.flatMap((r) => r.speak))).toEqual([
      'ask_pregnancyMonths',
      'ask_bp',
      'ask_weightKg',
      'confirm_readback',
    ]);
  });
  it('corrects one field from "नहीं, वज़न 54" and reads back again', () => {
    const { results, state } = run([full, 'नहीं', 'नहीं, वज़न 54']);
    expect(ids(results[1]?.speak ?? [])).toEqual(['ask_what_wrong']);
    expect(ids(results[2]?.speak ?? [])).toEqual(['corrected', 'confirm_readback']);
    expect(state.fields.weightKg).toBe(54);
    expect(state.fields.bpSystolic).toBe(110);
  });
  it('undoes the last change while confirming', () => {
    const { state, last } = run([full, 'नहीं, वज़न 54', 'पिछला बदलो']);
    expect(state.fields.weightKg).toBe(60);
    expect(ids(last.speak)).toEqual(['corrected', 'confirm_readback']);
  });
  it('undoes a saved visit within the undo window', () => {
    const { results, state } = run([full, 'हाँ', 'पिछला बदलो']);
    const saved = results[1]?.effects.find((e) => e.type === 'saveVisit') as {
      record: { clientId: string };
    };
    const undo = results[2];
    expect(ids(undo?.speak ?? [])).toEqual(['undone']);
    expect(undo?.effects).toEqual([{ type: 'undoSave', visitClientId: saved.record.clientId }]);
    expect(state.phase).toBe('idle');
  });
  it('closes the undo window when the timer expires', () => {
    const { state, last } = run([full, 'हाँ', { type: 'undoExpired' }, 'पिछला बदलो']);
    expect(state.phase).toBe('saved');
    expect(ids(last.speak)).toEqual(['undo_nothing']);
  });
  it('has nothing to undo at the start of a visit', () => {
    const { last } = run(['गीता कुमारी', 'पिछला बदलो']);
    expect(ids(last.speak)).toEqual(['undo_nothing']);
  });
  it('asks about feeding for a newborn and takes a yes/no answer', () => {
    const { results } = run(['राधा देवी', '5 दिन', '3 किलो', 'नहीं', 'हाँ']);
    const spoken = ids(results.flatMap((r) => r.speak));
    expect(spoken).toEqual([
      'ask_ageDays',
      'ask_weightKg',
      'ask_feedingWell',
      'confirm_readback',
      'saved',
      'danger_detected',
    ]);
  });
  it('keeps data she gave before we knew who it was about', () => {
    const { results, state } = run(['बीपी 120/80 वज़न 55 किलो सात महीने', 'गीता कुमारी']);
    expect(ids(results[0]?.speak ?? [])).toEqual(['ask_who']);
    expect(ids(results[1]?.speak ?? [])).toEqual(['confirm_readback']);
    expect(state.fields).toMatchObject({ bpSystolic: 120, weightKg: 55, pregnancyMonths: 7 });
  });
});

describe('near-duplicate names', () => {
  it('asks which one when two names sound the same', () => {
    const { last } = run(['सुनीता देवी का बीपी 130/90']);
    expect(ids(last.speak)).toEqual(['disambiguate']);
    expect(last.speak[0]?.vars?.count).toBe(2);
    expect(String(last.speak[0]?.vars?.names)).toContain('राजपुर');
    expect(String(last.speak[0]?.vars?.names)).toContain('शिवपुर');
  });
  it('lets her pick by ordinal and then uses the data she already gave', () => {
    const { state, last } = run(['सुनीता देवी का बीपी 130/90', 'दूसरी']);
    expect(state.beneficiary?.id).toBe('b2');
    expect(state.fields.bpSystolic).toBe(130);
    expect(ids(last.speak)).toEqual(['ask_pregnancyMonths']);
  });
  it('lets her pick by village name', () => {
    const { state } = run(['सुनीता देवी', 'राजपुर']);
    expect(state.beneficiary?.id).toBe('b1');
  });
});

describe('emergency', () => {
  it('raises, dials 108 and notifies the ANM immediately', () => {
    const { last, state } = run(['इमरजेंसी']);
    expect(ids(last.speak)).toEqual(['emergency_calling']);
    expect(effectTypes(last)).toEqual(['raiseEmergency', 'notifyAnm', 'dial']);
    expect(last.effects.find((e) => e.type === 'dial')).toEqual({ type: 'dial', number: '108' });
    expect(state.phase).toBe('emergency');
  });
  it('works from the middle of a visit, from onboarding and from a button', () => {
    expect(run(['गीता कुमारी', 'ambulance chahiye']).state.phase).toBe('emergency');
    expect(
      run([{ type: 'start' }, 'emergency'], { ctx: ctx({ onboarded: false }) }).state.phase,
    ).toBe('emergency');
    expect(run([{ type: 'intent', intent: 'emergency' }]).state.phase).toBe('emergency');
  });
  it('attaches the patient when she names them, without raising a second emergency', () => {
    const { last } = run(['इमरजेंसी', 'गीता कुमारी']);
    expect(effectTypes(last)).toEqual(['updateEmergency']);
    expect(ids(last.speak)).toEqual(['emergency_patient_set']);
  });
  it('does not raise a duplicate emergency when she says it twice', () => {
    const { last } = run(['इमरजेंसी', 'इमरजेंसी']);
    expect(effectTypes(last)).toEqual(['dial']);
  });
  it('leaves the emergency screen on "होम"', () => {
    expect(run(['इमरजेंसी', 'होम']).state.phase).toBe('idle');
  });
});

describe('navigation and help', () => {
  it('reads the due list', () => {
    const { last } = run(['आज किस घर जाना है?']);
    expect(ids(last.speak)).toEqual(['due_list_intro', 'screen_due_list']);
    expect(last.effects).toEqual([{ type: 'navigate', to: 'due_list' }]);
  });
  it('reads incentives and marks the amount private', () => {
    const { last } = run(['इस महीने मेरा कितना पैसा बना?']);
    expect(last.speak[0]).toMatchObject({
      promptId: 'incentives_summary',
      vars: { amount: 1250 },
      sensitive: true,
    });
  });
  it('goes home and abandons a half-finished visit', () => {
    const { state } = run(['गीता कुमारी', 'होम']);
    expect(state.phase).toBe('idle');
    expect(state.beneficiary).toBeNull();
  });
  it('explains the current screen on help, then returns to it', () => {
    const { results, state } = run(['गीता कुमारी', 'मदद', '7 महीने']);
    expect(ids(results[1]?.speak ?? [])).toEqual(['help_collecting']);
    expect(results[1]?.state.phase).toBe('help');
    expect(ids(results[2]?.speak ?? [])).toEqual(['ask_bp']);
    expect(state.phase).toBe('collecting');
  });
  it('repeats the last thing it said', () => {
    const { last } = run(['गीता कुमारी', 'फिर से बोलो']);
    expect(ids(last.speak)).toEqual(['ask_pregnancyMonths']);
  });
  it('says there is nothing to repeat at the start', () => {
    expect(ids(run(['फिर से बोलो']).last.speak)).toEqual(['nothing_to_repeat']);
  });
  it('slows down speech and toggles quiet mode', () => {
    expect(run(['धीरे बोलो']).last.effects).toEqual([{ type: 'setSpeechRate', change: 'slower' }]);
    const q = run(['धीरे मोड', 'धीरे मोड']);
    expect(ids(q.results[0]?.speak ?? [])).toEqual(['quiet_on']);
    expect(ids(q.results[1]?.speak ?? [])).toEqual(['quiet_off']);
  });
  it('restores full guidance on "पूरा बताओ"', () => {
    const s = createDialogState({ lang: 'hi', userName: 'x', shortPrompts: true });
    const { state, last } = run(['पूरा बताओ'], { state: s });
    expect(state.shortPrompts).toBe(false);
    expect(last.effects).toEqual([{ type: 'setShortPrompts', on: false }]);
  });
  it('stops speech on "रुको"', () => {
    expect(effectTypes(run(['रुको']).last)).toContain('stopSpeech');
  });
  it('handles big-button intents the same as speech', () => {
    expect(run([{ type: 'intent', intent: 'due_list' }]).last.effects).toEqual([
      { type: 'navigate', to: 'due_list' },
    ]);
  });
  it('tracks the mic opening as an overlay and returns to the phase underneath', () => {
    const { state } = run(['गीता कुमारी', { type: 'micOpened' }, '7 महीने']);
    expect(state.phase).toBe('collecting');
    expect(state.fields.pregnancyMonths).toBe(7);
  });
});

describe('repair ladder', () => {
  it('re-asks gently, then offers three choices, then offers to call the ANM', () => {
    const { results } = run(['अअअ बबब', 'कुछ नहीं समझा', 'ccc ddd']);
    expect(ids(results[0]?.speak ?? [])).toEqual(['repair_reask']);
    expect(ids(results[1]?.speak ?? [])).toEqual(['repair_choices']);
    expect(ids(results[2]?.speak ?? [])).toEqual(['repair_call_anm']);
    expect(effectTypes(results[2] as DialogResult)).toEqual(['offerCallAnm']);
  });
  it('treats silence as not heard, never as an error', () => {
    expect(ids(run([{ type: 'silence' }]).last.speak)).toEqual(['repair_reask']);
  });
  it('re-asks the current question during a visit', () => {
    const { last } = run(['गीता कुमारी', 'xyz qrs']);
    expect(ids(last.speak)).toEqual(['repair_reask', 'ask_pregnancyMonths']);
  });
  it('resets the ladder after she is understood', () => {
    const { results } = run(['xyz', { type: 'micOpened' }, 'आज की लिस्ट', 'xyz']);
    expect(ids(results[3]?.speak ?? [])).toEqual(['repair_reask']);
  });
  it('climbs the ladder even though the mic opens between attempts', () => {
    const { results } = run(['xyz', { type: 'micOpened' }, 'xyz', { type: 'micOpened' }, 'xyz']);
    expect(ids(results[4]?.speak ?? [])).toEqual(['repair_call_anm']);
  });
  it('lets her escape the ladder with a choice', () => {
    const { state } = run(['xyz', 'xyz', 'विज़िट लिखनी है']);
    expect(state.phase).toBe('collecting');
  });
  it('rejects a mis-heard impossible value instead of saving it', () => {
    const { state } = run(['गीता कुमारी सात महीने बीपी 110/70 वज़न 6000 किलो']);
    expect(state.fields.weightKg).toBeUndefined();
    expect(state.phase).not.toBe('confirming');
  });
});

describe('Marathi', () => {
  it('runs a visit in Marathi', () => {
    const state = createDialogState({ lang: 'mr', userName: 'सुनीता' });
    const { results } = run(['गीता कुमारी सात महिने बीपी 110 बाय 70', 'वजन चोपन्न किलो', 'हो'], {
      state,
    });
    expect(ids(results[0]?.speak ?? [])).toEqual(['ask_weightKg']);
    expect(ids(results[1]?.speak ?? [])).toEqual(['confirm_readback']);
    expect(ids(results[2]?.speak ?? [])).toEqual(['saved']);
    expect(renderPrompt('mr', results[0]?.speak[0] as SpeakItem, false)).toBe(
      'गीता कुमारी यांचे वजन किती होते?',
    );
  });
  it('handles an emergency word in Marathi', () => {
    expect(
      run(['आणीबाणी'], { state: createDialogState({ lang: 'mr', userName: 'x' }) }).state.phase,
    ).toBe('emergency');
  });
});

describe('prompts', () => {
  it('has Hindi text for every prompt id', () => {
    for (const id of PROMPT_IDS)
      expect(
        renderPrompt(
          'hi',
          { promptId: id, vars: { name: 'क', count: 1, names: 'क', summary: 'क', amount: 1 } },
          false,
        ),
      ).not.toBe('');
  });
  it('fills placeholders and uses short text when asked', () => {
    const item: SpeakItem = { promptId: 'ask_weightKg', vars: { name: 'गीता' } };
    expect(renderPrompt('hi', item, false)).toBe('गीता का वज़न कितना था?');
    expect(renderPrompt('hi', item, true)).toBe('वज़न कितना था?');
  });
  it('falls back to Hindi for a Marathi prompt that is not translated yet', () => {
    expect(renderPrompt('mr', { promptId: 'help_idle' }, false)).toBe(
      renderPrompt('hi', { promptId: 'help_idle' }, false),
    );
  });
  it('switches to short prompts after 10 visits', () => {
    expect(shouldUseShortPrompts(9)).toBe(false);
    expect(shouldUseShortPrompts(10)).toBe(true);
    expect(shouldUseShortPrompts(3, 3)).toBe(true);
  });
  it('summarises a visit in the user language', () => {
    expect(
      summarizeVisit('hi', 'pregnancy', {
        pregnancyMonths: 7,
        bpSystolic: 130,
        bpDiastolic: 90,
        weightKg: 54,
        swelling: true,
      }),
    ).toBe('7 महीने, बीपी 130 बाय 90, वज़न 54 किलो, पैर में सूजन');
    expect(summarizeVisit('hi', 'newborn', { ageDays: 5, weightKg: 3, feedingWell: false })).toBe(
      '5 दिन, वज़न 3 किलो, दूध नहीं पी रहा',
    );
  });
});

describe('beneficiary consent (DPDP Act)', () => {
  const newWoman: BeneficiaryRef = {
    id: 'b9',
    name: 'नीलम देवी',
    category: 'pregnant',
    village: 'राजपुर',
    consentGiven: false,
  };
  const withNew = () => ({ ctx: ctx({ beneficiaries: [...people, newWoman] }) });

  it('asks for consent before collecting anything about a woman who has not agreed', () => {
    const { last, state } = run(['नीलम देवी सात महीने बीपी 120/80'], withNew());
    expect(ids(last.speak)).toEqual(['consent_ask']);
    expect(last.speak[0]?.vars).toEqual({ name: 'नीलम देवी' });
    expect(state.askKey).toBe('consent');
    // What she already said is kept, not lost.
    expect(state.fields).toMatchObject({ pregnancyMonths: 7, bpSystolic: 120 });
  });
  it('records consent on yes and carries on with the visit', () => {
    const { results, state } = run(['नीलम देवी सात महीने बीपी 120/80', 'हाँ'], withNew());
    expect(ids(results[1]?.speak ?? [])).toEqual(['consent_recorded', 'ask_weightKg']);
    expect(results[1]?.effects).toEqual([
      { type: 'recordConsent', consentId: expect.any(String), beneficiaryId: 'b9' },
    ]);
    expect(state.beneficiary?.consentGiven).toBe(true);
  });
  it('stops politely on no and writes nothing down', () => {
    const { results, state } = run(['नीलम देवी सात महीने बीपी 120/80', 'नहीं'], withNew());
    expect(ids(results[1]?.speak ?? [])).toEqual(['consent_declined']);
    expect(effectTypesOf(results[1])).toEqual(['navigate']);
    expect(state.phase).toBe('idle');
    expect(state.fields).toEqual({});
  });
  it('asks again, gently, if the answer was not understood', () => {
    const { last } = run(['नीलम देवी', 'xyz qrs'], withNew());
    expect(ids(last.speak)).toEqual(['repair_reask', 'consent_ask']);
  });
  it('never asks a woman who has already agreed', () => {
    const { last } = run(['गीता कुमारी'], {
      ctx: ctx({ beneficiaries: people.map((p) => ({ ...p, consentGiven: true })) }),
    });
    expect(ids(last.speak)).toEqual(['ask_pregnancyMonths']);
  });
});

function effectTypesOf(r: DialogResult | undefined): string[] {
  return (r?.effects ?? []).map((e) => e.type);
}
