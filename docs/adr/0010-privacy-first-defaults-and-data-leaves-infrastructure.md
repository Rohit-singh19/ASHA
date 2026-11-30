# ADR 0010: Privacy-first defaults and the data-leaves-infrastructure flag

Status: accepted (Phase 3), with one default awaiting a product decision (see Consequences)

## Context

The data is health information about pregnant women and children, in a country with the Digital Personal Data Protection Act, 2023 (consent, purpose limitation, data minimisation). Some AI services are cloud APIs; sending a visit's audio or transcript to them is a data transfer that admins and districts must be able to see and control.

## Options considered

1. **Trust every provider.** Simple, but invisible and hard to defend.
2. **A global "no cloud" switch.** Blunt: it would also disable harmless uses.
3. **A per-model flag plus a per-district rule, enforced in routing (chosen).**

## Decision

- Every registry entry has `dataLeavesInfrastructure`. It is true for cloud APIs and for the browser's Web Speech API (Chrome sends audio to the browser vendor). It is shown in admin and on the landing page.
- Routing treats it as a **hard filter**, before any rule:
  - the preset **Privacy first** excludes every model with the flag;
  - `privacy.districtAllowsCloud = false` excludes flagged models for requests that contain health data (all visit speech and conversation do).
- **Emergencies** ignore the preset (a delay costs more than a transfer) but still obey the district setting, because that is a legal boundary and not a tuning preference.
- Audio is not stored. Logs and audit entries hold ids and field names, never health values or transcripts; pino redacts name, fields and transcript keys.
- API keys come from environment variables. An admin may store a key in the database only if `APP_SECRET` is set (AES-256-GCM); otherwise that feature is off with a clear message. Keys are never returned: clients and admins see `keySet` and `keySource` only.
- Models never give medical advice or decide danger (ADR 0006), so a cloud model sees a transcript but never has authority over a clinical outcome.

## Consequences

- Admins can answer "where does the data go?" from one screen, and the simulator shows why a model was or was not chosen.
- **Open decision:** the demo seed sets `districtAllowsCloud: true` so the keyless default (Web Speech) works with no setup. A strictly private-by-default deployment would set it to `false`, which today leaves speech with only tap and text input until the offline speech pack or a self-hosted service exists. The product owner should choose the default for real deployments.
- Full DPDP implementation (consent management, retention, correction, deletion) is P2; this ADR covers the data-flow controls built now.
