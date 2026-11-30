# @asha/design-tokens

**Purpose.** Colours, spacing, touch-target sizes, typography and icon names shared by web and the future React Native app.

**Who it serves.** ASHA workers with low literacy on cheap, sunlit phone screens; also keeps ANM dashboard and admin visually consistent.

**Why it exists.** Colour must mean one thing everywhere (red = danger, green = done, amber = pending). A shared package stops web and mobile drifting apart.

**Key design decisions**

- Every colour is a `{bg, fg}` pair whose contrast is unit-tested (WCAG AA, 4.5:1). Amber uses dark text because white on amber fails.
- Minimum touch target 64px, body text 18px, numbers 48px.
- Icon names are a closed list of pictograms, so UI code cannot invent an icon-less action.

**Public interface.** `colours`, `surface`, `iconNames`/`IconName`, `spacing`, `touch`, `typography`, `contrastRatio(a, b)`.

**How to test.** `npm test` from the repo root.
