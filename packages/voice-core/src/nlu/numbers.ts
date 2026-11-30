import type { NumberKind } from '@asha/i18n';
import { getLexicon } from './lexicon';
import type { Lexicon } from './lexicon';
import { tokenize } from './text';

export interface NumberSpan {
  value: number;
  /** Token index range [start, end). */
  start: number;
  end: number;
}

const DIGITS = /^\d+(\.\d+)?$/;

/**
 * Find every number in a token list: digits ("130"), native words ("एक सौ तीस"),
 * Roman words ("ek sau tees"), English ("one hundred thirty") and mixes.
 *
 * Composition rules (see NumberKind): Hindi/Marathi 1-99 are single words; hundreds
 * and thousands multiply; English tens + units add ("twenty one"). Two plain numbers
 * side by side stay separate ("130 90" or "तीस पाँच").
 */
export function scanNumbers(tokens: readonly string[], lex: Lexicon): NumberSpan[] {
  const spans: NumberSpan[] = [];
  let pendingHalf = -1; // index of a "साढ़े" token that applies to the next number
  let i = 0;
  while (i < tokens.length) {
    const tok = tokens[i] ?? '';
    const halfBonus = pendingHalf === i - 1 && i > 0 ? 0.5 : 0;
    const halfStart = halfBonus ? pendingHalf : i;

    if (DIGITS.test(tok)) {
      spans.push({ value: Number(tok) + halfBonus, start: halfStart, end: i + 1 });
      pendingHalf = -1;
      i++;
      continue;
    }
    const first = lex.numberWords.get(tok);
    if (!first) {
      pendingHalf = -1;
      i++;
      continue;
    }
    if (first.kind === 'add_half') {
      pendingHalf = i;
      i++;
      continue;
    }

    let total = 0;
    let chunk = 0;
    let any = false;
    let last: NumberKind | null = null;
    let j = i;
    while (j < tokens.length) {
      const t = tokens[j] ?? '';
      if (t === 'and' && any && last === 'mult' && lex.numberWords.has(tokens[j + 1] ?? '')) {
        j++;
        continue;
      }
      const e = lex.numberWords.get(t);
      if (!e || e.kind === 'add_half') break;
      if (e.kind === 'half') {
        if (any) break;
        chunk = e.value;
      } else if (e.kind === 'mult') {
        if (e.value >= 1000) {
          total += (chunk || 1) * e.value;
          chunk = 0;
        } else {
          chunk = (chunk || 1) * e.value;
        }
      } else if (!any) {
        chunk = e.value;
      } else if (last === 'mult' && e.value < 100) {
        chunk += e.value; // "सौ तीस" = 130
      } else if (last === 'tens' && e.kind === 'unit') {
        chunk += e.value; // "twenty one" = 21
      } else {
        break;
      }
      any = true;
      last = e.kind;
      j++;
      if (e.kind === 'half') break;
    }
    if (!any) {
      i++;
      continue;
    }
    spans.push({ value: total + chunk + halfBonus, start: halfStart, end: j });
    pendingHalf = -1;
    i = j;
  }
  return spans;
}

/** All numbers in a sentence, in order of appearance. */
export function parseNumbers(text: string, lang: string): number[] {
  return scanNumbers(tokenize(text), getLexicon(lang)).map((s) => s.value);
}
