# UI restyle foundation (Inter, radii, navy tokens) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Pull request 1 of the dashboard restyle: the new navy value and band tokens, Inter instead of Nunito, sharper radii, and the landing adapted to them.

**Architecture:** Tokens live in the `@theme` block of `frontend/src/styles.css`, so Tailwind classes pick them up everywhere; colours used outside Tailwind (ECharts, MapLibre, inline styles) come from `shared/charts/palette.ts`. Radii change globally by overriding Tailwind's `--radius-2xl`; the landing drops its arbitrary radii and its 800 weight.

**Tech Stack:** Angular 22, Tailwind CSS v4, Vitest via `ng test`, `@fontsource/inter` 5.x (OFL-1.1).

**Spec:** `docs/superpowers/specs/2026-12-19-ui-restyle-dashboard-design.md` (sections Tokens, Typography, Shape, Delivery step 1). Earlier spec it partly supersedes: `docs/superpowers/specs/2026-12-19-ui-restyle-design.md`.

## Global Constraints

- Branch `feature/ui-restyle-dashboard`, pull request to `staging`; commits in English with `feat:`/`fix:`/`chore:`/`docs:`/`test:` prefixes.
- Navy is `#151b2c` (was `#141b2d`). New tokens: `navy-raised #1f2840`, `navy-panel #1a2236`, `navy-line #2c3550`, `navy-track #232c45`, `coral-soft #ffa79f`. Other tokens unchanged.
- Inter 400, 500, 600, 700 self-hosted (`@fontsource/inter`); `@fontsource/nunito` removed; Sora 600 stays for the logo only.
- No 800 weight anywhere: `font-extrabold` becomes `font-bold`.
- Radii: cards and panels 14 px (`rounded-2xl`), buttons and menu items 8 px (`rounded-lg`, Tailwind default), badges 6 px (`rounded-md`, default); landing pills stay `rounded-full`.
- Tests never call the backend; `npm run lint`, `npm run format:check`, `npm test -- --watch=false`, `npm run build` all green.
- Copy unchanged; code and comments in English.

## Review Focus

- A hard-coded old navy left somewhere (inline style, chart option, map paint): everything navy must read `#151b2c` — Task 1 greps for `141b2d` and `20,27,45`.
- Inter not loading in the build (wrong import path) silently falls back to the system font: Task 2 checks the built CSS contains `inter-latin-400`.
- A component still asking for weight 800 renders a faux-bold Inter: Task 3's test pins `font-extrabold` absent from the landing; Task 2's grep covers the rest of `src/app`.
- `rounded-2xl` shrinking from 16 to 14 px on every internal page (metric cards, panels): intended, checked visually in Task 4.
- The hero title loses its contrast between the 500 first line and the bold second line: checked visually in Task 4 at 1440 and 375 px.

---

### Task 1: One navy value for code outside Tailwind

**Files:**
- Create: `frontend/src/app/shared/charts/palette.spec.ts`
- Modify: `frontend/src/app/shared/charts/palette.ts`, `frontend/src/app/features/activities/format.ts`, `frontend/src/app/features/activities/format.spec.ts`, `frontend/src/app/features/segments/segments-map.ts`, `frontend/src/app/features/auth/activity-preview.ts`

**Interfaces:**
- Produces: `NAVY = '#151b2c'` (exported, unchanged name) in `shared/charts/palette.ts`; `CORAL` unchanged.

- [ ] **Step 1: Write the failing tests**

`palette.spec.ts`:

```ts
import { CORAL, NAVY, withAlpha } from './palette';

describe('palette', () => {
  it('uses the theme navy and coral', () => {
    expect(NAVY).toBe('#151b2c');
    expect(CORAL).toBe('#ff5a4e');
  });

  it('adds transparency to a theme colour', () => {
    expect(withAlpha(NAVY, 0.35)).toBe('rgba(21, 27, 44, 0.35)');
  });
});
```

In `format.spec.ts` change the three `text: '#141b2d'` expectations to `text: '#151b2c'`.

- [ ] **Step 2: Run them to see them fail**

Run: `npm test -- --watch=false --include src/app/shared/charts/palette.spec.ts --include src/app/features/activities/format.spec.ts`
Expected: FAIL, `expected '#141b2d' to be '#151b2c'` (and the rgba and effect colour cases).

- [ ] **Step 3: Implement**

- `palette.ts`: `NAVY = '#151b2c'`; update its comment to name `--color-navy`.
- `format.ts`: every `text: '#141b2d'` in the effect colours becomes `text: NAVY`, imported from `../../shared/charts/palette`.
- `segments-map.ts`: `'line-color': '#141b2d'` becomes `NAVY` (same import).
- `activity-preview.ts`: the shadow `rgba(20,27,45,0.18)` becomes `rgba(21,27,44,0.18)`.

- [ ] **Step 4: Run the tests and the grep**

Run: `npm test -- --watch=false --include src/app/shared/charts/palette.spec.ts --include src/app/features/activities/format.spec.ts`
Expected: PASS.
Run: `grep -rni "141b2d\|20,27,45\|20, 27, 45" src`
Expected: only `src/styles.css` (changed in Task 2).

- [ ] **Step 5: Commit**

