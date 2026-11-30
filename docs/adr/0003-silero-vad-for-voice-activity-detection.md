# ADR 0003: Silero VAD for voice activity detection

Status: accepted (Phase 4)

## Context

The app must know when she has finished speaking, ignore background noise (children, livestock, a television), trim silence before uploading audio on weak networks, and eventually support speaking over the app (barge-in). Simple energy thresholds fail in noisy rural homes, and browser-only detectors do not carry over to React Native.

## Options considered

1. **Energy-threshold VAD.** Tiny, but triggers on noise and misses quiet speech.
2. **The browser's own end-of-speech detection (Web Speech API).** Free, but opaque, only for that one engine and no help with audio we upload.
3. **Silero VAD with ONNX Runtime (chosen).** A small neural model trained across many languages, robust to noise, MIT-licensed, about 2 MB, runs on CPU in well under a millisecond per chunk, and the same model runs in the browser, React Native and on a server.

## Decision

- Use Silero VAD v5 through `@ricky0123/vad-web` (the browser package the Silero project links to; ISC licence) on ONNX Runtime Web. Version 0.0.31 was verified.
- **Capture** asks the browser for echo cancellation, noise suppression and auto gain, mono. The VAD's audio worklet resamples to the 16 kHz mono that every target speech engine expects.
- **Settings** come from admin (remote config), mapped onto the library in `vadOptions`: speech threshold, minimum speech duration, end-of-speech silence (default 1.5 s; longer for people who pause to think), pre-speech padding so first syllables are not cut, and a hard 20 s maximum turn. A no-speech timeout (8 s) ends a turn in which she said nothing.
- The package, model and ONNX Runtime's WebAssembly are **loaded lazily** on first use (they are not in the first download: the initial ASHA bundle is about 133 KB gzipped) and **served from our own origin** at `/vad`. They are copied from `node_modules` at build time, never committed. The service worker caches them; the app asks it to prefetch them only when the browser reports Wi-Fi or wired and data saver is off, because the WebAssembly file is about 14.8 MB.
- In development Vite refuses to serve ONNX Runtime's `.mjs` from `public/` (it adds `?import`), so a dev middleware serves `/vad/*` straight from `node_modules`.

## Consequences

- **The VAD gates the recording path** (audio sent to a server model such as Wispr, and later the on-device whisper.cpp pack). The default keyless path uses the browser's Web Speech API, which does its own endpointing and takes the microphone itself, so the VAD does not run there: running both on one microphone is unreliable on Android Chrome. This means the live sound-level ring is only shown on the recording path; Web Speech shows a pulse.
- First use of the recording path downloads about 17 MB (the WebAssembly dominates) unless prefetched; on slow networks that is the real cost of on-device VAD. Smaller ONNX Runtime builds or the legacy model could be evaluated later.
- Voice barge-in (speaking over the app) stays P1: it needs working echo cancellation on the device, which is not assured on cheap phones. Tap barge-in works today.
- Verified in Chrome: the model and WebAssembly load and the VAD object is created. Detection on live speech has not been tried, because no microphone was available in the test environment.
