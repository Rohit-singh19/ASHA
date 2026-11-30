import type { LanguageCode } from '@asha/domain';
import { en } from './en';
import { hi } from './hi';
import { mr } from './mr';
import type { LanguagePack } from './types';

export * from './types';
export { wordsFromTable, words } from './numbers';
export { hi, mr, en };

/** Packs that exist today. Other launch languages need content only, then an entry here. */
export const PACKS: Partial<Record<LanguageCode, LanguagePack>> = { hi, mr, en };

export function hasPack(code: string): code is LanguageCode {
  return code in PACKS;
}

/** Hindi is the fallback for any language without a pack, since it is the code-mixing base. */
export function getPack(code: string): LanguagePack {
  return (hasPack(code) ? PACKS[code] : undefined) ?? hi;
}

/**
 * Resolve the packs to consult for a language, most specific first. Code-mixed speech
 * means Hindi and English words appear in every language ("BP", "injection").
 */
export function packChain(code: string): LanguagePack[] {
  const chain = [getPack(code), hi, en];
  return chain.filter((pk, i) => chain.indexOf(pk) === i);
}
