import { isValidFieldValue } from '@asha/domain';
import type { FieldKey, VisitFields, VisitTypeId } from '@asha/domain';
import type { Concept } from '@asha/i18n';
import { findBp } from './bp';
import { getLexicon } from './lexicon';
import type { Lexicon } from './lexicon';
import { scanNumbers } from './numbers';
import { CLAUSE_BREAK, findPhrase, tokenize } from './text';

export interface Extraction {
  fields: VisitFields;
  /** Fields that were heard but fell outside the plausible range (likely mis-heard). */
  rejected: FieldKey[];
  /** Concepts spotted, true = present, false = denied ("सूजन नहीं है"). */
  symptoms: Partial<Record<Concept, boolean>>;
}

export interface ExtractOptions {
  /** Known after the beneficiary is identified; steers months/days and range checks. */
  visitType?: VisitTypeId;
  /** The question we just asked: lets a bare number like "चौवन" answer it. */
  askKey?: string | null;
}

const BARE_NUMBER_KEYS: Record<string, FieldKey> = {
  pregnancyMonths: 'pregnancyMonths',
  weightKg: 'weightKg',
  ageDays: 'ageDays',
  ageMonths: 'ageMonths',
};

/** Latin negations that come BEFORE the word ("no swelling"); Indic ones come after. */
const LEADING_NEGATIONS = new Set(['no', 'not', 'without']);

interface Hit {
  concept: Concept;
  start: number;
  end: number;
}

function findConceptHits(tokens: readonly string[], lex: Lexicon): Hit[] {
  const candidates: Hit[] = [];
  for (const [concept, phrases] of lex.synonyms) {
    for (const phrase of phrases) {
      let from = 0;
      for (;;) {
        const at = findPhrase(tokens, phrase, from);
        if (at < 0) break;
        candidates.push({ concept, start: at, end: at + phrase.length });
        from = at + 1;
      }
    }
  }
  // Longest phrase wins so "तेज बुखार" is not also counted as "बुखार".
  candidates.sort((a, b) => b.end - b.start - (a.end - a.start) || a.start - b.start);
  const taken = new Set<number>();
  const hits: Hit[] = [];
  for (const h of candidates) {
    let free = true;
    for (let i = h.start; i < h.end; i++) if (taken.has(i)) free = false;
    if (!free) continue;
    for (let i = h.start; i < h.end; i++) taken.add(i);
    hits.push(h);
  }
  return hits.sort((a, b) => a.start - b.start);
}

export function detectSymptoms(
  tokens: readonly string[],
  lex: Lexicon,
): Partial<Record<Concept, boolean>> {
  const out: Partial<Record<Concept, boolean>> = {};
  const hits = findConceptHits(tokens, lex);
  hits.forEach((h, idx) => {
    if (h.concept === 'notFeeding') {
      out.notFeeding = true;
      return;
    }
    if (h.concept === 'feeding') {
      out.feeding = true;
      return;
    }
    // Look for a negation after the word, up to 3 tokens, stopping at a clause break or the next symptom.
    const next = hits[idx + 1];
    const limit = Math.min(h.end + 3, next ? next.start : tokens.length);
    let negated = false;
    for (let i = h.end; i < limit; i++) {
      const t = tokens[i] ?? '';
      if (t === CLAUSE_BREAK) break;
      if (lex.negations.has(t)) negated = true;
    }
    const before = tokens[h.start - 1];
    if (before && LEADING_NEGATIONS.has(before)) negated = true;
    out[h.concept] = !negated;
  });
  return out;
}

const SYMPTOM_FIELD: Partial<Record<Concept, FieldKey>> = {
  swelling: 'swelling',
  bleeding: 'bleeding',
  fits: 'fits',
  fever: 'fever',
  highFever: 'highFever',
};

/**
 * Pull visit fields out of one utterance. Pure and deterministic: this feeds the
 * danger rules, so it must never be replaced by a model.
 */
export function extractVisitFields(
  text: string,
  lang: string,
  opts: ExtractOptions = {},
): Extraction {
  const lex = getLexicon(lang);
  const tokens = tokenize(text);
  const spans = scanNumbers(tokens, lex);
  const used = new Set<number>();
  const fields: VisitFields = {};
  const rejected: FieldKey[] = [];
  const type = opts.visitType;

  const put = (key: FieldKey, value: number | boolean): void => {
    if (type && !isValidFieldValue(type, key, value)) {
      if (typeof value === 'number') rejected.push(key);
      return;
    }
    fields[key] = value;
  };

  const bp = findBp(tokens, spans, lex, opts.askKey === 'bp');
  if (bp) {
    bp.spanIndexes.forEach((i) => used.add(i));
    put('bpSystolic', bp.systolic);
    put('bpDiastolic', bp.diastolic);
  }

  spans.forEach((span, idx) => {
    if (used.has(idx)) return;
    const next = tokens[span.end] ?? '';
    const prev1 = tokens[span.start - 1] ?? '';
    const prev2 = tokens[span.start - 2] ?? '';
    if (lex.weightUnits.has(next) || lex.weightWords.has(prev1) || lex.weightWords.has(prev2)) {
      used.add(idx);
      put('weightKg', span.value);
    } else if (lex.monthUnits.has(next)) {
      used.add(idx);
      // A child's age is in months; for a newborn convert months to days; for pregnant it is pregnancy months.
      if (type === 'child') put('ageMonths', span.value);
      else if (type === 'newborn') put('ageDays', Math.round(span.value * 30));
      else put('pregnancyMonths', span.value);
    } else if (lex.dayUnits.has(next)) {
      used.add(idx);
      if (type === 'newborn' || type === undefined) put('ageDays', span.value);
      else if (type === 'child') put('ageMonths', Math.max(1, Math.round(span.value / 30)));
    }
  });

  // A bare number answers the question we just asked.
  const bareKey = opts.askKey ? BARE_NUMBER_KEYS[opts.askKey] : undefined;
  if (bareKey && fields[bareKey] === undefined) {
    const free = spans.filter((_s, i) => !used.has(i));
    const only = free.length === 1 ? free[0] : undefined;
    if (only) put(bareKey, only.value);
  }

  const symptoms = detectSymptoms(tokens, lex);
  for (const [concept, present] of Object.entries(symptoms) as [Concept, boolean][]) {
    if (concept === 'notFeeding') put('feedingWell', false);
    else if (concept === 'feeding') put('feedingWell', true);
    else {
      const key = SYMPTOM_FIELD[concept];
      if (!key) continue;
      put(key, present);
      if (concept === 'highFever' && present) put('fever', true);
    }
  }
  return { fields, rejected, symptoms };
}
