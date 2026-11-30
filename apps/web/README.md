# @asha/web

**Purpose.** The React app people actually use: the landing page, the ASHA voice app (`/asha`), and, in later phases, the ANM dashboard (`/dashboard`) and admin (`/admin`). It installs as a PWA and keeps working with no network.

**Who it serves.** Primarily Sunita: an ASHA worker on a cheap shared Android phone, low literacy, hands full, in a noisy home, often offline. Then ANMs and admins on a laptop.

**Why it exists.** Everything is designed so a first-time smartphone user can do the work by speaking, or with one large tap, and never has to type or read much (docs/adr/0002, 0003, 0008).

**Key design decisions**

- **Voice-first, not voice-only.** Every screen has the same few big controls: a red emergency button at the top (always the same place), help, back, home, and a mic. Every action has an icon and a label, never text alone. Buttons are at least 64 px tall. Colour means one thing (red danger, green done, amber pending) and always comes with an icon.
- **The controller has no React in it.** `features/asha/controller.ts` runs the dialog reducer from `voice-core` and performs its effects through injected ports (store, sync, speaker, timers, phone dialler). The whole conversation, offline behaviour, undo window, emergency and consent flow are unit-tested without a browser; React only draws state.
- **Offline-first.** IndexedDB (`offline/store.ts`), an outbox and a sync engine with exponential backoff (`offline/sync.ts`). A visit is saved on the phone the moment she says yes, held for the 10-second undo window, then sent. See ADR 0002.
- **Speech is routed, not hard-wired.** `voice/stt.ts` runs the same `decideRoute` as the server against the cached policy to choose: the browser recogniser (default, keyless), or a recording sent to a server model (VAD, then `POST /api/voice/transcribe`), or none (tap and text). Silero VAD and ONNX Runtime load lazily on first use (ADR 0003).
- **Always captioned.** Every spoken line is also shown as large text; quiet mode shows private lines without speaking them.
- **Typing is hidden, not removed.** "बोल नहीं पा रहे? लिखें" opens a text box that feeds the same path as speech. It opens by itself when speech is unavailable, and lets the whole flow be tried without a microphone.
- **Small first download.** A tiny history router instead of a library; the dashboard, admin and the ASHA app are separate chunks; the voice stack is lazy. First load for the ASHA app is about 133 KB gzipped (budget 250 KB).

**Layout.** `src/features/{asha,auth,landing,dashboard,admin}`, `src/voice` (earcons, speaker, VAD listener, speech-path chooser), `src/offline`, `src/components/ui` (icons, big buttons), `public/` (manifest, service worker, audio pack manifest).

**Run.** From the repo root: `npm run dev` starts PostgreSQL (Docker), the API on 3001 and this app on http://localhost:5173 (it proxies `/api`). In Docker the server serves the built app on port 3000.

**Known limits**

- Live speech has not been exercised with a microphone in automated testing; the flow was driven through the text fallback in Chrome, and the VAD was verified to load.
- Voice barge-in (speaking over the app) is P1; tapping the mic while it talks works.
- Prompt recordings (audio pack) are not produced yet, so speech uses the phone's own voice, or text if it has none for the language.
- Rejected sync items are counted but have no review screen yet. Quick-lock for shared phones is P1.
- Deep links reload into Home (the start greeting navigates there).

**How to test.** `npx vitest run apps/web` (offline engine, controller flows, speech-path choice, speaker, API client). Type-check and build: `npm run build -w @asha/web`.
