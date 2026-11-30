# ADR 0008: Audio packs before TTS for fixed prompts

Status: accepted (Phase 4: structure and fallback built; recordings are content, not yet produced)

## Context

First-time smartphone users trust a familiar, warm human voice. Synthetic voices for Indian languages vary a lot between phones, some phones have none for a language, and a cloud TTS would need a network and cost money per use. Most of what the app says is fixed text.

## Options considered

1. **Browser speech synthesis for everything.** Free and offline, but quality and availability differ per device, and names and numbers are read unpredictably.
2. **Cloud or self-hosted TTS.** Better voices possible, but latency, cost, licensing (some popular multilingual models are non-commercial) and a network dependency.
3. **Reviewed, pre-recorded prompt audio first; synthesised speech only for what cannot be recorded (chosen).**

## Decision

- Fixed prompts are audio files keyed by prompt ID and language, listed in `/audio/manifest.json` and served from `/audio/<lang>/<promptId>.mp3`. The service worker caches them, so they play instantly and offline.
- `AudioPackTts` plays a recording when the manifest lists one; otherwise it throws `NoRecordingError` and `speakWithChain` moves on to `BrowserTts`. The order is also what routing's `tts` rules say (`tts-audio-pack`, then `tts-browser`).
- A prompt with names or numbers filled in (`ask_weightKg` with the woman's name) is never looked up in the pack: it goes to the browser voice.
- If the phone has no voice for the language either, the app shows the words as large text with the speaker icon. Every spoken line is captioned on screen in all cases, so nothing depends on audio.
- Quiet mode (spec 4.7) shows private lines (the read-back, the money figure) as text and does not speak them.

## Consequences

- With an empty pack (today) every prompt uses the browser voice or text. Recording the Hindi and Marathi prompts with a native voice and clinical review is content work the project still needs; the manifest and file layout make adding them a files-only change.
- Prompt wording and recordings can drift apart; the prompt text is the source of truth, and a recording must be re-made when its text changes (version it in the manifest when the content workflow arrives in Phase 8).
- A self-hosted Indian-language TTS adapter stays a P2 stub (`tts-indic-server`), pending a licence check.
