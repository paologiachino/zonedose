# UI restyle PR 4: the recovery pages — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The four recovery pages (`/recovery/:metric/:date`: HRV, Sonno, Body Battery, FC a riposo) open with a navy band holding the date stepper, the measure switch and the day's headline figures; the detail and the 30-day trend sit on paper in the shared cards.

**Architecture:** One page component (`features/recovery/recovery.ts` + `recovery.html`) serves the four measures. The band uses `app-page-band` and `app-figure-tile tone="dark"`; the paper side uses `app-card` and the class helpers in `shared/ui/ui-classes.ts`. Pure helpers in `metrics.ts` split the day's figures into tiles and chips; the HRV status leaves the figures and becomes a badge on navy, with the badge colours the dashboard already uses (`BAND_BADGE`, moved from `home.ts` to `recovery/labels.ts` so both import it).

**Tech Stack:** Angular 22 (standalone, signals), Tailwind v4, ECharts, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-20-ui-restyle-pages-design.md` (sections "Colour rule for charts and maps" — recovery charts —, "Pages" 6, "Phone", "Constraints").

## Global Constraints

- Navy band like the dashboard's: `app-page-band`; figure tiles on navy (`navy-raised`, label and unit `muted-on-navy`, value white); chips `navy-raised` with label `muted-on-navy` and value white.
- The first four figures of `figures()` are tiles, the rest chips, in `metrics.ts` order. Optional values that are missing are already left out by `figures()`; required ones keep "—" as today.
- HRV "Stato" is a word: a badge on navy above the tiles, colours from `BAND_BADGE[tone]` (ok `bg-ok-glow/16 text-ok-on-navy`, neutral `bg-white/10 text-white`, alert `bg-coral text-navy`).
- Measure switch: still links with `aria-current="page"`, drawn as the segmented control on navy (`segment(on)` inside a `bg-white/8` track). Date stepper: on-navy buttons (`button('on-navy')`).
- Sleep stages use the dashboard's colours: profondo `bg-coral`, leggero `bg-coral-soft`, REM `bg-sleep-rem`, sveglio `bg-sleep-awake`; 2 px white gaps (`gap-0.5`) and every stage named in the list under the bar.
- Sleep score components: the quality "Ottimo" in `text-ok`, the others navy.
- Charts keep their colours: the day curve coral (Paolo's revision makes data lines coral on the activity detail too), the 30-day trend navy with the chosen day a coral dot.
- No white text on coral. No text cut with an ellipsis. Copy as today. Italian copy, English code. Tests never call the backend. Lint, Prettier, Vitest, build green. No new dependencies.
- Phone: no sideways scroll at 375 px; band tiles 2 × 2; band actions under the title and wrapping.

## Review Focus

1. **A day with no data at all** (detail answers with every value null): the band shows tiles with "—" as today, no badge, no chips row, no empty chips container. Test in Task 2.
2. **HRV without a status** (`hrv_status` null or `NONE`): no badge and no "Stato" anywhere. Test in Task 1.
3. **Sleep night with fewer than four figures plus optional ones missing** (no nap, no SpO2): tiles move up, chips only for what exists. Test in Task 1 (`splitFigures` with 3 and with 9 figures).
4. **Today** (no next day): the "›" placeholder stays visible but inert (`aria-hidden`, muted on navy), not a link. Test in Task 2.
5. **The detail fails to load**: the band still shows trail, title, stepper and switch; the error is an `ALERT` on paper under the band. Test in Task 2.

---

### Task 1: Figures split and the HRV badge

**Files:**
- Modify: `frontend/src/app/features/recovery/metrics.ts`, `labels.ts`; `frontend/src/app/features/home/home.ts` (imports `BAND_BADGE` from labels)
- Create test: `frontend/src/app/features/recovery/metrics.spec.ts`
- Test: `labels.spec.ts`

**Interfaces:**
- Produces:
  - `export const BAND_BADGE: Record<Badge['tone'], string>` in `labels.ts` (moved, same values).
  - `export function splitFigures(figures: readonly Figure[]): { tiles: Figure[]; chips: Figure[] }` in `metrics.ts`: first four tiles, the rest chips.
  - `export function hrvBadge(day: GarminDayDetail): { label: string; classes: string } | null` in `metrics.ts`: `HRV_BADGES[status]` with `BAND_BADGE[tone]`, null without a status or for `NONE`.
  - `figures('hrv', …)` no longer returns "Stato".

- [ ] **Step 1: Write the failing tests** in `metrics.spec.ts`
  - "splits the first four figures into tiles and the rest into chips": 9 figures → 4 tiles, 5 chips, order kept; 3 figures → 3 tiles, 0 chips.
  - "gives the HRV status as a badge on navy, not as a figure": `hrvBadge` for `BALANCED` → `{ label: 'Bilanciato', classes: BAND_BADGE.ok }`; `POOR` → `BAND_BADGE.alert` (`bg-coral text-navy`); `null` and `NONE` → null; `figures('hrv', day, [])` labels do not include "Stato".
  - `labels.spec.ts` — "colours badges on the band by tone": `BAND_BADGE.alert` is `'bg-coral text-navy'` (no white text on coral).
- [ ] **Step 2: Run them and watch them fail**
  Run: `cd frontend && npm test -- --watch=false --include src/app/features/recovery`
  Expected: FAIL, `splitFigures`, `hrvBadge`, `BAND_BADGE` not exported from these files.
- [ ] **Step 3: Implement** as the Interfaces block says; `home.ts` imports `BAND_BADGE` from `../recovery/labels` and drops its own copy.
- [ ] **Step 4: Run them and watch them pass**, then `npm test -- --watch=false --include src/app/features/home`. The recovery page test that expected `Stato: 'Bilanciato'` among the figures is updated in Task 2 (it reads the badge there); if it fails here, change its expectation to drop `Stato` now and assert the badge in Task 2.
- [ ] **Step 5: Commit** — `feat: recovery figures split into tiles and chips, HRV status as a badge on navy`

### Task 2: The navy band

**Files:**
- Modify: `frontend/src/app/features/recovery/recovery.html`, `recovery.ts`
- Test: `recovery.spec.ts`

**Interfaces:**
- Consumes: `splitFigures`, `hrvBadge`, `Figure` (Task 1); `PageBand`, `FigureTile`, `button`, `segment`, `ALERT`, `LINK` from `shared/ui`.
- Produces: in `recovery.ts`, `band = computed(() => splitFigures(this.figures()))` and `badge = computed(() => hrvBadge(detail) or null)`.

- [ ] **Step 1: Write the failing tests** in `recovery.spec.ts`
  - Update the `figures(page)` helper to read tiles and chips inside `[aria-label="Valori del giorno"]`: each `app-figure-tile` (`[data-part=label]` → `[data-part=value]` text, nbsp normalized to a space) and each `[data-test="figure-chip"]` (`[data-part=label]` → `[data-part=value]`). The existing expectations keep their values; the HRV one drops `Stato`.
  - "opens with a navy band": `app-page-band` holds the `h1`, the subtitle, the links "Giorno precedente"/"Giorno successivo" with `bg-white/8`, the date input, the `nav[aria-label="Misure"]` with the current link `bg-coral` + `aria-current="page"`, and `[aria-label="Valori del giorno"]`.
  - "puts the first four figures in tiles and the rest in chips": sleep → 4 `app-figure-tile` (Punteggio, Durata, Inizio sonno, Sveglia) and 4 chips (Risvegli, Respirazione, Battito medio, Ossigenazione); heart rate → 4 tiles and no chips container.
  - "shows the HRV status as a badge above the tiles": text "Bilanciato" in an element with `text-ok-on-navy` inside the band; with `hrv_status: null` no badge.
  - "keeps the band when the day cannot be read": the band and its stepper are there; the alert sits outside `app-page-band` and has `border-danger-line`.
  - "leaves the next day inert on today": on today, the "›" is a `span[aria-hidden]`, not a link.
  - "shows dashes for a day without data": every value null → 4 tiles with "—", no chips container, no badge.
- [ ] **Step 2: Run them and watch them fail** — `npm test -- --watch=false --include src/app/features/recovery/recovery.spec.ts`.
- [ ] **Step 3: Implement** — `main`: `mx-auto flex max-w-7xl flex-col gap-6 px-3.5 py-6 sm:px-6 md:px-10`; "← Dashboard" link with `LINK`. `app-page-band [trail] [heading] [subtitle]`; one single-root `<div bandActions class="flex flex-wrap items-center gap-2">` with the stepper (links `button('on-navy')`, date input `rounded-lg border border-white/16 bg-white/8 px-3 py-2 text-sm font-bold text-white [color-scheme:dark]`, the inert "›" `text-white/30`). Under the header: the switch (`nav` with `flex w-fit max-w-full flex-wrap gap-1 rounded-xl bg-white/8 p-1`, links `segment(on)`), then the values section: badge (`inline-block rounded-md px-2 py-0.5 text-xs font-bold` + `badge().classes`), tiles in `grid grid-cols-2 gap-3 lg:grid-cols-4` with `[unit]="f.note || undefined"`, chips in `flex flex-wrap gap-2` only when there are chips (`rounded-lg bg-navy-raised px-3 py-1.5 text-sm`, label `text-muted-on-navy`, value `font-bold text-white`). Loading: `h-28 animate-pulse rounded-2xl bg-navy-raised` inside the band. Failed: the `ALERT` paragraph after the band.
- [ ] **Step 4: Run them and watch them pass**, then the folder.
- [ ] **Step 5: Commit** — `feat: recovery pages open with a navy band, stepper, measure switch and figure tiles`

### Task 3: The cards on paper

**Files:**
- Modify: `frontend/src/app/features/recovery/recovery.html`, `recovery.ts` (`PHASES` classes, `ui` helpers)
- Test: `recovery.spec.ts`

**Interfaces:**
- Consumes: `Card` from `shared/ui/card.ts`, `LINK`.
- Produces: nothing new.

- [ ] **Step 1: Write the failing tests**
  - "draws the sleep stages in the dashboard's colours, each named": the bar segments carry `bg-coral`, `bg-coral-soft`, `bg-sleep-rem`, `bg-sleep-awake` in that order; the bar has `gap-0.5`; the list names each stage with its time and share.
  - "marks an excellent component in green": with a component of quality `EXCELLENT`, its "Ottimo" has `text-ok`; a `GOOD` one has no `text-ok`.
  - "puts the detail and the trend in shared cards": the stages, components, curve, events and trend sections are `app-card` (or sit in one); their `h2` have `text-lg font-bold`; the not-found page is an `app-card` with its link `text-coral-deep`; the "← Dashboard" link has `text-coral-deep`.
  - "explains a missing key in a pearl box": a 404 curve → `[role=alert]` with `bg-pearl` and the "Apri il profilo" link `text-coral-deep`.
- [ ] **Step 2: Run them and watch them fail.**
- [ ] **Step 3: Implement** — sections become `<app-card>` with the same `aria-label`s on an inner `section` (the tests read `[aria-label="Fasi del sonno"]` etc.); headings `h2 class="text-lg font-bold"`; secondary text `text-muted`; dividers `divide-hairline`; `PHASES` classes as in Global Constraints; the "Ottimo" quality `text-ok` via `c.quality === 'Ottimo'`.
- [ ] **Step 4: Run them and watch them pass**, then the folder.
- [ ] **Step 5: Commit** — `feat: recovery detail and trend in shared cards, sleep stages in the dashboard's colours`

### Task 4: Whole check

- [ ] **Step 1: No stray colours**
  Run: `cd frontend && grep -rnE "slate-|indigo-|gray-|ring-navy|bg-navy/35|bg-navy/70|font-display" src/app/features/recovery --include=*.html --include=*.ts --exclude=*.spec.ts`
  Expected: no output.
- [ ] **Step 2: Lint, format, tests, build** — `npm run lint`, `npm run format:check`, `npm test -- --watch=false`, `npm run build`, each exit 0.
- [ ] **Step 3: Visual check** with the synthetic mock API (add the day detail and curve routes the page reads, synthetic data only): the four measures at desktop width and at 375 px. Expected: `document.documentElement.scrollWidth === innerWidth` at 375 px; tiles 2 × 2; stepper and switch wrap under the title.
