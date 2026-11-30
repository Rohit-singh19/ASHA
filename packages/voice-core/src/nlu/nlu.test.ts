import { describe, expect, it } from 'vitest';
import { parseBP } from './bp';
import { matchBeneficiary, pickBeneficiary } from './beneficiary';
import type { BeneficiaryRef } from './beneficiary';
import { extractVisitFields } from './fields';
import { detectIntent } from './intents';
import { parseNumbers } from './numbers';
import { phoneticKey } from './phonetic';
import { normalize } from './text';

describe('normalize', () => {
  it('converts Devanagari digits and splits digit/letter boundaries', () => {
    expect(normalize('वज़न ५४किलो')).toBe('वजन 54 किलो');
  });
  it('makes chandrabindu and anusvara equivalent', () => {
    expect(normalize('पाँच')).toBe(normalize('पांच'));
  });
  it('turns slashes between digits into separate tokens', () => {
    expect(normalize('130/90')).toBe('130 / 90');
    expect(normalize('130-90')).toBe('130 / 90');
  });
  it('keeps decimals but breaks clauses at full stops', () => {
    expect(normalize('54.5 kg. ठीक है')).toBe('54.5 kg | ठीक है');
  });
  it('lowercases Roman script', () => {
    expect(normalize('BP Ek Sau')).toBe('bp ek sau');
  });
});

describe('parseNumbers', () => {
  it.each([
    ['चौवन', 54],
    ['पचपन', 55],
    ['निन्यानवे', 99],
    ['एक सौ तीस', 130],
    ['सौ', 100],
    ['दो सौ पाँच', 205],
    ['ek sau tees', 130],
    ['chauvan', 54],
    ['one hundred and thirty', 130],
    ['twenty one', 21],
    ['fifty four', 54],
    ['५४', 54],
    ['54', 54],
    ['दो हज़ार पाँच सौ', 2500],
    ['साढ़े सात', 7.5],
    ['डेढ़', 1.5],
    ['ढाई', 2.5],
  ])('%s -> %d', (text, expected) => {
    expect(parseNumbers(text, 'hi')).toEqual([expected]);
  });
  it('keeps two plain numbers separate', () => {
    expect(parseNumbers('130 90', 'hi')).toEqual([130, 90]);
    expect(parseNumbers('एक सौ तीस नब्बे', 'hi')).toEqual([130, 90]);
  });
  it('reads Marathi number words', () => {
    expect(parseNumbers('चोपन्न', 'mr')).toEqual([54]);
    expect(parseNumbers('एकशे तीस', 'mr')).toEqual([130]);
  });
});

describe('parseBP', () => {
  it.each([
    ['बीपी 130/90 है', 130, 90],
    ['130 by 90', 130, 90],
    ['130 बाय 90', 130, 90],
    ['130 ऊपर 90', 130, 90],
    ['130 बटा 90', 130, 90],
    ['बीपी एक सौ तीस बाय नब्बे', 130, 90],
    ['bp 140 over 100', 140, 100],
    ['बीपी १२०/८०', 120, 80],
    ['bp 130 90', 130, 90],
  ])('%s', (text, sys, dia) => {
    expect(parseBP(text, 'hi')).toEqual({ systolic: sys, diastolic: dia });
  });
  it('does not invent a BP from unrelated numbers', () => {
    expect(parseBP('वज़न 54 किलो और 7 महीने', 'hi')).toBeNull();
    expect(parseBP('90 by 130', 'hi')).toBeNull(); // systolic must exceed diastolic
    expect(parseBP('130 90', 'hi')).toBeNull(); // bare numbers need the word BP
  });
});

