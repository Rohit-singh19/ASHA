# Licences of dependencies

Checked with `npm view <package> license` on 2026-11-28. Re-check when versions change.

| Package                 | Version   | Licence            | Used for                                                                          |
| ----------------------- | --------- | ------------------ | --------------------------------------------------------------------------------- |
| typescript              | 6.0.3     | Apache-2.0         | Type checking (pinned below 6.1 because typescript-eslint 8.74 supports `<6.1.0`) |
| zod                     | 4.6.7     | MIT                | Schemas and validation at every boundary                                          |
| vitest                  | 5.1.2     | MIT                | Unit tests                                                                        |
| eslint                  | 10.16.0   | MIT                | Linting                                                                           |
| @eslint/js              | 10.0.1    | MIT                | ESLint recommended rules                                                          |
| typescript-eslint       | 8.74.0    | MIT                | TypeScript lint rules                                                             |
| prettier                | 3.10.1    | MIT                | Formatting                                                                        |
| express                 | 5.3.0     | MIT                | HTTP server                                                                       |
| drizzle-orm             | 0.45.4    | Apache-2.0         | Database access                                                                   |
| drizzle-kit             | 0.31.11   | MIT                | Migration generation (dev)                                                        |
| pg                      | 8.23.1    | MIT                | PostgreSQL driver                                                                 |
| @electric-sql/pglite    | 0.6.1     | Apache-2.0         | In-process PostgreSQL for tests (dev)                                             |
| pino                    | 10.4.0    | MIT                | Structured logs                                                                   |
| prom-client             | 15.1.3    | Apache-2.0         | Prometheus metrics                                                                |
| helmet                  | 8.3.0     | MIT                | Security headers                                                                  |
| cors                    | 2.8.6     | MIT                | CORS allow-list                                                                   |
| express-rate-limit      | 8.7.5     | MIT                | Rate limits                                                                       |
| supertest               | 7.3.2     | MIT                | API tests (dev)                                                                   |
| tsx                     | 4.23.15   | MIT                | Run TypeScript in dev (dev)                                                       |
| postgres (Docker image) | 16-alpine | PostgreSQL Licence | Database service                                                                  |
| react                   | 19.3.1    | MIT                | UI                                                                                |
| react-dom               | 19.3.1    | MIT                | UI                                                                                |
| vite                    | 8.4.0     | MIT                | Web build and dev server                                                          |
| @vitejs/plugin-react    | 6.3.0     | MIT                | Web build (dev)                                                                   |
| @ricky0123/vad-web      | 0.0.31    | ISC                | Silero VAD in the browser (wraps the Silero model)                                |
| onnxruntime-web         | 1.31.1    | MIT                | Runs the VAD model (WebAssembly)                                                  |
| idb                     | 8.0.4     | ISC                | IndexedDB offline store                                                           |
| fake-indexeddb          | 6.2.8     | Apache-2.0         | Offline store tests (dev)                                                         |
| concurrently            | 10.0.7    | MIT                | `npm run dev` runs server and web together (dev)                                  |
| jsdom                   | 31.0.1    | MIT                | Reserved for component tests (dev)                                                |
| @anthropic-ai/sdk       | 1.14.0    | Apache-2.0         | Claude conversation adapter                                                       |
| compression             | 1.8.2     | MIT                | Compress large static files                                                       |
| esbuild                 | 0.28.2    | MIT                | Bundle the server for Docker (dev)                                                |

## Planned (not yet used; verify before adding)

| Item                             | Intended use             | Licence to confirm                                                                                                                |
| -------------------------------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| Silero VAD (snakers4/silero-vad) | Voice activity detection | MIT per the project, shipped inside `@ricky0123/vad-web` (ISC), model v5. Confirm the model licence file when preparing a release |
| AI4Bharat IndicConformer         | Regional-language STT    | MIT per the project; verify model card before use (Phase 8)                                                                       |
| whisper.cpp and Whisper models   | On-device and server STT | MIT code; verify model licence (Phase 8)                                                                                          |

Anything with a non-commercial licence (several popular multilingual TTS models) must not be added without review.

## Speech model service (optional `local-ai` override)

Not re-checked with a registry command this session; confirm before distributing.

| Component                           | Licence (per its project)  | Used for                                           |
| ----------------------------------- | -------------------------- | -------------------------------------------------- |
| whisper.cpp (built from source)     | MIT                        | Self-hosted speech recognition server              |
| ggml-large-v3-turbo-q5_0 (model)    | MIT (OpenAI Whisper model) | Multilingual speech model, downloaded on first run |
| debian:bookworm-slim (Docker image) | Debian licences            | Base of the whisper image                          |
