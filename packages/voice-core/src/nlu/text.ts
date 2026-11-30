/**
 * Text normalisation shared by every NLU function. It makes native script, Roman
 * script, Indic digits and sloppy speech-engine output comparable.
 */

// Zero digits of the scripts we may see: Arabic-Indic, Devanagari/Marathi, Bengali,
// Gurmukhi, Gujarati, Odia, Tamil, Telugu, Kannada, Malayalam.
const DIGIT_BASES = [
  0x0660, 0x0966, 0x09e6, 0x0a66, 0x0ae6, 0x0b66, 0x0be6, 0x0c66, 0x0ce6, 0x0d66,
];

function asciiDigit(ch: string): string {
  const cp = ch.codePointAt(0) ?? 0;
  const base = DIGIT_BASES.find((b) => cp >= b && cp <= b + 9);
  return base === undefined ? ch : String(cp - base);
}

/** Separator token inserted at sentence/clause punctuation. */
export const CLAUSE_BREAK = '|';

export function normalize(input: string): string {
  let s = input
    // NFC splits precomposed nukta letters (ज़ -> ज + nukta) so the next line can drop the nukta.
    .normalize('NFC')
    .replace(new RegExp('[\\u200b-\\u200d\\ufeff]', 'g'), '')
    .replace(/\p{Nd}/gu, asciiDigit)
    .replace(/़/g, '') // nukta: ज़/ज, ड़/ड are interchangeable in speech-engine output
    .replace(/ँ/g, 'ं') // chandrabindu -> anusvara: पाँच = पांच, हाँ = हां
    .toLowerCase();
  s = s
    .replace(/['’`]/g, '') // today's -> todays
    .replace(/[“”"()[\]{}]/g, ' ')
    .replace(/[,;:!?।॥]/g, ` ${CLAUSE_BREAK} `)
    .replace(/(?<!\d)\.|\.(?!\d)/g, ` ${CLAUSE_BREAK} `)
    .replace(/(\d)\s*[/\-–]\s*(?=\d)/g, '$1 / ')
    .replace(/\//g, ' / ')
    .replace(/[-–]/g, ' ')
    .replace(/(\d)(?=[\p{L}\p{M}])/gu, '$1 ')
    .replace(/([\p{L}\p{M}])(?=\d)/gu, '$1 ')
    .replace(/\s+/g, ' ')
    .trim();
  return s;
}

export function tokenize(input: string): string[] {
  const n = normalize(input);
  return n === '' ? [] : n.split(' ');
}

/** Tokens without clause breaks or slashes: the words that carry meaning. */
export function contentTokens(tokens: readonly string[]): string[] {
  return tokens.filter((t) => t !== CLAUSE_BREAK && t !== '/');
}

/** Index of the first occurrence of `phrase` (a token sequence) in `tokens`, or -1. */
export function findPhrase(tokens: readonly string[], phrase: readonly string[], from = 0): number {
  if (phrase.length === 0) return -1;
  for (let i = from; i + phrase.length <= tokens.length; i++) {
    let ok = true;
    for (let k = 0; k < phrase.length; k++) {
      if (tokens[i + k] !== phrase[k]) {
        ok = false;
        break;
      }
    }
    if (ok) return i;
  }
  return -1;
}
