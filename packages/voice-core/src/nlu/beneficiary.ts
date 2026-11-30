import type { BeneficiaryCategory } from '@asha/domain';
import { getLexicon } from './lexicon';
import { keySimilarity, phoneticKey } from './phonetic';
import { CLAUSE_BREAK, tokenize } from './text';

/** The slice of a beneficiary the dialog needs. Names may be in any script. */
export interface BeneficiaryRef {
  id: string;
  name: string;
  category: BeneficiaryCategory;
  village?: string;
  husbandName?: string;
  /** false = she has not yet agreed to her information being recorded: ask first. */
  consentGiven?: boolean;
}

export interface BeneficiaryMatch {
  beneficiary: BeneficiaryRef;
  /** About 0..1.2 (village / husband mentions add a bonus). */
  score: number;
}

const HONORIFIC_WEIGHT = 0.35;
const CONTEXT_BONUS = 0.2;
const MIN_SCORE = 0.6;

function nameTokens(name: string): string[] {
  return tokenize(name).filter((t) => t !== CLAUSE_BREAK);
}

function bestSimilarity(key: string, textKeys: readonly string[]): number {
  let best = 0;
  for (const k of textKeys) best = Math.max(best, keySimilarity(key, k));
  return best;
}

/**
 * Rank beneficiaries by how well their name sounds like something in `text`.
 * Honorifics (Devi, Kumari) matter less; a unmatched honorific does not lower the score.
 * Village or husband names in the sentence break ties between near-duplicate names.
 */
export function matchBeneficiary(
  text: string,
  candidates: readonly BeneficiaryRef[],
  lang: string,
): BeneficiaryMatch[] {
  const lex = getLexicon(lang);
  const textTokens = tokenize(text).filter(
    (t) => t !== CLAUSE_BREAK && t !== '/' && !/^\d/.test(t),
  );
  const nameLike = textTokens.filter((t) => !lex.reserved.has(t));
  const textKeys = nameLike.map(phoneticKey).filter((k) => k.length > 0);
  const allKeys = textTokens.map(phoneticKey).filter((k) => k.length > 0);

  const out: BeneficiaryMatch[] = [];
  for (const b of candidates) {
    let num = 0;
    let den = 0;
    for (const tok of nameTokens(b.name)) {
      const sim = bestSimilarity(phoneticKey(tok), textKeys);
      if (lex.honorifics.has(tok)) {
        if (sim > 0) {
          num += HONORIFIC_WEIGHT * sim;
          den += HONORIFIC_WEIGHT;
        }
      } else {
        num += sim;
        den += 1;
      }
    }
    if (den === 0) continue;
    let score = num / den;
    if (score >= MIN_SCORE) {
      // Context words can only help once the name itself is plausible.
      for (const extra of [b.village, b.husbandName]) {
        if (!extra) continue;
        const keys = nameTokens(extra).map(phoneticKey);
        if (keys.some((k) => bestSimilarity(k, allKeys) >= 0.85)) score += CONTEXT_BONUS;
      }
      out.push({ beneficiary: b, score });
    }
  }
  return out.sort((a, b) => b.score - a.score);
}

/**
 * When choosing between look-alike names, the ASHA may answer with the village or the
 * husband's name ("राजपुर वाली"). Returns the candidates that this text points to.
 */
export function matchByContext(
  text: string,
  candidates: readonly BeneficiaryRef[],
): BeneficiaryRef[] {
  const keys = tokenize(text)
    .filter((t) => t !== CLAUSE_BREAK && t !== '/' && !/^\d/.test(t))
    .map(phoneticKey)
    .filter((k) => k.length > 0);
  return candidates.filter((b) =>
    [b.village, b.husbandName].some(
      (extra) =>
        extra !== undefined &&
        nameTokens(extra).some((tok) => bestSimilarity(phoneticKey(tok), keys) >= 0.85),
    ),
  );
}

export type BeneficiaryPick =
  | { kind: 'none' }
  | { kind: 'unique'; match: BeneficiaryMatch }
  | { kind: 'ambiguous'; matches: BeneficiaryMatch[] };

const CONFIDENT = 0.75;
const TIE_MARGIN = 0.1;

/** Decide whether the top match is clear, or the ASHA must choose between look-alikes. */
export function pickBeneficiary(matches: readonly BeneficiaryMatch[]): BeneficiaryPick {
  const top = matches[0];
  if (!top || top.score < CONFIDENT) return { kind: 'none' };
  const group = matches.filter((m) => top.score - m.score < TIE_MARGIN);
  return group.length === 1
    ? { kind: 'unique', match: top }
    : { kind: 'ambiguous', matches: group };
}