describe('extractVisitFields', () => {
  it('handles the spec example sentence', () => {
    const r = extractVisitFields('सुनीता देवी, सात महीने, बीपी 130/90, पैर में सूजन है।', 'hi', {
      visitType: 'pregnancy',
    });
    expect(r.fields).toEqual({
      pregnancyMonths: 7,
      bpSystolic: 130,
      bpDiastolic: 90,
      swelling: true,
    });
  });
  it('reads Roman-script Hindi', () => {
    const r = extractVisitFields('sunita devi saat mahine bp 130 by 90 wajan 54 kilo', 'hi', {
      visitType: 'pregnancy',
    });
    expect(r.fields).toMatchObject({ pregnancyMonths: 7, bpSystolic: 130, weightKg: 54 });
  });
  it('reads code-mixed Hindi and English', () => {
    const r = extractVisitFields('BP 150 by 100 hai, weight 58 kg, swelling', 'hi', {
      visitType: 'pregnancy',
    });
    expect(r.fields).toMatchObject({
      bpSystolic: 150,
      bpDiastolic: 100,
      weightKg: 58,
      swelling: true,
    });
  });
  it('reads weight before the unit and after the word', () => {
    expect(extractVisitFields('वज़न 54', 'hi').fields.weightKg).toBe(54);
    expect(extractVisitFields('54 किलो', 'hi').fields.weightKg).toBe(54);
    expect(extractVisitFields('वज़न चौवन किलो', 'hi').fields.weightKg).toBe(54);
    expect(extractVisitFields('वज़न 54.5 किलो', 'hi').fields.weightKg).toBe(54.5);
  });
  it('treats a bare number as the answer to the question just asked', () => {
    expect(
      extractVisitFields('चौवन', 'hi', { askKey: 'weightKg', visitType: 'pregnancy' }).fields,
    ).toEqual({
      weightKg: 54,
    });
    expect(
      extractVisitFields('सात', 'hi', { askKey: 'pregnancyMonths', visitType: 'pregnancy' }).fields,
    ).toEqual({
      pregnancyMonths: 7,
    });
    expect(
      extractVisitFields('130 90', 'hi', { askKey: 'bp', visitType: 'pregnancy' }).fields,
    ).toEqual({
      bpSystolic: 130,
      bpDiastolic: 90,
    });
  });
  it('does not guess a bare number when nothing was asked', () => {
    expect(extractVisitFields('चौवन', 'hi').fields).toEqual({});
  });
  it('rejects implausible values and reports them', () => {
    const r = extractVisitFields('वज़न 540 किलो', 'hi', { visitType: 'pregnancy' });
    expect(r.fields.weightKg).toBeUndefined();
    expect(r.rejected).toContain('weightKg');
  });
  it('maps months to age for a child but to pregnancy months for a pregnant woman', () => {
    expect(extractVisitFields('आठ महीने', 'hi', { visitType: 'child' }).fields).toEqual({
      ageMonths: 8,
    });
    expect(extractVisitFields('आठ महीने', 'hi', { visitType: 'pregnancy' }).fields).toEqual({
      pregnancyMonths: 8,
    });
  });
  it('reads a newborn age in days and feeding', () => {
    const r = extractVisitFields('पाँच दिन का है, दूध नहीं पी रहा', 'hi', { visitType: 'newborn' });
    expect(r.fields).toEqual({ ageDays: 5, feedingWell: false });
  });
  it.each([
    ['सूजन है', { swelling: true }],
    ['सूजन नहीं है', { swelling: false }],
    ['no swelling', { swelling: false }],
    ['खून आ रहा है', { bleeding: true }],
    ['दौरे पड़ रहे हैं', { fits: true }],
    ['बुखार है', { fever: true }],
    ['तेज बुखार है', { highFever: true, fever: true }],
  ])('symptom: %s', (text, expected) => {
    expect(extractVisitFields(text, 'hi', { visitType: 'pregnancy' }).fields).toEqual(expected);
  });
  it('keeps a negation from leaking onto the next symptom', () => {
    const r = extractVisitFields('सूजन है, बुखार नहीं', 'hi', { visitType: 'pregnancy' });
    expect(r.fields).toEqual({ swelling: true, fever: false });
  });
  it('reads synonyms for swelling and bleeding', () => {
    expect(extractVisitFields('पैर फूल गए', 'hi', { visitType: 'pregnancy' }).fields.swelling).toBe(
      true,
    );
    expect(
      extractVisitFields('रक्त आ रहा है', 'hi', { visitType: 'pregnancy' }).fields.bleeding,
    ).toBe(true);
  });
  it('reads Marathi', () => {
    const r = extractVisitFields('सात महिने बीपी 130 बाय 90 वजन चोपन्न किलो सूज आहे', 'mr', {
      visitType: 'pregnancy',
    });
    expect(r.fields).toEqual({
      pregnancyMonths: 7,
      bpSystolic: 130,
      bpDiastolic: 90,
      weightKg: 54,
      swelling: true,
    });
  });
});

