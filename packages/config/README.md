# @asha/config

**Purpose.** Shared TypeScript compiler settings (`tsconfig.base.json`) for every package and app.

**Who it serves.** Developers.

**Why it exists.** One strict baseline (`strict`, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`) so web, server and packages fail the same way. ESLint and Prettier config live at the repo root (`eslint.config.js`, `.prettierrc.json`) because both tools look there.

**Key design decisions.** `types: []` so no ambient Node or DOM typings leak into the pure packages; add `lib`/`types` per package that needs them. `moduleResolution: Bundler` because Vite and the server bundle consume TypeScript source directly.

**Public interface.** `extends: "../config/tsconfig.base.json"`.

**How to test.** `npm run typecheck` from the repo root.
