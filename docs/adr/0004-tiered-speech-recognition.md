# ADR 0004: Tiered speech recognition (device, self-hosted, cloud)

Status: accepted (Phase 3)

## Context

ASHA workers speak regional languages mixed with Hindi and English, in noisy rooms, on low-end phones, often with no network. No single engine covers all 22 scheduled languages on such phones offline. Speech audio of a woman's health visit is sensitive, so where it is processed matters as much as how accurate it is.

## Options considered

1. **Cloud only.** Best accuracy for code-mixed speech, but unusable offline, costs money per use, and sends health audio off our infrastructure.
2. **On-device only (whisper.cpp).** Private and offline, but small models are weak on low-resource Indian languages and slow on 2 to 3 GB phones.
3. **Self-hosted only (IndicConformer).** Built for 22 languages and private, but needs a server with a network path from the village.
4. **Tiers behind one routing policy (chosen).** Each tier covers the others' weaknesses; a routing engine chooses per request.

## Decision

- **Device tier.** Silero VAD always (ADR 0003). Web Speech API is the P0 default in the browser (`stt-browser-webspeech`, keyless). An optional whisper.cpp WASM "offline speech pack" is P1 (`stt-whispercpp-wasm`).
- **Self-hosted tier (P1, profile `local-ai`).** IndicConformer for regional languages and a whisper.cpp server for Hindi and English.
- **Cloud tier.** Wispr Flow (`stt-wispr`), used only when a key is set and routing allows it. The adapter follows the published REST API v2 reference: base64 16 kHz PCM16 WAV, `language: [code]`, `context.dictionary_context` carrying beneficiary names and health words.
- Every model is a row in the registry behind a small adapter interface (`SttAdapter`). The server runs self-hosted and cloud adapters in `POST /api/voice/transcribe`; the device runs its own engines using the same policy snapshot (`GET /api/ai/policy`, ADR 0007).
- A failing model never blocks the user: each call has a timeout, a circuit breaker per model (3 failures opens it for 30 s, then one trial), and the chain falls through to the next model, ending in a keyless one. When the policy yields no server model the reply is `fallback: "device"` or `"tap_input"`, which is a normal outcome, not an error.
- Audio is processed in memory and never stored or logged. Usage and decision logs hold ids, timings, audio seconds and short error codes only.

## Consequences

- The app starts and works with no keys and no network services. Cloud and self-hosted tiers add accuracy and privacy when configured.
- Web Speech is not truly offline on most Android devices and sends audio to the browser vendor, so the registry flags it as data-leaving. Under the Privacy first preset it is excluded; until the offline pack exists that preset has no speech option and the UI falls back to tap or text input. This is deliberate and visible rather than a silent privacy leak.
- Wispr documents no confidence field, health endpoint or numeric rate limits. We therefore report no confidence (cost-saver escalation relies on the device engine's confidence), health-check by key presence unless a live probe is requested, and enforce our own per-user rate limit.
- Accuracy per language and model is not yet measured. The evaluation harness (Phase 8, P1) will decide the routing presets from data, not assumptions.