describe('detectIntent', () => {
  it.each([
    ['आज किस घर जाना है?', 'due_list'],
    ['आज की लिस्ट', 'due_list'],
    ['विज़िट लिखो', 'record_visit'],
    ['visit likhni hai', 'record_visit'],
    ['इस महीने मेरा कितना पैसा बना?', 'incentives'],
    ['मेरा पैसा', 'incentives'],
    ['मदद', 'help'],
    ['वापस', 'back'],
    ['होम', 'home'],
    ['फिर से बोलो', 'repeat'],
    ['धीरे बोलो', 'slower'],
    ['रुको', 'stop'],
    ['पिछला बदलो', 'undo'],
    ['पूरा बताओ', 'full_guidance'],
    ['धीरे मोड', 'quiet_mode'],
    ['हाँ', 'confirm_yes'],
    ['सही है', 'confirm_yes'],
    ['नहीं', 'confirm_no'],
    ['galat hai', 'confirm_no'],
    ['hello there friend', 'unknown'],
    ['', 'unknown'],
  ])('%s -> %s', (text, intent) => {
    expect(detectIntent(text, 'hi').intent).toBe(intent);
  });

  it('treats an emergency word inside a long sentence as an emergency', () => {
    const r = detectIntent('जल्दी आओ यहाँ एक औरत है उसे एंबुलेंस चाहिए बहुत खून बह रहा है', 'hi');
    expect(r.intent).toBe('emergency');
  });
  it('does not treat "ठीक है" inside a visit sentence as a yes', () => {
    expect(detectIntent('सुनीता देवी ठीक है बीपी 120 बाय 80 वज़न 54', 'hi').intent).toBe(
      'record_visit',
    );
  });
  it('detects a correction: a denial carrying a new value', () => {
    expect(detectIntent('नहीं, वज़न 54', 'hi').intent).toBe('correction');
    expect(detectIntent('nahi weight 54 kilo', 'hi').intent).toBe('correction');
  });
  it('treats dictated visit data as a visit even without a command word', () => {
    expect(detectIntent('सुनीता देवी, सात महीने, बीपी 130/90', 'hi')).toEqual({
      intent: 'record_visit',
      confidence: 0.6,
    });
  });
  it('understands Marathi commands', () => {
    expect(detectIntent('आणीबाणी', 'mr').intent).toBe('emergency');
    expect(detectIntent('आजची यादी', 'mr').intent).toBe('due_list');
    expect(detectIntent('हो', 'mr').intent).toBe('confirm_yes');
  });
});

const people: BeneficiaryRef[] = [
  { id: 'b1', name: 'सुनीता देवी', category: 'pregnant', village: 'राजपुर', husbandName: 'रमेश' },
  { id: 'b2', name: 'सुनिता देवी', category: 'pregnant', village: 'शिवपुर', husbandName: 'दिनेश' },
  { id: 'b3', name: 'गीता कुमारी', category: 'pregnant', village: 'राजपुर' },
  { id: 'b4', name: 'सीता', category: 'newborn' },
  { id: 'b5', name: 'Radha Devi', category: 'child' },
];

describe('phoneticKey', () => {
  it('matches across scripts and spellings', () => {
    expect(phoneticKey('सुनीता')).toBe(phoneticKey('Sunita'));
    expect(phoneticKey('सुनिता')).toBe(phoneticKey('sunitaa'));
    expect(phoneticKey('राधा')).toBe(phoneticKey('radha'));
    expect(phoneticKey('गीता')).not.toBe(phoneticKey('सीता'));
  });
});

describe('matchBeneficiary', () => {
  it('ranks an exact name first', () => {
    const m = matchBeneficiary('गीता कुमारी का बीपी', people, 'hi');
    expect(m[0]?.beneficiary.id).toBe('b3');
  });
  it('matches Roman script to a Devanagari name', () => {
    expect(matchBeneficiary('radha devi ka weight', people, 'hi')[0]?.beneficiary.id).toBe('b5');
    expect(matchBeneficiary('geeta kumari', people, 'hi')[0]?.beneficiary.id).toBe('b3');
  });
  it('does not match a number word to a name (सात vs सीता)', () => {
    expect(matchBeneficiary('सात महीने', people, 'hi')).toEqual([]);
  });
  it('flags near-duplicate names as ambiguous', () => {
    const pick = pickBeneficiary(matchBeneficiary('सुनीता देवी का बीपी', people, 'hi'));
    expect(pick.kind).toBe('ambiguous');
    if (pick.kind === 'ambiguous')
      expect(pick.matches.map((x) => x.beneficiary.id).sort()).toEqual(['b1', 'b2']);
  });
  it('resolves near-duplicates when the village is mentioned', () => {
    const pick = pickBeneficiary(matchBeneficiary('सुनीता देवी शिवपुर वाली', people, 'hi'));
    expect(pick.kind).toBe('unique');
    if (pick.kind === 'unique') expect(pick.match.beneficiary.id).toBe('b2');
  });
  it('returns none for an unknown name', () => {
    expect(pickBeneficiary(matchBeneficiary('मीना कुमारी', people, 'hi')).kind).toBe('none');
  });
});
