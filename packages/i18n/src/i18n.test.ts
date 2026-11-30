import { describe, expect, it } from 'vitest';
import {
  COMMAND_INTENTS,
  CONCEPTS,
  PROMPT_IDS,
  SUMMARY_KEYS,
  UI_STRING_KEYS,
  en,
  getPack,
  hi,
  mr,
  packChain,
} from './index';

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);

describe('Hindi pack is complete', () => {
  it.each(PROMPT_IDS)('has long and short text for %s', (id) => {
    const t = hi.prompts[id];
    expect(t?.long.length).toBeGreaterThan(0);
    expect(t?.short.length).toBeGreaterThan(0);
  });
  it.each(PROMPT_IDS)('short %s only uses placeholders its long form has', (id) => {
    const t = hi.prompts[id];
    for (const ph of placeholders(t?.short ?? ''))
      expect(placeholders(t?.long ?? '')).toContain(ph);
  });
  it.each(UI_STRING_KEYS)('has UI string %s', (k) => {
    expect(hi.strings[k]).toBeTruthy();
  });
  it.each(COMMAND_INTENTS)('has command phrases for %s', (i) => {
    expect(hi.commands[i]?.length).toBeGreaterThan(0);
  });
  it.each(CONCEPTS)('has synonyms for %s', (c) => {
    expect(hi.synonyms[c]?.length).toBeGreaterThan(0);
  });
  it.each(SUMMARY_KEYS)('has summary template for %s', (k) => {
    expect(hi.summary[k]).toBeTruthy();
  });
  it('has a native and a Roman spelling for every number 0-99', () => {
    const byValue = new Map<number, string[]>();
    for (const [w, e] of Object.entries(hi.numbers)) {
      if (e.kind === 'complete') byValue.set(e.value, [...(byValue.get(e.value) ?? []), w]);
    }
    for (let n = 0; n <= 99; n++) {
      const ws = byValue.get(n) ?? [];
      expect(
        ws.some((w) => /\p{Script=Devanagari}/u.test(w)),
        `native ${n}`,
      ).toBe(true);
      expect(
        ws.some((w) => /^[a-z]+$/.test(w)),
        `roman ${n}`,
      ).toBe(true);
    }
  });
});

describe('Marathi core pack', () => {
  it('only defines known prompt ids', () => {
    for (const id of Object.keys(mr.prompts)) expect(PROMPT_IDS).toContain(id);
  });
  it('covers the core visit flow', () => {
    for (const id of [
      'screen_home',
      'ask_bp',
      'ask_weightKg',
      'confirm_readback',
      'saved',
      'danger_detected',
      'emergency_calling',
      'repair_reask',
      'repair_choices',
    ] as const) {
      expect(mr.prompts[id], id).toBeDefined();
    }
  });
  it('has number words 0-60', () => {
    const values = new Set(Object.values(mr.numbers).map((n) => n.value));
    for (let n = 0; n <= 60; n++) expect(values.has(n), String(n)).toBe(true);
  });
  it('is marked as needing native review', () => {
    expect(mr.review).toBe('needs-native-review');
  });
});

describe('pack resolution', () => {
  it('falls back to Hindi for languages without a pack', () => {
    expect(getPack('ta').code).toBe('hi');
  });
  it('puts the requested language first and always includes Hindi and English', () => {
    expect(packChain('mr').map((p) => p.code)).toEqual(['mr', 'hi', 'en']);
    expect(packChain('hi').map((p) => p.code)).toEqual(['hi', 'en']);
    expect(packChain('en').map((p) => p.code)).toEqual(['en', 'hi']);
  });
  it('English prompts are complete', () => {
    for (const id of PROMPT_IDS) expect(en.prompts[id]).toBeDefined();
  });
});
