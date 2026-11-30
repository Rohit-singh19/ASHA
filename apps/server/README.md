# @asha/server

**Purpose.** The API behind ASHA Saathi: authentication, hierarchy-scoped access, beneficiaries, visits, danger alerts with a live stream, emergencies, consent, incentives, offline sync, dashboard summary, versioned settings, audit log, health and metrics.

**Who it serves.** ASHA workers (a sync endpoint that tolerates retries and bad items), ANMs (alerts and emergencies in real time, only for their facility) and admins (versioned settings, audit trail).

**Why it exists.** Danger decisions must not depend on the client: the server recomputes them from the saved fields and raises the alert itself (docs/adr/0006). Data must be safe to send twice, because phones go offline mid-request (docs/adr/0002, Phase 4).

**Key design decisions**

- **Modular monolith.** One deployable; modules under `src/modules/<name>/` talk through the in-process event bus (`visit.recorded`, `danger.detected`, `alert.created`, `alert.handled`, `emergency.raised`). Incentives are earned by a listener, not by the visit code.
- **Layering.** `routes.ts` validates with Zod at the boundary and calls `service.ts`, which holds the rules and queries. Small modules keep queries in the route file; the service and repository layers split out where logic exists (visits, emergencies, incentives, settings, ashas). Auth is checked once in `app.ts`; role checks sit on routes.
- **Idempotency.** Visits, emergencies, consents and beneficiaries are keyed by client-generated ids. Resending returns the existing record. Reusing another ASHA's id is rejected.
- **Append-only visits.** A correction is a new row with `supersedes`; the original is never changed.
- **Scoping.** Every record carries `org_path`; list queries use `orgScope` (SQL) and single reads use `canAccess` (domain). An ASHA additionally sees only her own records. Reading a beneficiary's history is audit-logged.
- **Live stream.** `GET /api/alerts/stream` (Server-Sent Events, token in query because `EventSource` cannot set headers) carries ids and flags only, never health values, and only to supervisors whose scope covers the event.
- **Errors.** Always `{ error: { code, message } }`. Messages never blame the user.
- **No secrets leave the server.** `GET /api/config` reports which keys are set as booleans. Logs redact names, fields and transcripts and carry a request id.
- **Demo auth (P0).** `POST /api/auth/demo` picks a seeded user; sessions are stored in the database. Switch off with `DEMO_LOGIN=false`. Phone and PIN login is P1.

**Public interface (all under `/api`).** `health`, `ready`, `config`; `auth/demo-users|demo|me|logout`; `org/tree`, `ashas`, `ashas/:id/due-list|incentives`; `beneficiaries` (list, read, create); `visits` (create, list); `sync`; `alerts`, `alerts/:id/handle`, `alerts/stream`; `emergencies` (create, update, list, handle); `consents`; `dashboard/summary`; `admin/settings` (get, put, rollback), `admin/audit-log`. `/metrics` is at the root. Model registry, routing, voice and conversation endpoints arrive in Phase 3.

**Configuration.** Environment variables, all optional, validated in `config.ts`: `PORT` (3000), `DATABASE_URL`, `LOG_LEVEL`, `CORS_ORIGINS`, `DEMO_LOGIN`, `APP_SECRET`, `ADMIN_PIN`, `WISPR_API_KEY`, `ANTHROPIC_API_KEY`, `LOCAL_STT_INDIC_URL`, `LOCAL_STT_WHISPER_URL`, `LOCAL_LLM_URL`, `LOCAL_LLM_MODEL`.

**Run.** With a PostgreSQL available: `DATABASE_URL=postgres://... npm run dev -w @asha/server`. Startup waits for the database, migrates, seeds on first start, listens, and shuts down gracefully on SIGTERM.

**Known limits.** Incentive rates and the visit rhythm (30 days; 3 for newborns) are mock values, not state programme rules. The admin API is role-protected; the admin PIN is added in Phase 5. Sessions never expire yet. Rate limiting covers login only; voice endpoints get theirs in Phase 3.

**How to test.** `npx vitest run apps/server` from the repo root (about 10 seconds, no Docker needed).
