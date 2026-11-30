# ADR 0007: Routing engine shared between client and server

Status: accepted (Phase 1)

## Context

Which speech, conversation or voice model handles a request depends on language, network quality, privacy (does the audio contain health data; may this district's data leave our infrastructure), provider health, budget and confidence of the previous attempt. Some choices can only be made on the device (offline, device-tier models); others only on the server (self-hosted and cloud). Both sides must follow the same policy, or the device may choose a path the server then overrules (or the reverse).

## Options considered

1. **Server-only routing.** Simple, but the device cannot choose when offline or on weak networks, which is exactly when routing matters most.
2. **Separate client and server policies.** Drift is guaranteed.
3. **One pure function in a shared package (chosen).** `decideRoute(request, rules, registry, state)` returns a decision with a human-readable reason.

## Decision

- `decideRoute` lives in `packages/voice-core/src/routing` and has no I/O. Rules and the registry are data (stored in the database, edited in admin, cached on the client).
- Ordered rules per capability; the first rule whose conditions match and which has at least one eligible model wins. Every chain ends with a keyless model when one is eligible.
- Hard eligibility checks come before rules: model disabled, key not set, unhealthy, circuit open, language unsupported, offline-incapable on no network, daily budget used up, and privacy.
- **Privacy is a hard filter.** The preset Privacy first excludes every model with `dataLeavesInfrastructure: true`. A district that disallows cloud blocks cloud models for requests containing health data.
- **Emergencies ignore the preset and rules** and take the fastest healthy eligible model. The district data-residency setting still applies, because it is a legal boundary rather than a tuning preference.
- Every decision includes a reason string and the list of rejected models with why, so admins can read the decision log and a simulator can explain it.

## Consequences

- The same tests prove device and server behaviour. A change to the policy is one change.
- When the policy cannot find any eligible model (for example Privacy first before the offline speech pack exists), the decision has `primary: null` and the UI falls back to tap and text input rather than silently using a cloud model. This is deliberate and documented in `seed.ts`: Chrome's Web Speech API sends audio to the browser vendor, so it is flagged as data-leaving.
- The client needs fresh registry state (health, budgets) from the server; staleness degrades only to the last known policy, never to a privacy violation, because `dataLeavesInfrastructure` and district settings are part of the cached data.
- Circuit breakers and budget counters are server-side state passed in as `RoutingState`; the engine stays pure.
