# UI restyle dashboard · recupero (navy band) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Pull request 3 of the dashboard restyle: the top of the dashboard (greeting, period, the four recovery cards, the other values, the HRV and sleep charts) moves into a navy band like the landing hero, with the data drawn in coral.

**Architecture:** Only `features/home` changes, plus a `tone` input on the shared `PageHeader`, a `tone` field on the recovery `Badge`, a few colours in `palette.ts` and tokens in `styles.css`. The sparkline, metric card and the two charts are used only by the dashboard, so they change in place (no light variant to keep). The activities table stays below the band, as it is: pull request 4 replaces it.

**Tech Stack:** Angular 22 signals, Tailwind CSS v4 `@theme` tokens, ECharts 6 via `shared/charts`, Vitest via `ng test`.

**Spec:** `docs/superpowers/specs/2026-12-19-ui-restyle-dashboard-design.md`, sections "Tokens", "Colour rule", "Dashboard" (item 1), "Phone". Mockups: canvas page "Dashboard · nuove proposte", artboards "Proposta 1 · Notte e corallo" and its phone version.

## Global Constraints

- Branch `feature/ui-restyle-recovery` from `main`; pull request in English.
- Band: `navy`, radius 22 px (20 px on phones), shadow `0 24px 48px -28px rgb(21 27 44 / 70%)`, white text; 14 px side margins on phones.
- Period selector on a white 8 % track, 8 px radius: selected `bg-coral text-navy`, others white.
- Cards `navy-raised`, 14 px: badge (11 px, 6 px radius) on its own line, then a coral dot and the label, the value, the detail in `muted-on-navy`, the coral sparkline with a 16 % coral area.
- Badge tones on navy: positive `rgb(74 222 128 / 16%)` with `#86efac` text; neutral white 10 % with white text; alert (HRV "Scarso") coral with navy text — never white on coral.
- Chips and chart panels `navy-panel` with a `navy-line` border.
- HRV: coral line and dots, coral area 14 %, normal range in `navy-track`, weekly average dashed white 50 %. Sleep stages bottom-up: profondo coral, leggero `coral-soft`, REM `#7f8aa8`, sveglio `#e6e3dc`; legend above the chart. Axis labels `muted-on-navy`, grid lines white at low alpha.
- Focus rings inside the band are white (coral selected button, coral data).
- Copy unchanged except the visible "Recupero" heading; behaviour, links and empty and error states unchanged.
- `npm run lint`, `npm run format:check`, `npm test -- --watch=false`, `npm run build` green.

## Review Focus

