# @asha/voice-core

**Purpose.** Everything between "text she said" and "what the app does next", with no runtime-specific code: text normalisation, number and blood-pressure parsing, intent detection, visit-field extraction, approximate beneficiary-name matching, the dialog state machine, the routing policy engine, and the interfaces for audio capture, VAD, STT and TTS.

**Who it serves.** ASHA workers (a forgiving, repairable conversation that works offline) and admins (routing decisions that explain themselves).

**Why it exists.** The same logic must run in the browser now, in React Native later, and on the server (docs/adr/0001, 0006, 0007). Voice is the main input, so understanding it well in noisy, code-mixed, multi-script conditions is the product.

**Key design decisions**

- **Deterministic NLU.** Extraction feeds the danger rules, so it is rules and lexicons, never a model.
- **Normalise first.** Indic digits to ASCII, nukta dropped, chandrabindu folded into anusvara, both scripts and Roman spellings compared on the same footing.
- **Names by sound.** `phoneticKey` folds Devanagari and Roman names to a coarse consonant skeleton ("सुनीता", "Sunita" are both `snt`). Near-duplicates trigger a spoken "which one?" with village names instead of a silent guess.
- **Dialog is a pure reducer.** `dialogReducer(state, event, ctx)` returns the next state, prompts to speak (by ID, with variables) and effects for the app to perform (save, alert, dial 108). Time, ids and network state come in through `ctx`, so tests are exact golden conversations.
- **Overlay phases** (`listening`, `help`, `repair`) hand control back to the phase beneath, so help never loses her place.
- **Repair ladder.** Re-ask gently, then three spoken choices, then offer to call the ANM. Silence is "not heard", never an error. It still climbs when the mic opens between attempts.
- **Routing is a pure function** with hard eligibility checks (key, health, circuit, language, offline, budget, privacy) before rules. Emergencies take the fastest healthy model and ignore the preset.

**Public interface.** `normalize`, `parseNumbers`, `parseBP`, `detectIntent`, `extractVisitFields`, `matchBeneficiary`, `pickBeneficiary`, `createDialogState`, `dialogReducer`, `renderPrompt`, `summarizeVisit`, `decideRoute`, `SEED_REGISTRY`, `SEED_RULES`, and the `AudioCapture`/`VadEngine`/`SttEngine`/`TtsEngine` interfaces.

**Known limits.** Name matching is coarse by design and always confirmed by read-back. "सवा X" (X and a quarter) is not parsed. Roman-script number spelling relies on listed variants.

**How to test.** `npx vitest run packages/voice-core` from the repo root.
