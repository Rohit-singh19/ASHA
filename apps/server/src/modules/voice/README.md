# voice module

**Purpose.** `POST /api/voice/transcribe`: turn a trimmed 16 kHz mono clip into text using the model routing chooses.

**Who it serves.** ASHA workers whose phone cannot, or should not, recognise speech by itself, and admins who need to know where audio went.

**Why it exists.** Speech recognition is tiered (docs/adr/0004). The device uses its own engines when policy says so; this endpoint runs the self-hosted and cloud tiers.

**Key design decisions**

- Input is JSON with base64 audio, not multipart, so one Zod schema validates everything. The route has its own 3 MB body limit; the rest of the API stays at 256 KB.
- The WAV is checked (`inspectWav`: 16 kHz, mono, 16-bit PCM, at most 30 s) before anything is routed, so bad uploads fail fast and cost nothing.
- A policy outcome with no server model is a normal `200` with `text: null` and `fallback: "device"` or `"tap_input"`. The client then uses its own engine or shows tap input.
- Audio and transcripts are processed in memory only: never stored, never logged. Usage and decision rows hold ids, timings and audio seconds.
- Rate limit is per signed-in user (`VOICE_RATE_LIMIT_PER_MIN`, default 30).

**Public interface.** `POST /api/voice/transcribe` with `{ audio, language, hints?, intent?, network?, previousConfidence? }`. Reply: `{ text, confidence, language, modelId, decisionId, reason, attempts }` or `{ text: null, fallback, deviceModels, decisionId, reason, attempts }`.

**How to test.** `npx vitest run apps/server/src/modules/ai/routing` (the "speech to text" group).
