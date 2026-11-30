# @asha/domain

**Purpose.** The shared vocabulary of the product: entity schemas (Zod), the organisation hierarchy and role-scoped access check, visit-type definitions, the deterministic danger rules, the model registry and routing rule schemas, and domain event types.

**Who it serves.** Everyone indirectly. ASHA workers get warnings that work offline; ANMs get alerts raised by the same rules on the server; developers get one source of truth for both.

**Why it exists.** Danger rules must be identical on the device and the server and reviewable by a clinician in one file (docs/adr/0006). Entity shapes must not drift between web, server and the future mobile app (docs/adr/0001).

**Key design decisions**

- No runtime imports (browser, Node, framework): consumed from source by web, server and React Native.
- `evaluateDanger` is a pure function. Thresholds are prototype values; `CLINICAL_REVIEW_STATUS` is `'unreviewed'` until a clinician approves them.
- Visit fields are numbers and booleans only. No free text in clinical data.
- `orgPath` on every record turns hierarchy scoping into a prefix check (`canAccess`).
- Field ranges in visit types are plausibility checks for mis-heard numbers, not clinical limits.

**Public interface.** `evaluateDanger`, `hasUrgentSign`, `CLINICAL_REVIEW_STATUS`, `visitTypes`, `missingAskKeys`, `isValidFieldValue`, `canAccess`, entity schemas (`Visit`, `Beneficiary`, `Alert`, ...), `ModelRegistryEntry`, `RoutingRule`, `LANGUAGE_CODES`, `DomainEventMap`.

**How to test.** `npx vitest run packages/domain` from the repo root.
