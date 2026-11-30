import { packChain } from '@asha/i18n';
import type { CommandIntent, Concept, NumberWord } from '@asha/i18n';
import { tokenize } from './text';

/**
 * A lexicon is the merged, normalised view of a language's pack plus Hindi and
 * English (code-mixing). It is built once per language and cached.
 */
export interface Lexicon {
  lang: string;
  numberWords: Map<string, NumberWord>;
  commands: Map<CommandIntent, string[][]>;
  negations: Set<string>;
  bpWords: string[][];
  bpConnectors: Set<string>;
  weightWords: Set<string>;
  weightUnits: Set<string>;
  monthUnits: Set<string>;
  dayUnits: Set<string>;
  honorifics: Set<string>;
  ordinals: Map<string, number>;
  synonyms: Map<Concept, string[][]>;
  /** Words that are never part of a person's name (numbers, units, symptoms, commands). */
  reserved: Set<string>;
}

const cache = new Map<string, Lexicon>();

function normSet(words: readonly string[]): string[] {
  return words.flatMap((w) => tokenize(w));
}

export function getLexicon(lang: string): Lexicon {
  const hit = cache.get(lang);
  if (hit) return hit;
  const lex: Lexicon = {
    lang,
    numberWords: new Map(),
    commands: new Map(),
    negations: new Set(),
    bpWords: [],
    bpConnectors: new Set(),
    weightWords: new Set(),
    weightUnits: new Set(),
    monthUnits: new Set(),
    dayUnits: new Set(),
    honorifics: new Set(),
    ordinals: new Map(),
    synonyms: new Map(),
    reserved: new Set(),
  };
  for (const pack of packChain(lang)) {
    for (const [word, entry] of Object.entries(pack.numbers)) {
      for (const t of tokenize(word)) if (!lex.numberWords.has(t)) lex.numberWords.set(t, entry);
    }
    for (const [intent, phrases] of Object.entries(pack.commands) as [CommandIntent, string[]][]) {
      const list = lex.commands.get(intent) ?? [];
      for (const p of phrases) list.push(tokenize(p));
      lex.commands.set(intent, list);
    }
    for (const [concept, phrases] of Object.entries(pack.synonyms) as [Concept, string[]][]) {
      const list = lex.synonyms.get(concept) ?? [];
      for (const p of phrases) list.push(tokenize(p));
      lex.synonyms.set(concept, list);
    }
    const g = pack.grammar;
    normSet(g.negations).forEach((t) => lex.negations.add(t));
    g.bpWords.forEach((w) => lex.bpWords.push(tokenize(w)));
    normSet(g.bpConnectors).forEach((t) => lex.bpConnectors.add(t));
    normSet(g.weightWords).forEach((t) => lex.weightWords.add(t));
    normSet(g.weightUnits).forEach((t) => lex.weightUnits.add(t));
    normSet(g.monthUnits).forEach((t) => lex.monthUnits.add(t));
    normSet(g.dayUnits).forEach((t) => lex.dayUnits.add(t));
    normSet(g.honorifics).forEach((t) => lex.honorifics.add(t));
    for (const [w, n] of Object.entries(g.ordinals)) {
      for (const t of tokenize(w)) if (!lex.ordinals.has(t)) lex.ordinals.set(t, n);
    }
  }
  for (const w of lex.numberWords.keys()) lex.reserved.add(w);
  for (const lists of [...lex.commands.values(), ...lex.synonyms.values(), lex.bpWords]) {
    for (const phrase of lists) phrase.forEach((t) => lex.reserved.add(t));
  }
  for (const set of [
    lex.negations,
    lex.bpConnectors,
    lex.weightWords,
    lex.weightUnits,
    lex.monthUnits,
    lex.dayUnits,
  ]) {
    set.forEach((t) => lex.reserved.add(t));
  }
  lex.ordinals.forEach((_n, t) => lex.reserved.add(t));
  cache.set(lang, lex);
  return lex;
}