- Text or rings left navy on the navy band (invisible): page header, period buttons, chips, card label and detail, "Nessun dato nel periodo", the error and empty states — Task 3's tests pin the header, selector and states; a grep for `text-navy` in `home.html` closes the rest.
- A sparkline with gaps (a missing night): the area must follow each segment, never bridge a gap — Task 2's `areaPath` test.
- Contrast of the badge tones on `navy-raised`, especially the alert badge (navy on coral 5.6:1, never white).
- The HRV and sleep tooltips stay readable (ECharts' default white tooltip on navy is fine; it must not inherit white text).
- Phone width 375 px: band margins, cards 2 × 2 only from `sm`, the period selector not overflowing.

---

### Task 1: Charts on navy

**Files:**
- Modify: `frontend/src/styles.css`, `frontend/src/app/shared/charts/palette.ts` (+ spec), `frontend/src/app/features/home/hrv-trend.ts`, `frontend/src/app/features/home/sleep-bars.ts`, `frontend/src/app/features/home/charts.spec.ts`

**Interfaces:**
- Produces in `palette.ts`: `CORAL_SOFT = '#ffa79f'`, `SLEEP_REM = '#7f8aa8'`, `SLEEP_AWAKE = '#e6e3dc'`, `MUTED_ON_NAVY = '#b3b8c6'`, `NAVY_TRACK = '#232c45'`.
- Produces in `styles.css`: `--color-sleep-rem`, `--color-sleep-awake`, `--color-ok-glow: #4ade80`, `--color-ok-on-navy: #86efac`, `--radius-band: 1.375rem`, `--radius-band-sm: 1.25rem`, `--shadow-band`.

- [ ] **Step 1: Failing tests** in `charts.spec.ts`:
  - sleep stages colours `[CORAL, CORAL_SOFT, SLEEP_REM, SLEEP_AWAKE]`;
  - HRV: area `withAlpha(CORAL, 0.14)`, band `NAVY_TRACK`, average line `withAlpha('#ffffff', 0.5)`;
  - both charts: axis labels `MUTED_ON_NAVY`;
  - the sleep legend comes before the chart in the DOM.
  `palette.spec.ts`: the five new constants.
- [ ] **Step 2: Run** `npm test -- --watch=false --include src/app/features/home/charts.spec.ts --include src/app/shared/charts/palette.spec.ts` — Expected: FAIL on the colours.
- [ ] **Step 3: Implement** the constants, the tokens, the new colours in `hrvOption` and `sleepOption` (split and axis lines white 8 % and 15 %), the swatches `bg-coral`, `bg-coral-soft`, `bg-sleep-rem`, `bg-sleep-awake`, the legend above the chart in `muted-on-navy`.
- [ ] **Step 4: Run** the same command — Expected: PASS.
- [ ] **Step 5: Commit** `feat: HRV and sleep charts drawn for the navy band`

### Task 2: Coral sparkline with its area, cards on navy

**Files:**
- Modify: `frontend/src/app/features/home/sparkline.ts`, `frontend/src/app/features/home/metric-card.ts`, `frontend/src/app/features/home/charts.spec.ts`

**Interfaces:**
- Produces: `areaPath(points: readonly (Point | null)[], baseline: number): string` in `sparkline.ts` — one closed shape per run of present points, down to `baseline`; a lone point gives no area.
- `MetricCard` template order: `[badge]` slot, label row (coral dot + `h3` link), value, detail, default slot (chart) at the bottom.

- [ ] **Step 1: Failing tests:**
  - `areaPath` with `[a, b, null, c, d]` gives two `M…Z` shapes, each closing at the baseline;
  - a lone point gives `''`;
  - the sparkline line has `stroke-coral` and its area `fill-coral` at 16 %, with no end dot.
  - A metric card test: `bg-navy-raised`, label in an `h3`, the detail `text-muted-on-navy`, the badge before the label.
- [ ] **Step 2: Run** `npm test -- --watch=false --include src/app/features/home/charts.spec.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.** Sparkline 200 × 36 viewBox, line 2.5. Card: `rounded-2xl bg-navy-raised p-5 text-white shadow-[inset_0_1px_0_rgb(255_255_255/6%)] hover:ring-1 hover:ring-white/20`; value `text-4xl font-bold tracking-tight`; unit and detail `text-muted-on-navy`; focus `after:outline-white`. Update the existing sparkline tests for the removed dot (ruling).
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `feat: coral sparklines and recovery cards on navy`

### Task 3: The navy band on the dashboard

**Files:**
- Modify: `frontend/src/app/shared/page-header.ts` (+ spec), `frontend/src/app/features/recovery/labels.ts`, `frontend/src/app/features/home/home.ts`, `frontend/src/app/features/home/home.html`, `frontend/src/app/features/home/home.spec.ts`

**Interfaces:**
- `PageHeader.tone = input<'light' | 'dark'>('light')`: dark gives white heading, `muted-on-navy` trail and subtitle.
- `Badge` gains `tone: 'ok' | 'neutral' | 'alert'` (OK_TINT → ok, NAVY_TINT → neutral, CORAL_TINT → alert).
- `home.ts`: `BAND_BADGE: Record<Badge['tone'], string>`; every card badge uses it.

- [ ] **Step 1: Failing tests:**
  - `page-header.spec.ts`: the dark tone gives a `text-white` heading.
  - `home.spec.ts`:
    - the header, the "Recupero" heading, the cards, the chips and the two panels sit inside one `[data-testid=recovery-band]` with `bg-navy` and `rounded-band-sm`;
    - the selected period button has `bg-coral` and `text-navy`, the others `text-white`;
    - the HRV badge "Bilanciato" has `text-ok-on-navy`; the sleep, battery and resting badges have `bg-white/10`;
    - the "Collega Garmin" card and the daily error message are inside the band with white text;
    - the activities section stays outside the band.
- [ ] **Step 2: Run** `npm test -- --watch=false --include src/app/features/home/home.spec.ts --include src/app/shared/page-header.spec.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** the band:
  - wrapper `rounded-band-sm md:rounded-band bg-navy text-white shadow-band px-5 py-7 md:px-9 md:py-8`, holding the header and all the recovery states;
  - `main` `px-3.5` on phones;
  - the period selector, chips, panels, skeletons and states as in the Global Constraints;
  - the HRV panel shows "fascia normale low–high ms" on the right when the range is known.
- [ ] **Step 4: Run** the same command — Expected: PASS. Then run `grep -n "text-navy\|outline-coral\|ring-navy" src/app/features/home/home.html`. Expected: only in the activities section, in the "Collega Garmin" button (navy on coral) and in the alert badge.
- [ ] **Step 5: Commit** `feat: dashboard recovery block in a navy band`

### Task 4: Whole-app check

- [ ] Run `npm run lint && npm run format:check && npm test -- --watch=false && npm run build`. Expected: all green.
- [ ] Look at the dashboard in the preview at 1440 and 375 px, against the synthetic local API in the scratchpad (Docker is off): the band, the cards, the charts and their tooltips.
