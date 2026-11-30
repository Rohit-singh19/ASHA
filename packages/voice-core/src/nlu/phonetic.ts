import { normalize } from './text';

/**
 * A rough sound-alike key so "सुनीता", "सुनिता" and "Sunita" all become "snt".
 * Why: speech engines return names in either script with unpredictable spelling, and
 * ASHA names are not in any dictionary. We drop vowels (the least stable part of
 * Indic-name spelling) and fold similar consonants. This is deliberately coarse; the
 * dialog confirms the match with the user.
 */
const DEVANAGARI: Record<string, string> = {
  क: 'k',
  ख: 'k',
  ग: 'g',
  घ: 'g',
  ङ: 'n',
  च: 'C',
  छ: 'C',
  ज: 'j',
  झ: 'j',
  ञ: 'n',
  ट: 't',
  ठ: 't',
  ड: 'd',
  ढ: 'd',
  ण: 'n',
  त: 't',
  थ: 't',
  द: 'd',
  ध: 'd',
  न: 'n',
  प: 'p',
  फ: 'p',
  ब: 'b',
  भ: 'b',
  म: 'm',
  य: 'y',
  र: 'r',
  ल: 'l',
  ळ: 'l',
  व: 'v',
  श: 's',
  ष: 's',
  स: 's',
  ह: '',
  'ं': 'n',
};

const LATIN_DIGRAPHS: [RegExp, string][] = [
  [/chh/g, 'C'],
  [/ch/g, 'C'],
  [/kh/g, 'k'],
  [/gh/g, 'g'],
  [/jh/g, 'j'],
  [/th/g, 't'],
  [/dh/g, 'd'],
  [/ph/g, 'p'],
  [/bh/g, 'b'],
  [/sh/g, 's'],
];
const LATIN_SINGLE: Record<string, string> = {
  c: 'k',
  q: 'k',
  x: 'ks',
  z: 'j',
  f: 'p',
  w: 'v',
  h: '',
};

export function phoneticKey(word: string): string {
  let s = normalize(word);
  for (const [re, to] of LATIN_DIGRAPHS) s = s.replace(re, to);
  let out = '';
  for (const ch of s) {
    if (DEVANAGARI[ch] !== undefined) out += DEVANAGARI[ch];
    else if (ch in LATIN_SINGLE) out += LATIN_SINGLE[ch];
    else if (/[a-z]/.test(ch) && !'aeiou'.includes(ch)) out += ch;
    else if (ch === 'C') out += ch;
    // vowels, matras, virama, visarga, digits: dropped
  }
  return out.replace(/(.)\1+/g, '$1');
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0] ?? 0;
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j] ?? 0;
      prev[j] = Math.min(
        (prev[j] ?? 0) + 1,
        (prev[j - 1] ?? 0) + 1,
        diag + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      diag = tmp;
    }
  }
  return prev[b.length] ?? 0;
}

/** 1 = same sound, 0 = unrelated. Below 0.75 is treated as unrelated. */
export function keySimilarity(a: string, b: string): number {
  if (a === '' || b === '') return 0;
  if (a === b) return 1;
  const sim = 1 - levenshtein(a, b) / Math.max(a.length, b.length);
  return sim >= 0.75 ? sim : 0;
}
