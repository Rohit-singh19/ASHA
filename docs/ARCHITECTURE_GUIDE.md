# ASHA Saathi — Architecture & Technical Guide

This document outlines the software architecture, engineering decisions, data models, and runtime mechanics of **ASHA Saathi**.

---

## Table of Contents
1. [Architectural Principles & Core Constraints](#1-architectural-principles--core-constraints)
2. [Monorepo Structure & Package Boundaries](#2-monorepo-structure--package-boundaries)
3. [Domain Layer & Deterministic Clinical Rules](#3-domain-layer--deterministic-clinical-rules)
4. [Voice & Conversational Intelligence Engine](#4-voice--conversational-intelligence-engine)
   - [4.1 Audio Ingestion & Silero VAD](#41-audio-ingestion--silero-vad)
   - [4.2 Tiered Speech Recognition (STT)](#42-tiered-speech-recognition-stt)
   - [4.3 NLU: Natural Language Understanding Pipeline](#43-nlu-natural-language-understanding-pipeline)
   - [4.4 Dialog State Machine & Reducer](#44-dialog-state-machine--reducer)
   - [4.5 Speech Output & Audio Packs](#45-speech-output--audio-packs)
5. [Shared AI Routing Engine](#5-shared-ai-routing-engine)
   - [5.1 Capability Registry & Hardware Profiles](#51-capability-registry--hardware-profiles)
   - [5.2 Routing Algorithm & Circuit Breakers](#52-routing-algorithm--circuit-breakers)
   - [5.3 Presets & District Residency Bounds](#53-presets--district-residency-bounds)
6. [Offline-First Data Flow & Synchronization Protocol](#6-offline-first-data-flow--synchronization-protocol)
   - [6.1 Client IndexedDB Outbox](#61-client-indexeddb-outbox)
   - [6.2 Idempotent Ingestion & Append-Only Revisions](#62-idempotent-ingestion--append-only-revisions)
   - [6.3 10-Second Undo Staging Window](#63-10-second-undo-staging-window)
7. [Server Architecture & Database Design](#7-server-architecture--database-design)
   - [7.1 Express Modular Monolith](#71-express-modular-monolith)
   - [7.2 Geographic Multi-Tenancy via `org_path`](#72-geographic-multi-tenancy-via-org_path)
   - [7.3 Drizzle ORM & Dual Database Strategy (PostgreSQL / PGlite)](#73-drizzle-orm--dual-database-strategy-postgresql--pglite)
   - [7.4 Real-Time SSE Event Bus](#74-real-time-sse-event-bus)
8. [Data Protection, Privacy & Compliance (DPDP 2023)](#8-data-protection-privacy--compliance-dpdp-2023)
9. [Deployment Topology & Operational Runbook](#9-deployment-topology--operational-runbook)

---

## 1. Architectural Principles & Core Constraints

ASHA Saathi is architected under five fundamental constraints:

1. **Zero-Key, Zero-Config Local Startup**: The entire application (DB, API, Web PWA, VAD, offline speech) boots via a single command (`docker compose up --build`) without mandatory third-party API keys or cloud dependencies.
2. **Determinism in Clinical Judgment**: AI models (LLMs or speech engines) are **never** permitted to diagnose conditions, prescribe care, or evaluate danger signs. Clinical decisions are computed by audited, pure TypeScript functions over strictly sanitized fields.
3. **Offline-First by Default**: Rural health operations cannot assume continuous connectivity. All data capture, NLU slot extraction, danger warnings, and incentive accounting execute locally on the device first.
4. **Data Minimization & Sovereign Privacy**: In compliance with India's *Digital Personal Data Protection Act, 2023*, voice audio is held only in ephemeral memory and discarded immediately after processing. Transcripts and clinical fields are never recorded in system logs.
5. **Runtime-Agnostic Shared Logic**: Business logic, dialog state reducers, routing algorithms, and danger rules are compiled directly from source TypeScript without browser or Node runtime lock-in, enabling seamless code sharing between Web and future React Native targets.

---

## 2. Monorepo Structure & Package Boundaries

The repository is organized as an npm workspaces monorepo with clear separation between pure domain packages, client apps, and server infrastructure:

```
ASHA/
├── packages/
│   ├── domain/           # Pure entity schemas, danger rules, org scoping, visit types
│   ├── i18n/             # Multilingual dictionaries (hi, mr, en), number parsing, transliteration
│   ├── voice-core/       # NLU extraction, dialog state machine, routing engine, speech adapters
│   ├── design-tokens/    # Design constants (colors, 64px touch targets, earcons)
│   ├── api-client/       # Type-safe HTTP client shared by web and mobile
│   └── config/           # Base tsconfig and lint rules
├── apps/
│   ├── web/              # React 18 PWA (Vite, Silero VAD WASM, IndexedDB outbox, SVG charts)
│   └── server/           # Node.js/Express modular monolith (Drizzle ORM, PostgreSQL, SSE)
├── services/             # Optional native services (whisper.cpp C++ server, IndicConformer)
└── docs/                 # Architecture Decision Records (ADRs) and guides
```

### Dependency Rules:
- `packages/*` must have **zero dependencies on Node.js or browser globals** (e.g., no `window`, `document`, `fs`, `process`).
- `apps/web` consumes `packages/*` from source via Vite compilation aliases.
- `apps/server` compiles `packages/*` using TypeScript project references.
- All cross-package contracts are validated using **Zod** schemas.

---

## 3. Domain Layer & Deterministic Clinical Rules

Located in `packages/domain`:

### 3.1 Visit Types & Schema Validation
Visits are strictly categorized into three standardized visit types:
- **`pregnancy`**: Gestational age (`pregnancyMonths`), blood pressure (`bpSystolic`, `bpDiastolic`), maternal weight (`weightKg`), peripheral edema (`swelling`), vaginal bleeding (`bleeding`), seizures/convulsions (`fits`), fever (`fever`, `highFever`).
- **`newborn`**: Chronological age (`ageDays`), birth/current weight (`weightKg`), breastfeeding efficacy (`feedingWell`), neonatal fits (`fits`), neonatal fever.
- **`child`**: Age (`ageMonths`), growth monitoring weight (`weightKg`), immunization tracking (`vaccineGiven`), fits, fever.

All clinical fields are stored as **numbers or booleans only**. Free-form text fields are explicitly prohibited from clinical schemas to ensure machine auditability.

### 3.2 Pure Danger Sign Engine (`evaluateDanger`)
Defined in `packages/domain/src/danger.ts`:
```typescript
export function evaluateDanger(fields: VisitFields): DangerSign[] {
  const signs: DangerSign[] = [];
  const highBp = isHighBp(fields);
  if (highBp) signs.push({ code: 'high_bp', severity: 'danger' });
  if (highBp && fields.swelling === true) {
    signs.push({ code: 'swelling_with_high_bp', severity: 'urgent' });
  }
  if (fields.bleeding === true) signs.push({ code: 'bleeding', severity: 'urgent' });
  if (fields.fits === true) signs.push({ code: 'fits', severity: 'urgent' });
  if (fields.feedingWell === false) signs.push({ code: 'newborn_not_feeding', severity: 'danger' });
  if (fields.highFever === true) signs.push({ code: 'high_fever', severity: 'danger' });
  return signs;
}
```

#### Dual-Execution Safety Mechanism:
1. **Device Execution**: `evaluateDanger` executes on the client device inside the web worker or browser main thread. Even if completely disconnected, the ASHA receives instant on-screen and spoken danger warnings.
2. **Server Verification**: When the visit record syncs to `apps/server`, the server recomputes `evaluateDanger` from raw numbers. The server **never trusts client-asserted danger codes**, preventing compromised clients from suppressing alerts.

---

## 4. Voice & Conversational Intelligence Engine

Located in `packages/voice-core` and `apps/web/src/voice`:

```
Microphone Audio (16 kHz Mono)
         │
         ▼
[ Silero VAD (ONNX Runtime Web) ] ──> Speech End / Silence Cut
         │
         ▼
[ Speech-to-Text Tier ] ─────────────> Raw Spoken Transcript
         │
         ▼
[ NLU & Number Normalizer ] ─────────> Normalized Hindi/Marathi/Devanagari Digits
         │
         ▼
[ Slot Extraction Engine ] ──────────> Typed Visit Fields (BP, Weight, Swelling)
         │
         ▼
[ Dialog Reducer (State Machine) ] ──> Next Prompt / Confirmation / Danger Sign
         │
         ▼
[ Audio Pack / Browser TTS ] ────────> Voice Feedback to Worker
```

### 4.1 Audio Ingestion & Silero VAD
- Built using **Silero VAD v5** on **ONNX Runtime WebAssembly** (`@ricky0123/vad-web`).
- Audio is captured through a custom AudioWorklet at **16 kHz 16-bit PCM Mono**.
- Real-time neural voice activity detection distinguishes human speech from background rural noise (livestock, traffic, children).
- Configurable parameters:
  - Speech probability threshold (default 0.5).
  - End-of-speech silence duration (default 1.5s, accommodating hesitant speech).
  - Maximum turn duration (hard timeout at 20s).

### 4.2 Tiered Speech Recognition (STT)
The system abstracts STT engines behind a common `SttAdapter` interface:
1. **Tier 1 (Device / Browser)**: `stt-browser-webspeech` uses the HTML5 Web Speech API. Completely keyless and zero-latency.
2. **Tier 2 (Self-Hosted)**:
   - `stt-whispercpp-server`: High-performance C++ whisper.cpp server running locally or on the district intranet.
   - `stt-indic-server`: IndicConformer tuned for 22 scheduled Indian languages.
3. **Tier 3 (Cloud)**: `stt-wispr`: Wispr Flow REST API v2 utilizing custom dictionary contexts with Indian health vocabulary and village naming lexicons.

### 4.3 NLU: Natural Language Understanding Pipeline
1. **Text Normalization**: Strips diacritics, normalizes regional punctuation, and resolves Hindi/Marathi code-mixing.
2. **Devanagari & Spoken Number Parsing**: Converts spoken numbers (e.g., *"एक सौ चालीस"*, *"दोन"*), fractional spoken weights (*"साढ़े तीन किलो"*), and Devanagari numerals (`१४०/९०`) into standardized float numbers.
3. **Phonetic Matching**: Employs double-metaphone and soundex adapted for Indian names (`phoneticKey`) to match spoken beneficiary names against the ASHA's assigned household roster.
4. **Blood Pressure Parser (`parseBP`)**: Extracts dual systolic/diastolic values spoken together (*"130 by 90"*, *"130 aur 90"*).

### 4.4 Dialog State Machine & Reducer
The conversational loop is managed by a pure reducer function `dialogReducer(state, action)`:
- **`asking_beneficiary`**: Identifies target mother or child.
- **`filling_slots`**: Progressively tracks required fields for the selected visit type. Prompts only for missing information.
- **`confirming`**: Formulates a complete natural language read-back of all captured values.
- **`danger_detected`**: Interrupts flow if severe clinical thresholds are crossed.
- **`completed`**: Commits the record to the local outbox.

---

## 5. Shared AI Routing Engine

Located in `packages/voice-core/src/routing`:

### 5.1 Architecture & Design
Rather than hardcoding cloud or local model calls, ASHA Saathi uses a unified routing function:
```typescript
decideRoute(request: RoutingRequest, rules: RoutingRule[], registry: ModelRegistry, state: RoutingState): RoutingDecision
```
This function is **pure, deterministic, and identical across client and server**.

### 5.2 Routing Algorithm
1. **Hard Eligibility Filtering**:
   - Model `enabled === true`.
   - Credential presence (`requiresKey` vs `keySet`).
   - Health status (circuit breaker open vs closed).
   - Language support.
   - Network availability (`worksOffline` check).
   - Daily spend budget (`providerBudgets` limit check).
   - **Data Residency Filter**: If request contains health data and district prohibits cloud transfer (`districtAllowsCloud: false`), any model with `dataLeavesInfrastructure: true` is strictly excluded.
2. **Priority Rule Evaluation**: Ordered evaluation of rules matching the target capability (`stt`, `conversation`, `tts`) and active preset.
3. **Emergency Bypass**: In emergency SOS flows, presets are bypassed to select the fastest healthy eligible engine.

### 5.3 Circuit Breakers
- Each remote model is monitored with an automatic circuit breaker:
  - **3 consecutive errors** opens the breaker for **30 seconds**.
  - A single probe trial is permitted after cooldown.
  - Failures cascade automatically to fallback models in the chain, ending with an offline or keyless engine.

---

## 6. Offline-First Data Flow & Synchronization Protocol

### 6.1 Client IndexedDB Outbox
Client state is managed through browser-level IndexedDB:
- `visits`: Locally stored visit records.
- `outbox`: FIFO queue of mutations (`visit_recorded`, `emergency_raised`, `consent_given`).
- `beneficiaries`: Cached master roster of village households and due schedules.

### 6.2 Idempotent Ingestion & Append-Only Revisions
- **Client-Generated UUIDs**: Every record carries an immutable client-generated UUID (`clientId`).
- **Idempotent Ingestion**: `POST /api/sync` accepts batches of up to 200 records. If a record is transmitted multiple times due to dropped cellular ACKs, the server recognizes the `clientId` and returns the existing entity without duplication.
- **Append-Only History**: Updates or corrections do not overwrite existing database rows. They append a new row with `version: N + 1` and `supersedes: <earlier_clientId>`.

### 6.3 10-Second Undo Staging Window
When an ASHA saves a visit:
1. The record is written to IndexedDB.
2. It is flagged with a hold timestamp: `eligibleToSyncAt = now + 10,000ms`.
3. If the ASHA clicks **"पिछला बदलो" (Undo)** within 10 seconds, the mutation is cancelled locally and never dispatched over the wire.
4. *Exception*: Emergency SOS events bypass the staging window and are transmitted immediately.

---

## 7. Server Architecture & Database Design

### 7.1 Express Modular Monolith
The server (`apps/server`) is structured into decoupled domain modules:
- `visits`: Visit record persistence, clinical danger re-computation, alert generation.
- `alerts`: ANM triage lifecycles, SLA tracking, resolution state machine.
- `emergencies`: High-priority SOS ingestion and notification dispatch.
- `sync`: Batched outbox ingestion and client state synchronization.
- `settings`: Versioned administrative configuration with rollback support.
- `voice`: Server-side transcription, conversation proxy, and audio stream routing.
- `org`: Geographic hierarchy tree management and user assignments.

### 7.2 Geographic Multi-Tenancy via `org_path`
To support village, sub-centre, primary health centre (PHC), block, district, and state jurisdictions, every entity stores an array of parent organizational IDs:
```sql
org_path text[] NOT NULL
```
Example: `['bihar', 'patna', 'danapur', 'mustafapur_hsc', 'village_12']`

#### Hierarchical Scoping Rule:
A user assigned to node `X` can access record `R` if and only if `X` is a prefix of `R.org_path`:
```typescript
export function canAccess(userOrgPath: readonly string[], entityOrgPath: readonly string[]): boolean {
  if (userOrgPath.length > entityOrgPath.length) return false;
  return userOrgPath.every((segment, idx) => entityOrgPath[idx] === segment);
}
```
This enables zero-leakage, multi-tier public health scoping directly inside database queries.

### 7.3 Drizzle ORM & Dual Database Strategy
- **Production / Dev**: PostgreSQL 16 accessed via Drizzle ORM and `pg` pooling.
- **Automated Tests**: **PGlite** (in-process WebAssembly PostgreSQL). Runs complete migration suites and SQL tests in memory without launching Docker.

### 7.4 Real-Time SSE Event Bus
- High-priority events (`alert:created`, `alert:handled`, `emergency:raised`) are published across an in-memory event bus (`src/events/bus.ts`).
- Connected ANM dashboards consume these events via Server-Sent Events (`GET /api/alerts/live`).
- Automatically degrades to 30-second polling if network proxies terminate SSE connections.

---

## 8. Data Protection, Privacy & Compliance (DPDP 2023)

In accordance with India's *Digital Personal Data Protection Act, 2023*:

1. **In-Memory Audio Processing**: Voice streams received at `/api/voice/transcribe` are buffered exclusively in RAM, transcribed, and immediately garbage-collected. Audio files are never written to disk or object storage.
2. **Log Redaction**: The system's Pino logger employs automated redaction rules (`src/observability.ts`):
   - Redacts patient names, phone numbers, gestational ages, biometric readings, and raw speech transcripts.
   - Audit logs store only entity IDs and system change codes.
3. **Secret Security**: Model API keys are encrypted at rest in the database using **AES-256-GCM** with keys derived from `APP_SECRET`. Keys are never exposed through API responses or web UI inputs.
4. **Data Residency Enforcement**: The `districtAllowsCloud` flag serves as a legally enforceable boundary. When set to `false`, the routing engine rejects all external cloud endpoints regardless of user permissions.

---

## 9. Deployment Topology & Operational Runbook

```
                  ┌─────────────────────────────────────┐
                  │          Internet / Mobile          │
                  └──────────────────┬──────────────────┘
                                     │
                     ┌───────────────▼──────────────┐
                     │   Reverse Proxy / Gateway    │
                     │       (NGINX / Caddy)        │
                     └───────┬──────────────┬───────┘
                             │              │
                    /api/*   │              │ Static PWA
                             ▼              ▼
                    ┌─────────────────┐ ┌───────────────┐
                    │  Node.js API    │ │  Vite / PWA   │
                    │  (Port 3001)    │ │  (Port 3000)  │
                    └────────┬────────┘ └───────────────┘
                             │
            ┌────────────────┼────────────────┐
            ▼                ▼                ▼
     ┌─────────────┐  ┌─────────────┐  ┌──────────────┐
     │ PostgreSQL  │  │ whisper.cpp │  │ Google /     │
     │     16      │  │   (Local)   │  │ Cloud AI     │
     └─────────────┘  └─────────────┘  │  (Optional)  │
                                       └──────────────┘
```

### Quick Commands:
```bash
# Production Start (All components, zero keys needed)
docker compose up --build

# Start with Local whisper.cpp AI speech server
npm run docker:up:ai

# Run full test suite (PGlite in-memory, no Docker needed)
npm test

# Run code quality checks
npm run typecheck && npm run lint
```

### Health & Readiness Endpoints:
- `GET /api/health`: Database connection and memory health.
- `GET /api/ready`: Readiness probe for container orchestrators (Kubernetes / Docker Swarm).
- `GET /metrics`: Prometheus-compatible operational metrics.
