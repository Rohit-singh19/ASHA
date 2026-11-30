# ADR 0011: whisper.cpp for regional speech, Gemini for conversation

Status: accepted (Phase 5b)

## Context

The programme wants listening to run on its own infrastructure (a woman's health visit is sensitive audio) and conversation to use Google's cheapest or free models, with API-key support throughout. ADR 0004 already reserved a self-hosted whisper.cpp tier and a registry-driven cloud tier; this ADR fills them in.

## Decision

**Listening: `stt-whispercpp-server`.**

- A `whisper-server` built from the whisper.cpp source in its own small image (`docker/whisper`), run as an optional compose override: `npm run docker:up:ai`. The default `docker compose up` is unchanged and still needs nothing.
- The default model is the multilingual `ggml-small-q5_1` (181 MiB), downloaded on first start into a volume. It covers Hindi, Marathi and English. **Measured here (4 CPU threads, a 6-second English clip):** small 5.5 to 8 s; large-v3-turbo-q5_0 (547 MiB) about 29 s, with the same transcript. The large model is therefore opt-in (`WHISPER_MODEL_FILE`) for servers with more CPU or a GPU. More threads with flash attention was slower, not faster, on this machine. Hindi and Marathi accuracy and speed were not measured: the only speech synthesiser available for the test had no Hindi voice. The file name is configuration (`WHISPER_MODEL_FILE`, `WHISPER_MODEL_URL`), so a Hindi- or Indic-tuned ggml file can replace it without code changes. We did not find or verify an official fine-tuned ggml build, so none is bundled.
- The server runs with `--language auto` and the adapter also sends the language the app expects, so a Marathi speaker is not forced into Hindi.
- Routing: a new rule `stt-whisper-regional` puts it first for the Cost saver and Privacy first presets, ahead of IndicConformer and the browser's own recogniser. It is seeded off, and switched on once when `LOCAL_STT_WHISPER_URL` is first set (an operator pointing the app at a server is an explicit choice); after that the admin decides.
- API key: optional, `WHISPER_API_KEY` or stored encrypted from the admin screen, sent as `Authorization: Bearer`. whisper.cpp does not check keys itself; this is for a server behind a gateway that does.

**Conversation: `conv-gemini`.**

- A Google Gemini adapter over the REST `generateContent` call: `x-goog-api-key` header (never in the URL), `systemInstruction`, JSON output requested with `responseMimeType`. The default model name is registry data (`gemini-3.1-flash-lite`, the cheapest stable model with a free tier when this was written) and is editable in Admin.
- Key: `GEMINI_API_KEY` (alias `GOOGLE_API_KEY`) or stored encrypted.
- Routing keeps its principle: ordinary turns stay on the free, offline rules engine. Gemini is the escalation target on low confidence (`conv-escalate-gemini`, Cost saver and Low network) and first choice under Best accuracy (`conv-gemini-best`), with Claude and a local model behind it. Admins can reorder or switch these.
- Both language-model adapters share one contract (`llm-shared.ts`): nullable fields, range checks by `sanitizeFields`, a short polite sentence, no advice and no diagnosis. Danger is still decided afterwards by fixed rules (ADR 0006).

## Consequences

- **Privacy caveat, shown in Admin:** on Google's free tier, content may be used to improve Google's products; on the paid tier it is not. What we send is her words from one turn and the readings so far, never audio, and only when the district allows cloud (ADR 0010). For real beneficiary data use a paid-tier key. Gemini is flagged "data leaves our servers".
- **Free-tier limits.** Rate limits for the free tier were not stated for these models in the docs we read. A 429 is mapped to a retryable `rate_limited` error, so the chain falls through to the rules engine instead of failing a turn.
- **Not verified against the docs this session:** whisper.cpp's JSON reply body (observed once: `{"text":" ..."}`; read leniently so `{error}` is handled too), a `language` form field (sent, harmless if ignored), a health endpoint (none documented; the build we ran answered `GET /health` with 200, and we treat any HTTP answer below 500 from the root page as reachable, so older builds work too), Gemini's `models.get` health check, the exact behaviour of `temperature` and thinking controls across Gemini generations (we send neither), and Hindi and Marathi speed and accuracy (timeout is 25 s).
- The from-source build tracks whisper.cpp `master` by default; pin a release with `--build-arg WHISPER_CPP_REF=<tag>`.
- Accuracy of whisper.cpp on code-mixed village speech is not measured. The evaluation harness (later phase) decides the presets from data.
