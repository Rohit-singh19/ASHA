import type { NumberKind, NumberWord } from './types';

/**
 * Build a number-word map from a table where the array index is the value and each
 * entry lists spoken variants separated by `|` (native script and Roman script).
 * An empty entry means "not defined yet" (used for incomplete packs).
 */
export function wordsFromTable(
  table: readonly string[],
  kind: NumberKind,
): Record<string, NumberWord> {
  const out: Record<string, NumberWord> = {};
  table.forEach((variants, value) => {
    for (const w of variants.split('|')) if (w) out[w] = { value, kind };
  });
  return out;
}

/** Add words that all share a value and kind, e.g. multipliers. */
export function words(
  variants: string,
  value: number,
  kind: NumberKind,
): Record<string, NumberWord> {
  const out: Record<string, NumberWord> = {};
  for (const w of variants.split('|')) if (w) out[w] = { value, kind };
  return out;
}
