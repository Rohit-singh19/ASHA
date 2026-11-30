import { getLexicon } from './lexicon';
import type { Lexicon } from './lexicon';
import { findPhrase, tokenize } from './text';
import { scanNumbers } from './numbers';
import type { NumberSpan } from './numbers';

export interface BloodPressure {
  systolic: number;
  diastolic: number;
}

export interface BpMatch extends BloodPressure {
  /** Indices into the span list that were consumed, so they are not reused as weight etc. */
  spanIndexes: [number, number];
}

/** Plausibility only, to reject mis-heard numbers. Not clinical limits. */
function plausible(sys: number, dia: number): boolean {
  return (
    Number.isInteger(sys) &&
    Number.isInteger(dia) &&
    sys >= 70 &&
    sys <= 260 &&
    dia >= 40 &&
    dia <= 150 &&
    sys > dia
  );
}

function hasBpWordBefore(tokens: readonly string[], index: number, lex: Lexicon): boolean {
  const window = tokens.slice(Math.max(0, index - 4), index);
  return lex.bpWords.some((phrase) => findPhrase(window, phrase) >= 0);
}

/**
 * "130/90", "130 by 90", "130 बाय 90", "130 ऊपर 90", "एक सौ तीस बाय नब्बे", and
 * (only after the word BP, or when we just asked for BP) two bare numbers "130 90".
 */
export function findBp(
  tokens: readonly string[],
  spans: readonly NumberSpan[],
  lex: Lexicon,
  assumeContext = false,
): BpMatch | null {
  for (let k = 0; k + 1 < spans.length; k++) {
    const a = spans[k];
    const b = spans[k + 1];
    if (!a || !b) continue;
    const gap = tokens.slice(a.end, b.start);
    const connected = gap.length === 1 && lex.bpConnectors.has(gap[0] ?? '');
    const adjacent = gap.length === 0 && (assumeContext || hasBpWordBefore(tokens, a.start, lex));
    if ((connected || adjacent) && plausible(a.value, b.value)) {
      return { systolic: a.value, diastolic: b.value, spanIndexes: [k, k + 1] };
    }
  }
  return null;
}

export function parseBP(text: string, lang: string): BloodPressure | null {
  const tokens = tokenize(text);
  const lex = getLexicon(lang);
  const m = findBp(tokens, scanNumbers(tokens, lex), lex);
  return m ? { systolic: m.systolic, diastolic: m.diastolic } : null;
}