```bash
git add src/app/shared/charts src/app/features/activities/format.ts src/app/features/activities/format.spec.ts src/app/features/segments/segments-map.ts src/app/features/auth/activity-preview.ts
git commit -m "feat: navy #151b2c for charts, maps and effect badges"
```

### Task 2: Tokens, Inter and radii in the theme

**Files:**
- Modify: `frontend/src/styles.css`, `frontend/package.json`, `frontend/package-lock.json`

**Interfaces:**
- Consumes: Task 1's navy value (must match `--color-navy`).
- Produces: Tailwind classes `bg-navy-raised`, `bg-navy-panel`, `border-navy-line`, `bg-navy-track`, `bg-coral-soft` (and their `text-`/`fill-` variants) for PRs 3 and 4; `rounded-2xl` = 14 px.

No unit test can see a CSS custom property here (jsdom does not load `styles.css`); the build and the grep below are the check.

- [ ] **Step 1: Swap the font packages**

Run: `npm uninstall @fontsource/nunito && npm install @fontsource/inter@^5.3.2`
Expected: `package.json` lists `@fontsource/inter`, not `@fontsource/nunito`.

- [ ] **Step 2: Edit `styles.css`**

- Imports: `@fontsource/inter/400.css`, `500.css`, `600.css`, `700.css`, and `@fontsource/sora/600.css`; drop the Nunito imports. Header comment: Inter is the text and display font, Sora only the logo.
- `@theme`: `--color-navy: #151b2c`; add `--color-navy-raised: #1f2840`, `--color-navy-panel: #1a2236`, `--color-navy-line: #2c3550`, `--color-navy-track: #232c45`, `--color-coral-soft: #ffa79f`; `--font-sans` and `--font-display` become `'Inter', ui-sans-serif, system-ui, sans-serif`; add `--radius-2xl: 0.875rem` with a comment "cards and panels: 14 px".
- Rewrite the palette comment's coral rule to the spec's: coral is the action colour and the logo mark, and the data colour inside the dashboard's navy band only; never in zone charts. Say what the `navy-*` tokens are for (the dashboard band) and that `coral-soft` is the second sleep stage on navy.

- [ ] **Step 3: Build and check the output**

Run: `npm run build`
Expected: success.
Run: `grep -l "inter-latin-400" dist/*/browser/*.css && ! grep -rq "nunito" dist`
Expected: one CSS file listed, exit status 0.
Run: `grep -rn "font-extrabold" src/app | grep -v "features/auth/"`
Expected: no output (the landing is Task 3).

- [ ] **Step 4: Commit**

```bash
git add src/styles.css package.json package-lock.json
git commit -m "feat: Inter, 14 px cards and the navy band tokens"
```

### Task 3: The landing on the new type and radii

**Files:**
- Modify: `frontend/src/app/features/auth/login.html`, `frontend/src/app/features/auth/activity-preview.ts`, `frontend/src/app/features/auth/login.spec.ts`, `frontend/src/app/features/auth/activity-preview.spec.ts`

**Interfaces:**
- Consumes: Task 2's `rounded-2xl` (14 px) and Inter weights 400–700.

- [ ] **Step 1: Write the failing tests**

In `login.spec.ts`:

```ts
it('uses no weight above bold and no ad hoc radius', async () => {
  const el = await render();
  expect(el.querySelectorAll('.font-extrabold').length).toBe(0);
  expect(el.querySelectorAll('[class*="rounded-["]').length).toBe(0);
});
```

In `activity-preview.spec.ts`, the same test named `'uses no weight above bold and no ad hoc radius'` on its own `render()`.

- [ ] **Step 2: Run them to see them fail**

Run: `npm test -- --watch=false --include src/app/features/auth/login.spec.ts --include src/app/features/auth/activity-preview.spec.ts`
Expected: FAIL in both files: the counts of `.font-extrabold` (and of `rounded-[` in the preview and the sport tiles) are not 0.

- [ ] **Step 3: Implement**

- Every `font-extrabold` becomes `font-bold` in both files (the hero's second line, the pills, the buttons, the eyebrows, the numbered badges, the card).
- `rounded-[22px]` (sport photos and placeholder) and `rounded-[28px]` (activity card) become `rounded-2xl`.
- Pills and pill buttons keep `rounded-full`; nothing else changes.

- [ ] **Step 4: Run the landing tests**

Run: `npm test -- --watch=false --include src/app/features/auth/login.spec.ts --include src/app/features/auth/activity-preview.spec.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/app/features/auth
git commit -m "feat: landing in Inter with 14 px cards"
```

### Task 4: Whole-app check

- [ ] **Step 1: Style and tests**

Run: `npm run lint && npm run format:check && npm test -- --watch=false && npm run build`
Expected: all green, no test count lower than before the branch.

- [ ] **Step 2: Look at it**

Start the `frontend` preview (`.claude/launch.json`) and check, at 1440 and 375 px:
- the landing: Inter everywhere but the Sora wordmark, the hero's 500/bold contrast, 14 px card and tiles, no console error;
- one signed-in page (dashboard): cards at 14 px, nothing clipped.
Expected: as described; take a screenshot of each for the pull request.

- [ ] **Step 3: Pull request**

Push the branch and open a pull request to `staging`, in English: what changes (navy value, band tokens, Inter, radii, landing), why (spec link), how to test (one command per code block), screenshots.
