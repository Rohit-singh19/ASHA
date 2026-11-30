# ASHA Saathi

A voice-first assistant for ASHA community health workers in India: record home visits by speaking, hear the day's due list, get danger-sign warnings, call for help in an emergency and track incentives. Built offline-first for low-end Android phones, noisy homes and low literacy.

> **Status: Phase 5 of 9.** The shared packages, API server, AI layer, the **ASHA voice app**, the **ANM dashboard** (live alerts, history charts) and the **admin console** (models, routing simulator, usage, settings, safety, audit) exist and are tested, and the whole stack starts with one Docker command. The demo mode is still to come (Phase 6). Design reasoning is in `docs/UX_PRINCIPLES.md`. This README is rewritten in Phase 7.

## Start it (Docker)

```
docker compose up --build
```

Then open http://localhost:3000: the landing page, then **ASHA app** and tap a name (Rekha Kumari is the demo ASHA). That starts PostgreSQL 16 and the app together; the database schema and demo data are created automatically on first start. It needs **no `.env` file and no keys**. Anything that needs a key shows "key not set" and falls back to a keyless option.

- If port 3000 is already taken on your machine: `APP_PORT=3300 docker compose up --build`.
- Stop with `Ctrl+C`; your data stays in the `asha-db` volume. Remove it with `docker compose down -v`.
- Optional settings (keys, passwords) are listed in `.env.example`.

Useful URLs: `/api/health`, `/api/ready`, `/api/config`, `/api/auth/demo-users`, `/metrics`.

## Regional speech and Gemini (optional)

The app starts with no keys. Two optional upgrades:

- **Listening on your own machine (whisper.cpp).** `npm run docker:up:ai` adds a whisper.cpp server to the stack. The first start downloads a multilingual speech model (about 181 MB) into a volume; health audio never leaves your machine. To use a Hindi-tuned ggml model, set `WHISPER_MODEL_FILE` (and `WHISPER_MODEL_URL`). An API key (`WHISPER_API_KEY`) is optional and only for a server behind a gateway.
- **Conversation with Google Gemini.** Put a key from Google AI Studio in `GEMINI_API_KEY` (a free-tier key works), or paste it in Admin when `APP_SECRET` is set. The model name is editable in Admin. **On Google's free tier, content may be used to improve Google's products; use a paid-tier key for real beneficiary data.**

Details and what was and was not verified: `docs/adr/0011-whispercpp-regional-speech-and-gemini-conversation.md`.

## Watch the demo

Open `/demo` (the "Watch demo" button on the home page): a 20-second walkthrough of one visit, from the ASHA's first word to the ANM acting on the alert. It needs no sign-in, microphone, keys or server.

## Develop with live reload

```
npm install
npm run dev
```

That starts, together: PostgreSQL in Docker (`db-dev`, port 55433), the API on http://localhost:3001 and the web app on **http://localhost:5173** (it proxies `/api` to the API). Needs Docker running. Stop the database with `npm run dev:db:stop`. You can also run `npm run dev:server` or `npm run dev:web` on their own.

No microphone, or want to try it quickly? On any ASHA screen tap "बोल नहीं पा रहे? लिखें" and type what you would say, for example `गीता कुमारी सात महीने बीपी 150/100 वज़न 60 किलो पैर में सूजन है`.

## What exists now

| Part                     | What it does                                                                                                         |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| `packages/domain`        | Entity schemas, hierarchy-scoped access, visit types, deterministic danger rules                                     |
| `packages/i18n`          | Hindi (complete), Marathi (core), English; all content as data                                                       |
| `packages/voice-core`    | NLU, dialog state machine, routing engine, conversation contract, WAV helpers, browser speech adapters               |
| `packages/api-client`    | Typed API client shared by web (and later mobile)                                                                    |
| `packages/design-tokens` | Colours, touch targets, typography, icon names                                                                       |
| `apps/web`               | React PWA: landing, sign-in, ASHA voice app (offline-first, Silero VAD, picture cards), dashboard/admin placeholders |
| `apps/server`            | API: auth, scoping, visits, alerts + live stream, emergencies, sync, settings, AI registry and routing, voice, chat  |

Decisions are recorded in `docs/adr/`. Dependency licences are in `docs/LICENCES.md`.

## Develop

Requires Node 22 or later.

```
npm install
npm test                 # unit and API tests (in-process PostgreSQL, no Docker needed)
npm run typecheck
npm run lint
npm run format
```

To run the API tests against real PostgreSQL instead:

```
docker compose --profile test up -d db-test
TEST_DATABASE_URL=postgres://asha:asha@localhost:55432/postgres npm test
```

## Safety note

Danger thresholds are prototype values and have **not** been clinically reviewed. All Hindi and Marathi content is marked `needs-native-review`. Incentive rates and visit schedules are mock values. None of this is ready for real use.

## Licence

MIT. See `LICENSE`.
