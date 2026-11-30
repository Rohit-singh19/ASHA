# ADR 0006: Deterministic danger rules, separate from AI models

Status: accepted (Phase 1)

## Context

The app flags danger signs (high blood pressure, swelling with high BP, bleeding, fits, a newborn not feeding, high fever) and tells the ASHA that the ANM has been informed. A missed sign can harm a mother or baby; a hallucinated one erodes trust and floods the ANM with false alerts. Language models can misread, drift between versions and cannot be audited line by line by a clinician.

## Options considered

1. **Ask an LLM to judge danger from the transcript.** Flexible, but non-deterministic, unauditable, needs network, and fails open when the provider is down.
2. **LLM extracts fields, rules decide danger.** Better, but extraction errors still feed the decision, and the extraction step would also need the network.
3. **Rules decide, fed by deterministic extraction (chosen).** Field extraction (`extractVisitFields`) and `evaluateDanger` are pure functions. Models may help conversation only.

## Decision

- `evaluateDanger(fields)` in `packages/domain` is a pure synchronous function over typed fields.
- It runs on the **device** (so warnings appear offline) and again on the **server** for every saved visit; the server never trusts the client's result alone.
- Models never give medical advice, never diagnose and never decide danger. Conversation models only extract/ask; their output is validated and cannot set danger.
- Thresholds are **prototype values** (systolic >= 140 or diastolic >= 90, etc.). `CLINICAL_REVIEW_STATUS = 'unreviewed'` is exported so the admin UI shows an approval warning until a clinician signs off.
- Offline, the ASHA hears a different prompt (`danger_urgent_offline`): the app does not claim the ANM was informed when it could not tell them, and it tells her to phone the ANM if urgent.

## Consequences

- Behaviour is fully unit-tested and reviewable by a clinician in one small file.
- The rules cannot capture nuance an LLM might (for example "headache and blurred vision"). New signs are added as new fields and rules, after clinical review.
- Because the rules operate on numbers and booleans, correctness depends on extraction. Extraction rejects implausible values, and the dialog always reads the record back for confirmation before saving.
