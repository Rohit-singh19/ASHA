# ai module

**Purpose.** The model registry, routing, budgets, circuit breakers, usage and decision logs, provider adapters and the admin API to manage them. It is the only place that talks to speech and language providers.

**Who it serves.** ASHA workers (a request always gets an answer, even when a provider is down), admins (see and control which model handles what, and where data goes) and the programme (spend stays under caps).

**Why it exists.** No single engine works for every language, network and privacy need (docs/adr/0004). Routing decides per request; the registry makes the decision data, not code; every decision is logged with a human-readable reason so it can be audited (docs/adr/0007, 0010).

**Key design decisions**

- **Policy is a pure function** in `packages/voice-core` (`decideRoute`). This module supplies live inputs (registry from the database, settings, budget spend, open circuits) and records the outcome.
- **Adapters are small interfaces** (`SttAdapter`, `ConversationAdapter`). A failure is an `AdapterError` with a short code; provider text is never copied into errors or logs because it can echo the user's words.
- **`executeChain`** tries the decided models in order with a timeout each. Skips: no server adapter (device-only models are the client's), circuit open. Failures feed the breaker and move on; every call writes a usage row. If everything fails, callers use the keyless rules engine.
- **Circuit breaker:** 3 failures in a row opens a model for 30 s; then one trial call decides.
- **Budgets:** daily caps per model; spend is summed from the usage log since India's midnight. Costs are estimates (`costPerUnit` is null until pricing is verified, counted as 0).
- **Keys:** environment variables win; an admin may store a key encrypted (AES-256-GCM, key derived from `APP_SECRET`). Without `APP_SECRET` that feature is off with a clear message. Keys are never returned; admins see `keySet` and `keySource`.
- **Registry seeding:** adds missing models and rules at startup and never overwrites an admin's edits. Self-hosted base URLs come from `LOCAL_*` variables when still empty; startup probes `GET <baseUrl>/health` and records health but never switches a model on (the server adapters for those services are Phase 8).
- **Safety net:** the admin API refuses to disable or delete the last keyless model of a capability.

**Adapters.** Server: `wispr` (STT, from the published REST v2 reference), `whispercpp-server` (STT on our own machine, multipart `POST /inference`, optional bearer key, docs/adr/0011), `anthropic` and `google-gemini` (conversation, one shared output contract in `adapters/llm-shared.ts`, registry-driven model ids), `rules` (keyless). Device (in `voice-core`): `BrowserWebSpeechStt`, `BrowserTts`, `AudioPackTts`. Not built yet: `whispercpp-wasm`, `indicconformer-server`, `openai-compatible-llm` (P1), `bhashini`, `indic-tts-server` (P2 stubs, disabled in the registry).

**Keys.** `WISPR_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY` (alias `GOOGLE_API_KEY`) and the optional `WHISPER_API_KEY` come from the environment or, with `APP_SECRET`, encrypted from the admin screen. Gemini on Google's free tier may use content to improve Google's products: use a paid key for real data.

**Public interface.** `resolveRoute`, `executeChain`, `routingState`, `listModels`, `listRules`, `seedAi`, `probeSelfHosted`; HTTP: `GET /api/ai/policy` (any signed-in user), and under `/api/admin` (programme admin): `models` (list, create, patch, delete, test, key), `routing` (rules, reorder, simulate, decisions), `usage`, `budgets`.

**How to test.** `npx vitest run apps/server/src/modules/ai`. Adapter contract tests use a mocked `fetch` and a fake Anthropic client, so they need no network or keys.
