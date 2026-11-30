# ADR 0002: Offline-first with append-only visits

Status: accepted (Phase 4; the server side was built in Phase 2)

## Context

ASHA workers visit homes in villages with patchy or no network, sometimes for hours. A record lost because the network dropped mid-save, or two phones overwriting each other's clinical data, is not acceptable. Phones are cheap, shared and sometimes restarted or cleared.

## Options considered

1. **Online-first with a retry.** Simple, but a save blocks on the network and fails in exactly the places this app is used.
2. **Full two-way sync with conflict resolution (CRDTs or last-write-wins).** Powerful, but clinical records must never be silently overwritten, and the complexity is out of proportion to the data.
3. **Local write first, outbox, idempotent append-only server (chosen).**

## Decision

- Every record is written to **IndexedDB first**, then queued in an **outbox**. Saving never waits for the network.
- Every write carries a **client-generated UUID** (`clientId`, `id`) and the server stores it idempotently: sending the same item twice returns the existing record. A retry after a dropped connection can never create a duplicate, and one ASHA cannot reuse another's id.
- **Visits are append-only.** A correction is a new row with `supersedes` pointing at the earlier one; nothing is overwritten, so sync can never destroy clinical data.
- **Master data is server-authoritative** (beneficiaries, due list): replaced on every successful sync, never merged.
- The outbox is sent in batches of at most 200 by `POST /api/sync`. One bad item never blocks the rest; a refused item is kept and shown, not dropped. A network error keeps everything and retries with exponential backoff (2 s doubling to 5 min, with jitter).
- A saved visit is **held for the 10-second undo window** before it is eligible to leave the phone, so "पिछला बदलो" can remove it cleanly. Emergencies and consents are never held.
- **Danger rules run on the device** (`evaluateDanger`), so the warning appears with no network. The server recomputes danger on arrival and raises the alert itself. When offline the app does not say the ANM was informed; it tells her to phone if urgent.
- A service worker caches the app shell, the Silero model and the prompt audio. A shared phone is wiped (`clearUserData`) when a different person signs in.

## Consequences

- The app is usable and records are safe through any network outage. The server is the only place alerts reach the ANM, so an alert from an offline visit is delayed until sync; the spoken message makes that explicit.
- IndexedDB can be cleared by the browser under storage pressure. Anything not yet synced would be lost then; mitigated by syncing as soon as there is a network, and a sync badge showing what is still waiting.
- Rejected items stay in the outbox as `rejected` and are counted on the sync badge in red; a review screen for them is not built yet.
- Visit history grows with corrections; reads must pick the latest version per chain (not needed until correction UI exists).
