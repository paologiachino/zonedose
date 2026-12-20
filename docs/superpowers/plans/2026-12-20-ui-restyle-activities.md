# UI restyle PR 2: the activity pages — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The activities list, the activity detail (navy band, artboard A) and the compare page use the "Notte e corallo" pieces from PR 1, with charts and maps in navy and coral.

**Architecture:** Chart and map colours come from `shared/charts/palette.ts`; templates use the PR 1 components (`app-page-band`, `app-figure-tile`, `app-card`, `app-chip-group`) and class helpers (`shared/ui/ui-classes.ts`). Two new pieces: `app-figure-list` (a card of label–value rows) and a training effect panel drawn on navy. Pure helpers pick the band's tiles and draw its decorative elevation line.

**Tech Stack:** Angular 22 (standalone, signals), Tailwind v4, ECharts, MapLibre, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-20-ui-restyle-pages-design.md` (sections "Colour rule for charts and maps", "Training effect", "Pages" 1–3, "Phone", "Constraints").

## Global Constraints

- No `slate-*`, `indigo-*`, `gray-*`, `emerald-*`, `rose-*`, `red-*`, `sky-*`, `lime-*`, `violet-*`, `teal-*`, `orange-*`, `cyan-*` classes and no old hex (`#4f46e5`, `#f97316`, `#475569`, `#64748b`, `#f1f5f9`, `#cbd5e1`, `#16a34a`, `#dc2626`, the Garmin effect hues) left in `features/activities/`.
- Data navy on paper: lines 2 px, areas navy at 8 %, grid `GRID` (#ece7dc), axis labels `MUTED`. Coral marks the chosen thing: selected stretch (coral line, coral 10 % brush), the second activity in a comparison.
- Maps: route coral; selected stretch navy; start marker white with a navy ring.
- No per-sport colours: sport badges use `badge()` (pearl on paper, `badge('dark')` on navy).
- No white text on coral. No text cut with an ellipsis (`truncate` is not allowed): long names wrap (`wrap-break-word`).
- Copy stays as today unless this plan says otherwise. Italian copy, English code.
- Tests never call the backend. Lint, Prettier, Vitest and build stay green. No new dependencies.
- Phone: no page scrolls sideways at 375 px; band tiles 2 × 2; band actions move under the title and wrap.

## Review Focus

1. **An activity without distance, heart rate or elevation** (indoor strength): the band shows the figures it has (fewer than four tiles is fine, no "—" tiles), "Altri dati" disappears when nothing is left. Test in Task 5 (`bandFigures`) and Task 6.
2. **No track, or a track without altitude**: no decorative line, no error. Test in Task 5 (`bandProfilePath` returns null) and Task 6.
3. **Training effect missing or with an unknown label**: no panel without figures; `NO_BENEFIT` and unknown labels get the white 10 % pill. Test in Task 3.
4. **A long activity name at 375 px**: wraps in the band and in the list, never cut, no sideways page scroll. Test in Task 6 and Task 7 (no `truncate`, `wrap-break-word` present); visual check in Task 9.
5. **Both compare modes**: "confronta con X" and "selezione di due" keep their behaviour; a chosen row gets `bg-chosen`. Existing tests in `activities.spec.ts` stay green; new test in Task 7.

---

### Task 1: Chart and map colours

**Files:**
- Modify: `frontend/src/app/features/activities/elevation.ts`, `line-chart.ts`, `power-curve.ts`, `format.ts` (zone bar option), `track-map.ts`
- Test: `elevation.spec.ts`, `line-chart.spec.ts`, `power-curve.spec.ts`, `format.spec.ts`, `track-map.spec.ts` (same folder)

**Interfaces:**
- Consumes: `NAVY`, `CORAL`, `WHITE`, `GRID`, `MUTED`, `withAlpha(hex, alpha)` from `shared/charts/palette.ts`.
- Produces: nothing new; option builders keep their signatures.

- [ ] **Step 1: Write the failing tests**
  - `elevation.spec.ts` — "draws the profile in navy on light grid lines, the chosen stretch in coral": on the elevation option, x and y `axisLabel.color` = `MUTED`; y `splitLine.lineStyle.color` = `GRID`; profile series `lineStyle` = `{ color: NAVY, width: 2 }`, `areaStyle.color` = `withAlpha(NAVY, 0.08)`; `brush.brushStyle` = `{ color: withAlpha(CORAL, 0.1), borderColor: CORAL, borderWidth: 1 }`.
  - `line-chart.spec.ts` — "draws its lines 2 px on light grid lines, the selection in coral": axis labels `MUTED`, split line `GRID`, every series `lineStyle.width` = 2, selection `markArea` item colour `withAlpha(CORAL, 0.1)`, legend `textStyle.color` = `NAVY`. Existing assertions with `'#4f46e5'` as the `colour` option stay (it is an input, not a theme colour).
  - `power-curve.spec.ts` and `format.spec.ts` (zone bars) — "labels its axis in muted": `yAxis.axisLabel.color` = `MUTED`. Zone bars also: `showBackground` is falsy and every bar `itemStyle` has `borderColor: NAVY, borderWidth: 1` (the lightest zones stay visible on white; spec "3:1 or labelled", reviewer minor from PR 1).
  - `track-map.spec.ts` — "draws the route coral, the chosen stretch navy, the start white with a navy ring": read the layer paint the fake map receives: route `line-color` = `CORAL`, highlight `line-color` = `NAVY`; the `ends` source gives the start `color` `WHITE` and the finish `NAVY`; the `ends` layer `circle-stroke-color` is `['get', 'ring']` with the start ring `NAVY` and the finish ring `WHITE`.
- [ ] **Step 2: Run them and watch them fail**
  Run: `cd frontend && npm test -- --watch=false --include src/app/features/activities`
  Expected: the new tests fail on the old hex values.
- [ ] **Step 3: Implement**
  Replace the hex values with the palette constants as the tests say. In `track-map.ts`: `ROUTE_COLOR = CORAL`, `HIGHLIGHT_COLOR = NAVY`, start `{ color: WHITE, ring: NAVY }`, finish `{ color: NAVY, ring: WHITE }` as feature properties; delete `START_COLOR`/`FINISH_COLOR`. Line widths 2 where the series is data.
- [ ] **Step 4: Run them and watch them pass** — same command, all green. Update older assertions that pinned the old hex (`#475569`, `#64748b`, `#f1f5f9`, `#f97316`) to the constants.
- [ ] **Step 5: Commit** — `feat: activity charts and maps in navy and coral`

### Task 2: Chart frames and controls on paper

**Files:**
- Modify: `line-chart.ts`, `zone-bars.ts`, `elevation-profile.ts`, `power-curve.ts`, `track-charts.ts`, `track-map.ts` (templates only)
- Test: their specs

**Interfaces:**
- Consumes: `chip(on)`, `button('secondary')` from `shared/ui/ui-classes.ts`.
- Produces: `CHART_FRAME` (exported from `line-chart.ts`): `'block rounded-2xl border border-hairline bg-white p-4 shadow-raised sm:p-5'`, used by every chart frame here and in Task 8.

- [ ] **Step 1: Write the failing tests** — one per component, "sits in a white raised card with no old colours": the outer `figure`/`div` has `rounded-2xl`, `border-hairline`, `shadow-raised`; `el.innerHTML` does not match `/slate-|indigo-|gray-/`. For `track-charts`: the measure chooser buttons carry `chip()` classes (`bg-navy` on the chosen one) and keep `aria-pressed`; the arrow buttons use `border-line`. For `elevation-profile`: its two small buttons use `button('secondary')` (`border-line`). For `track-map`: the frame is `rounded-2xl border border-hairline` (no shadow, the map is inside a card), the messages `text-muted`.
- [ ] **Step 2: Run, watch them fail.** Command as Task 1.
- [ ] **Step 3: Implement** with the classes above; small labels `text-muted`, values navy.
- [ ] **Step 4: Run, watch them pass.**
- [ ] **Step 5: Commit** — `feat: activity charts sit in white cards with the shared controls`

### Task 3: Training effect panel on navy

**Files:**
- Modify: `training-effect-card.ts` (becomes the panel; selector `app-training-effect`, class `TrainingEffectPanel`), `format.ts` (delete `EFFECT_COLOURS`, `NEUTRAL_EFFECT`, `effectColours`)
- Test: `training-effect-card.spec.ts`, `format.spec.ts` (drop the `effectColours` tests)

**Interfaces:**
- Consumes: `GarminActivityDetail['training']`, `trainingEffectLabel`, `formatNumber`.
- Produces: `<app-training-effect [training]="…" />`, a block for inside the navy band. Not a page section: no `app-page-section`, no entry in the section menu.

- [ ] **Step 1: Write the failing tests**
  - "shows the benefit as a coral pill with navy text": `effect_label: 'TEMPO'` → `[data-test=benefit]` text contains `Tempo`, classes contain `bg-coral` and `text-navy`; same for `'VO2MAX'` (no white text on coral).
  - "draws no benefit and unknown labels in white 10 %": `'NO_BENEFIT'` and `'SOMETHING_NEW'` → `bg-white/10`, `text-white`, no `bg-coral`.
  - "shows aerobic and anaerobic with a coral bar on a white 12 % track": `aerobic_effect: 3.2` → text `3,2`, the bar `[data-test=aerobic-bar]` has `style.width` `64%` and `bg-coral`, its track `bg-white/12`; `anaerobic_effect: null` → `—` and width `0%`.
  - "shows load and VO2 max next to each other, only when recorded": load 142 and vo2max 54 → `Carico 142`, `VO2 max 54`; with both null neither label shows.
  - "is not a collapsible section": no `app-page-section`, no `button[aria-expanded]`.
- [ ] **Step 2: Run, watch them fail.** `cd frontend && npm test -- --watch=false --include src/app/features/activities/training-effect-card.spec.ts --include src/app/features/activities/format.spec.ts`
- [ ] **Step 3: Implement** — a heading "Effetto allenamento" (`h2`, 13 px bold, `text-muted-on-navy`), the pill (`rounded-md px-2.5 py-1 text-sm font-bold`), two figures with their bars (width = `min(value, 5) / 5 × 100 %`, 4 px high, `rounded-full`), then load and VO2 max in one row. Panel box: `rounded-2xl bg-navy-raised p-4 sm:p-5`. Keep the `sr-only` "Beneficio principale: " prefix.
- [ ] **Step 4: Run, watch them pass.**
- [ ] **Step 5: Commit** — `feat: training effect panel for the navy band, one coral pill for every benefit`

### Task 4: Visibility switch and compare picker

**Files:**
- Modify: `visibility-switch.ts`, `compare-picker.ts`
- Test: `visibility-switch.spec.ts`, `compare-picker.spec.ts`

**Interfaces:**
- Consumes: `segment(on)`, `button('on-navy')`, `chip(on)`, `badge()`, `INPUT`, `LINK`, `ALERT` from `shared/ui/ui-classes.ts`.
- Produces: both components keep their selectors and inputs; both now sit on navy (Task 6).

- [ ] **Step 1: Write the failing tests**
  - Visibility: "is a segmented control on navy": group track `bg-white/8`; the chosen option has `bg-coral` and `text-navy`, the other `text-white`; `aria-pressed` and `disabled` while busy as today. The consent note is `text-muted-on-navy`, its link `text-coral`; the error `text-coral-soft` with `role=alert`.
  - Compare picker: "opens from an on-navy button into a white card": the toggle has `border-white/16`; the open panel has `bg-white`, `rounded-2xl`, `text-navy`; sport chips use `chip()` (`bg-navy` when chosen) with `aria-pressed`; the search uses `INPUT` (`bg-paper`); the "public" mark uses `badge()` (`bg-pearl`); no `/slate-|indigo-|emerald-/` in `innerHTML`.
- [ ] **Step 2: Run, watch them fail.** `cd frontend && npm test -- --watch=false --include src/app/features/activities/visibility-switch.spec.ts --include src/app/features/activities/compare-picker.spec.ts`
- [ ] **Step 3: Implement** with those classes. The picker's list rows: name navy bold, date `text-muted`, separators `divide-hairline`, hover `bg-pearl`.
- [ ] **Step 4: Run, watch them pass.**
- [ ] **Step 5: Commit** — `feat: visibility switch and compare picker for the navy band`

### Task 5: Band figures, band line, figure list, section menu

**Files:**
- Create: `frontend/src/app/features/activities/detail-figures.ts` + `detail-figures.spec.ts`
- Create: `frontend/src/app/shared/ui/figure-list.ts` + `figure-list.spec.ts`
- Modify: `frontend/src/app/shared/section-menu.ts` (+ its spec if present, else `section-menu.spec.ts`)

**Interfaces:**
- Produces:
  - `export interface Figure { label: string; value: string }` (moved here from `activity-detail.ts`).
  - `bandFigures(figures: readonly Figure[]): { tiles: Figure[]; rest: Figure[] }` — tiles: Distanza, Durata, Frequenza cardiaca media, Dislivello positivo when present, relabelled `Distanza`, `Durata`, `FC media`, `Dislivello`, in that order; when fewer than four, filled up with the first other figures in page order (labels unchanged); never more than four. `rest`: every figure not in `tiles`, in page order.
  - `bandProfilePath(altitude: readonly (number | null)[], width: number, height: number): string | null` — null with fewer than two numbers; otherwise an `M…L…` path over at most 200 evenly spaced points, nulls skipped, lowest altitude at `height`, highest at `0`, x from 0 to `width`, numbers rounded to 1 decimal. A flat profile runs across `height / 2`.
  - `<app-figure-list [figures]="Figure[]" heading?="string" />` (`shared/ui/figure-list.ts`): an `app-card` with an optional `h3`, a `dl` in one column on phones and two from `sm`, each row label (`text-muted`, 14 px) left and value (navy, bold, `text-right`) right, rows separated by `border-hairline`. Renders nothing (host `empty:hidden`, no card) when `figures` is empty.
- Consumes: `Card` from `shared/ui/card.ts`.

- [ ] **Step 1: Write the failing tests**
  - `bandFigures`: a running activity with all ten figures → tiles labels `['Distanza','Durata','FC media','Dislivello']`, `rest` labels the other six in order; an indoor strength workout with only `Durata`, `Frequenza cardiaca media`, `Calorie` → tiles `['Durata','FC media','Calorie']`, `rest` empty; one with `Distanza`, `Durata`, `Tempo in movimento`, `Velocità media`, `Calorie` → tiles `['Distanza','Durata','Tempo in movimento','Velocità media']`, rest `['Calorie']`.
  - `bandProfilePath`: `[]`, `[null, 5]` → null; `[100, null, 200]` with 1000 × 60 → `'M0 60L1000 0'`; `[50, 50]` → `'M0 30L1000 30'`; 1000 values → at most 200 `L`/`M` commands.
  - `FigureList`: renders `h3` with the heading, one `dt`/`dd` per figure, `sm:grid-cols-2`, no `truncate`; with `[]` the host has no children.
  - Section menu: "shows the sections as white pills on paper": each section button has `rounded-full`, `border-line`, `bg-white`, `font-bold`; the bar has `bg-paper` and `border-hairline`; no `/slate-/` in `innerHTML`; the bar bleeds to the page edge with `-mx-3.5 px-3.5 sm:-mx-6 sm:px-6 md:-mx-10 md:px-10`.
- [ ] **Step 2: Run, watch them fail.** `cd frontend && npm test -- --watch=false --include src/app/features/activities/detail-figures.spec.ts --include src/app/shared`
- [ ] **Step 3: Implement** as the Interfaces say.
- [ ] **Step 4: Run, watch them pass.**
- [ ] **Step 5: Commit** — `feat: band figures, band elevation line, figure list card and section menu pills`

### Task 6: Activity detail page

**Files:**
- Modify: `activity-detail.html`, `activity-detail.ts`
- Test: `activity-detail.spec.ts`

**Interfaces:**
- Consumes: Tasks 3–5; `PageBand`, `FigureTile`, `badge('dark')`, `ALERT` from PR 1.

- [ ] **Step 1: Write the failing tests** (extend the existing fixtures)
  - "opens with a navy band: name, sport badge, date, visibility, compare and four tiles": `app-page-band` holds the `h1` with the name, a `badge('dark')` span with the sport (`bg-white/10`), the date line, `app-visibility-switch` and `app-compare-picker` (marked `bandActions`), four `app-figure-tile` with `tone="dark"` labelled `Distanza`, `Durata`, `FC media`, `Dislivello`.
  - "puts the training effect inside the band, out of the section menu": `app-page-band app-training-effect` exists; the section menu has no "Effetto allenamento" button.
  - "draws the elevation line along the bottom of the band, hidden from screen readers": `app-page-band svg[aria-hidden=true] path` has a `d` and stroke `#ff5a4e` at opacity 0.35; with a track without altitude (or no track) there is no such svg.
  - "lists the other figures in one Altri dati card": an `app-figure-list` with heading `Altri dati` holding `Tempo in movimento` and `Calorie`, not `Distanza`; an activity with only band figures has no `Altri dati`.
  - "draws Cadenza e tecnica and Potenza figures as lists": inside those sections an `app-figure-list` (no heading).
  - "wraps a long name, never cuts it": the `h1` has `wrap-break-word`; `innerHTML` has no `truncate`, no `/slate-|indigo-|red-/`.
  - The error box uses `ALERT` (`border-danger-line`).
- [ ] **Step 2: Run, watch them fail.** `cd frontend && npm test -- --watch=false --include src/app/features/activities/activity-detail.spec.ts`
- [ ] **Step 3: Implement**
  - `<main class="mx-auto flex max-w-5xl flex-col gap-6 px-3.5 py-6 sm:px-6 md:px-10">`.
  - `<app-page-band class="relative overflow-hidden" [trail]="['Allenamento','Attività', heading()]" [heading]="heading()">`: `bandActions` div with the visibility switch and compare picker (`flex flex-wrap items-start gap-3`); then the badge and date line (`text-muted-on-navy`); the tiles (`grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4`); the training panel when `training().length > 0`; the svg (`pointer-events-none absolute inset-x-0 bottom-0 h-16 w-full`, `viewBox="0 0 1000 60"`, `preserveAspectRatio="none"`, `vector-effect="non-scaling-stroke"`, stroke-width 2) from `bandProfilePath(track.altitude_m, 1000, 60)`. Give the band bottom padding room so tiles do not sit on the line (`pb-20` when the line is drawn).
  - While loading, on error or not found: the band with the trail and heading as today, the message on paper under it (`text-muted`; error in `ALERT`).
  - Under the band: `app-section-menu`, `app-figure-list heading="Altri dati"` with `rest`, then the sections in today's order. `PageSection` headings `text-[22px] font-bold`.
  - Remove `sportBadges`, `TrainingEffectCard` import (now `TrainingEffectPanel`).
- [ ] **Step 4: Run, watch them pass** — plus `--include src/app/features/segments` (segments embed in the detail).
- [ ] **Step 5: Commit** — `feat: activity detail opens with a navy band, tiles, training effect and elevation line`

### Task 7: Activities list

**Files:**
- Modify: `activities.html`, `activities.ts`, `format.ts` (delete `SPORT_BADGES`)
- Test: `activities.spec.ts`, `format.spec.ts`

**Interfaces:**
- Consumes: `ChipGroup`/`ChipOption` (sport chips with counts, value `''` for "Tutti"; type chips with value `''` for "Tutti i tipi"), `INPUT`, `FIELD_LABEL`, `LINK`, `NAME_LINK`, `ALERT`, `badge()`, `button()` from PR 1.

- [ ] **Step 1: Write the failing tests**
  - "filters with the shared chips, counts included": `app-chip-group[label=Sport]` buttons read `Tutti 364`-style label + count; clicking a sport calls the same query change as today (existing behaviour tests keep passing); the type group is a second `app-chip-group` labelled `Tipo`.
  - "shows the list in one card with a label on every figure": the `ul` has `rounded-2xl`, `divide-hairline`; each row's figures have visible labels `Distanza`, `Durata`, `Passo` or `Velocità media`, `FC media` (no `sr-only` on them).
  - "names each activity in navy bold, wrapping, with a pearl sport badge": the name has `NAME_LINK` classes (`font-bold`, `text-navy`, `wrap-break-word`); the badge `bg-pearl`; no `truncate`.
  - "tints a row chosen for comparison": after ticking a row its `li` has `bg-chosen`; unticked rows do not.
  - "draws the compare bar on navy, Confronta coral with navy text": the `section[aria-label=Selezione]` and `section[aria-label=Confronto]` have `bg-navy`, `text-white`; the "Confronta" link has `bg-coral` and `text-navy`; "Annulla" and the × buttons use `button('on-navy')` classes.
  - "has no old colours": `innerHTML` has no `/slate-|indigo-|red-|truncate/`.
  - `format.spec.ts`: drop the `SPORT_BADGES` test.
- [ ] **Step 2: Run, watch them fail.** `cd frontend && npm test -- --watch=false --include src/app/features/activities/activities.spec.ts`
- [ ] **Step 3: Implement**
  - `<main class="mx-auto flex max-w-5xl flex-col gap-4 px-3.5 py-6 sm:px-6 md:px-10">`; header link "Collegamento Garmin →" with `LINK`.
  - Filters in an `app-card` with `aria-label="Filtri"` (keep the section role); inputs with `INPUT`, labels `FIELD_LABEL`; "Azzera filtri" with `LINK`.
  - The list `ul` with `CHART_FRAME`-like card classes minus padding (`rounded-2xl border border-hairline bg-white shadow-raised divide-y divide-hairline overflow-hidden`); rows `hover:bg-pearl`; figures in a `dl` that wraps under the name on phones (`flex flex-wrap gap-x-5 gap-y-1`), each `dt` 12 px `text-muted`, `dd` 15 px bold.
  - "percorso" mark `text-coral-deep`; lock `fill-muted`; sharing note a pearl box with `LINK`; empty/loading `text-muted`; "Mostra attività precedenti" `button('secondary')`.
- [ ] **Step 4: Run, watch them pass.** Also `--include src/app/features/activities/format.spec.ts`.
- [ ] **Step 5: Commit** — `feat: activities list in cards with shared chips, labelled figures and a navy compare bar`

### Task 8: Compare page

**Files:**
- Modify: `activity-compare.html`, `activity-compare.ts`
- Test: `activity-compare.spec.ts`

**Interfaces:**
- Consumes: `SERIES` (palette), `CHART_FRAME` (Task 2), `button('secondary')`, `LINK`, `ALERT`.

- [ ] **Step 1: Write the failing tests**
  - "marks the first activity navy and the second coral": the two activity cards' colour markers have `bg-navy` and `bg-coral`; in the zone rows the first bar is `bg-navy`, the second `bg-coral`.
  - "colours deltas better ok, worse danger, otherwise muted": `TONES` = `{ better: 'text-ok', worse: 'text-danger', neutral: 'text-muted' }`.
  - "has no old colours": `innerHTML` no `/slate-|indigo-|emerald-|rose-|red-/`; tables in cards with `border-hairline`, header cells `text-muted`.
- [ ] **Step 2: Run, watch them fail.** `cd frontend && npm test -- --watch=false --include src/app/features/activities/activity-compare.spec.ts`
- [ ] **Step 3: Implement** — paper page, `main` padding as Task 7, cards with `CHART_FRAME`, row lines `border-hairline`, "Scambia"-style buttons `button('secondary')`, links `LINK`, error `ALERT`.
- [ ] **Step 4: Run, watch them pass.**
- [ ] **Step 5: Commit** — `feat: compare page on paper cards, first activity navy and second coral`

### Task 9: Whole check

- [ ] **Step 1:** `cd frontend && npm run lint && npm run format:check && npm test -- --watch=false && npm run build` — Expected: all pass.
- [ ] **Step 2:** `grep -rnE "slate-|indigo-|gray-|emerald-|rose-|red-[0-9]|truncate|#4f46e5|#f97316|#475569|#64748b|#f1f5f9|#cbd5e1" frontend/src/app/features/activities --include=*.ts --include=*.html | grep -v "\.spec\.ts"` — Expected: no output.
- [ ] **Step 3:** visual check with the synthetic API at 1440 and 375 px: list (filters, rows, compare bar in both modes), detail (band, tiles 2 × 2 on phone, training panel, line, Altri dati, map and charts), compare page. Expected: no sideways page scroll (`scrollWidth === innerWidth`), no cut text.
