# ADR 0001: Modular monolith with pure TypeScript shared packages

Status: accepted (Phase 1)

## Context

ASHA Saathi must start with one command (`docker compose up --build`), be maintainable by a small team, and later ship a React Native app that behaves exactly like the web app. The speech models (IndicConformer, whisper.cpp) are Python or native and heavy, so they cannot sit inside the main process without making the core app slow to start.

## Options considered

1. **Microservices from day one.** Independent scaling, but many deployables, network hops and failure modes for a prototype with a handful of developers.
2. **Single codebase with logic inside the web app and server.** Fast to start, but business logic (NLU, dialog, danger rules, routing) would be written twice or trapped in React components, and mobile would have to rewrite it.
3. **Modular monolith plus pure TypeScript packages (chosen).** One deployable server with strict module boundaries; all logic that must run on web, mobile and server lives in runtime-free packages.

## Decision

- `apps/server` is one Express modular monolith (routes, controller, service, repository per module; modules talk through an in-process event bus).
- `packages/domain`, `packages/i18n`, `packages/voice-core` contain **no browser, Node or framework imports**. They are plain TypeScript consumed from source (`exports` point at `src/index.ts`), so Vite, the server build and React Native all compile them the same way.
- Python lives only in `services/`, behind HTTP, as optional compose profiles.

## Consequences

- Danger rules, NLU, dialog and routing are written and tested once. The React Native app reuses them unchanged (docs/MOBILE_PLAN.md).
- Packages are not pre-built, so each consumer's bundler must transpile TypeScript from `node_modules/@asha/*`. This is already true of Vite; the server build will bundle them (decision recorded in Phase 2).
- A later split into services is possible because modules only interact through events and repository interfaces. (Transactional outbox is P2.)
- Pure packages mean interfaces (`VadEngine`, `SttEngine`, `TtsEngine`, `AudioCapture`) instead of direct browser calls; this costs a little indirection and buys portability.
