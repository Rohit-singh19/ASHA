# conversation module

**Purpose.** `POST /api/conversation/turn`: given what the ASHA said and the dialog state, return the fields heard, the intent, a confidence and what to say next.

**Who it serves.** ASHA workers who answer off-script ("ठीक है, वज़न तो पचपन के आसपास था") and need a helpful, simple follow-up in their own language.

**Why it exists.** The deterministic rules engine handles the scripted flow offline. A language model can handle free-form answers when a key is set and policy allows it, without ever deciding anything clinical (docs/adr/0006).

**Key design decisions**

- **Contract.** Request and response are the Zod schemas in `packages/voice-core` (`ConversationRequest`, `ConversationResponse`). Model output is validated twice (in the adapter and again here); anything invalid is a failure and routing falls back to the rules engine, so a turn always gets an answer.
- **Danger is not the model's.** After the turn, `evaluateDanger` runs on the merged fields (what was already filled plus what was extracted) and its result is returned as `danger`. A model cannot raise, lower or hide a danger sign.
- **Extracted values are range-checked** exactly like rules output (`sanitizeFields`), so a model cannot slip an implausible number into a record.
- Only the transcript and dialog state are sent to a model, never audio, and only if routing allows data to leave our infrastructure for this district and preset.

**Public interface.** `POST /api/conversation/turn` with `{ request, intent?, network?, previousConfidence? }`. Reply: `{ response, danger, modelId, source, decisionId, reason, attempts }`.

**How to test.** `npx vitest run apps/server/src/modules/ai/routing` (the "conversation turn" group) and `apps/server/src/modules/ai/adapters.test.ts` for the Claude contract.
