# @asha/i18n

**Purpose.** All language content as data: UI strings, prompt templates (long and short), number words, command phrases, dialect synonyms, grammar words, read-back templates and speech-recognition vocabulary.

**Who it serves.** ASHA workers who speak a regional language mixed with Hindi and English words, and the native-speaker reviewers who must be able to read and fix content without touching code.

**Why it exists.** Adding a language must need content only (spec section 5). Keeping content out of logic also lets the content workflow (draft, native review, approve) work on files or database rows.

**Key design decisions**

- Hindi is complete and is the fallback for languages without a pack. Marathi is a core subset that proves the pipeline. English covers code-mixing and is complete.
- Every pack is marked `needs-native-review`. Nothing here has been reviewed by a native speaker or an ASHA trainer yet; do not launch with it unreviewed.
- Numbers are tables (`0..99` with native and Roman variants), because Hindi and Marathi number words are irregular. Marathi 61-99 is not listed yet (speech engines usually return digits).
- Prompts have a `long` and a `short` form for experienced users (spec 4.6). Short text may only use placeholders the long text has (tested).
- `packChain(lang)` returns `[lang, hi, en]` so code-mixed speech ("BP", "injection") is understood in every language.

**Public interface.** `getPack`, `packChain`, `PACKS`, `hi`, `mr`, `en`, `PROMPT_IDS`, `COMMAND_INTENTS`, `CONCEPTS`, `UI_STRING_KEYS`, and the `LanguagePack` type.

**How to add a language.** Create `src/<code>/index.ts` exporting a `LanguagePack` (everything optional except grammar, numbers and commands you want recognised), add it to `PACKS`. Missing prompts fall back to Hindi.

**How to test.** `npx vitest run packages/i18n` from the repo root.
