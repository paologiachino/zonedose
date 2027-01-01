# UI restyle PR 3: the segment pages — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The segments list, the segment detail, the segments map and the segment pieces on the activity detail use the "Notte e corallo" pieces, with one colour for all sports.

**Architecture:** Templates use the PR 1 pieces (`app-card`, `app-chip-group`, `app-figure-list`) and the class helpers in `shared/ui/ui-classes.ts`; map and chart colours come from `shared/charts/palette.ts`. The segments map's MapLibre layers move into a pure exported function so their colours can be tested without a real map. `SEGMENT_SPORT_BADGES` and `SEGMENT_SPORT_COLORS` are deleted; the sport stays as a pearl badge and in the map popup.

**Tech Stack:** Angular 22 (standalone, signals), Tailwind v4, MapLibre, ECharts, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-20-ui-restyle-pages-design.md` (sections "Colour rule for charts and maps", "Pages" 4–5, "Phone", "Constraints").

## Global Constraints

- No `slate-*`, `indigo-*`, `gray-*`, `emerald-*`, `amber-*`, `red-*`, `sky-*`, `lime-*`, `orange-*` classes and no old hex (`#0369a1`, `#c026d3`, `#65a30d`, `#ffffff` written as a literal) left in `features/segments/`.
- Maps: every segment line coral, one colour for all sports; the selected segment navy on top of the coral; start marker white with a navy ring; clusters navy circles with white numbers (as today). No legend by sport.
- No per-sport colours: sport and terrain badges use `badge()` (pearl, navy text).
- Links that are an item's name (segment, activity) use `NAME_LINK`; other links `LINK` (`coral-deep`).
- First place: coral with navy text; the other places pearl. Medals keep their ribbon for the first three, so the podium is not told by colour alone.
- "Miglior tempo" in `text-ok`. Errors use `ALERT` (or `text-danger` for an inline line under a form).
- No white text on coral. No text cut with an ellipsis (`truncate` is not allowed): long names wrap (`min-w-0` + `wrap-anywhere` inside flex rows).
- Section headings on these pages: `text-[22px] font-bold`, as on the activity detail.
- Copy stays as today. Italian copy, English code. Tests never call the backend. Lint, Prettier, Vitest and build stay green. No new dependencies.
- Phone: no page scrolls sideways at 375 px; chip groups scroll sideways; list rows put their figures on a wrapping line under the name.

## Review Focus

1. **A segment with no pass** (new, or moved so that none matches): the list row says "Nessun passaggio", the detail shows "Nessun passaggio su questo segmento." in the new style, no empty table card. Existing tests stay green; Task 3 and Task 4 tests read the restyled text.
2. **A long segment name without spaces at 375 px** (list row, proposal row, map popup, detail heading): wraps, never cut, no sideways scroll. Tests in Task 1 (popup) and Task 3 (`min-w-0` and `wrap-anywhere` on the name); visual check in Task 6.
3. **Proposals on the map without sports in the legend**: proposals stay dashed and the legend still tells a proposal from a segment. Test in Task 1.
4. **Sort chips keep their arrow and spoken direction** after moving to `chip()`: `aria-pressed`, `aria-label` "…, dal minore/dal maggiore" and ↑/↓ unchanged. Existing sort test stays green; Task 3 adds the class assertion.
5. **Only one pass, or the first place alone**: the place pill is coral; a ranking of one row still renders inside its card. Test in Task 2 (`placeClasses(1)`) and Task 4.

---

### Task 1: The segments map in coral

**Files:**
- Modify: `frontend/src/app/features/segments/segments-map.ts`, `segments.format.ts` (delete `SEGMENT_SPORT_COLORS`)
- Create test: `frontend/src/app/features/segments/segments-map.spec.ts`

**Interfaces:**
- Consumes: `NAVY`, `CORAL`, `WHITE` from `shared/charts/palette.ts`; `NAME_LINK` from `shared/ui/ui-classes.ts`.
- Produces: `export function segmentsMapLayers(): LayerSpecification[]` (type import from `maplibre-gl`), the layers after `base`, used by `SegmentsMapRenderer.render`. Layer ids stay `selected`, `outline`, `segments`, `proposals`, `starts`; the order becomes `outline`, `segments`, `proposals`, `selected`, `starts` so the selected line is on top of the coral.

- [ ] **Step 1: Write the failing tests** in `segments-map.spec.ts`
  - "draws every segment coral and the selected one navy on top": `segmentsMapLayers()` → `segments` and `proposals` paint `line-color` = `CORAL`; `selected` paint `line-color` = `NAVY`, `line-width` 5, and its index is greater than the index of `segments` and `proposals`; `outline` `line-color` = `WHITE`; no layer paint contains `['get', 'color']`.
  - "starts are white with a navy ring": `starts` paint `circle-color` = `WHITE`, `circle-stroke-color` = `NAVY`.
  - "keeps proposals dashed": `proposals` paint has `line-dasharray`.
  - Component tests (with a fake `SegmentsMapRenderer` as in `segments.spec.ts`, returning a handle whose `show`/`select`/`remove` are no-ops):
    - "has no legend by sport, only segment and proposal when there are proposals": with one cycling segment and one hiking proposal, `ul[aria-label="Legenda"]` items read `['Segmento', 'Proposta']`, the text has no "Ciclismo"/"Escursionismo"; with no proposal, no legend list.
    - "sits in a rounded hairline frame with no old colours": the frame div has `rounded-2xl` and `border-hairline`; `innerHTML` does not match `/slate-|indigo-|gray-/`.
    - "names a picked segment with a name link that wraps": after the renderer's `onPick(id)`, the popup link has the `NAME_LINK` classes and `wrap-anywhere`, the line under it is `text-muted` and still holds the sport label.
- [ ] **Step 2: Run them and watch them fail**
  Run: `cd frontend && npm test -- --watch=false --include src/app/features/segments/segments-map.spec.ts`
  Expected: FAIL, `segmentsMapLayers` is not exported.
- [ ] **Step 3: Implement**
  Move the five layers into `segmentsMapLayers()` with the colours above; drop `color` from the feature properties; delete `SEGMENT_SPORT_COLORS`, the `colors` and `sports` members. Legend: two items, solid coral swatch "Segmento" and dashed coral swatch (`border-t-4 border-dashed border-coral`) "Proposta", rendered only when `hasProposals()`, `text-muted`. Frame `rounded-2xl border border-hairline`; popup `rounded-xl bg-white shadow-raised`, close button `text-muted hover:text-navy`, failure message `text-muted`. Update the component doc comment ("coloured by sport" goes).
- [ ] **Step 4: Run them and watch them pass**, then the folder: `npm test -- --watch=false --include src/app/features/segments`. Expected: all green.
- [ ] **Step 5: Commit** — `feat: segments map in coral for every sport, selected segment in navy`

### Task 2: Place badge and the segments of an activity

**Files:**
- Modify: `frontend/src/app/features/segments/place-badge.ts`, `activity-segments.ts`
- Test: `place-badge.spec.ts`, `activity-segments.spec.ts`

**Interfaces:**
- Consumes: `NAME_LINK` from `ui-classes.ts`.
- Produces: `export function placeClasses(rank: number): string` in `place-badge.ts`: rank 1 → `'bg-coral text-navy'`, any other rank → `'bg-pearl text-navy'`. Used by `PlaceBadge` (with its own size and border classes) and by the detail's ranking table (Task 4).

- [ ] **Step 1: Write the failing tests**
  - `place-badge.spec.ts` — "first place coral with navy text, the others pearl": `placeClasses(1)` contains `bg-coral` and `text-navy`; `placeClasses(2)` and `placeClasses(7)` contain `bg-pearl`, not `bg-coral`; the rendered badge for rank 3 has `bg-pearl` and no `amber-`/`orange-`/`slate-` class. The existing "medal for the first three places only" test stays.
  - `activity-segments.spec.ts` — "uses the shared look": heading `h2` has `text-[22px]` and `font-bold`; the segment link has `text-navy` and `wrap-anywhere`; the best pass reads "Miglior tempo" with `text-ok`; the list has `divide-hairline`; `innerHTML` does not match `/slate-|indigo-|emerald-|red-/`. The error test reads the message from an element with `text-danger`.
- [ ] **Step 2: Run them and watch them fail** — `npm test -- --watch=false --include src/app/features/segments`. Expected: the new tests fail on the old classes.
- [ ] **Step 3: Implement** — `PlaceBadge` drops the `COLOURS` map and uses `placeClasses(rank)` with `border-2 border-white` (the ribbon stays coral for the first three). `activity-segments.ts`: `headingClass="text-[22px] font-bold"`; list `divide-y divide-hairline rounded-2xl border border-hairline bg-white shadow-raised`; name `NAME_LINK` + `min-w-0 wrap-anywhere`; secondary text `text-muted`; "Miglior tempo" `font-bold text-ok`; error `text-danger`.
- [ ] **Step 4: Run them and watch them pass.**
- [ ] **Step 5: Commit** — `feat: place badges coral for the first and pearl for the rest, segments of an activity in the shared look`

### Task 3: Segments list

**Files:**
- Modify: `frontend/src/app/features/segments/segments.html`, `segments.ts`, `segments.format.ts` (delete `SEGMENT_SPORT_BADGES`)
- Test: `segments.spec.ts`

**Interfaces:**
- Consumes: `Card`, `ChipGroup`/`ChipOption`, `badge`, `chip`, `button`, `INPUT`, `FIELD_LABEL`, `LINK`, `NAME_LINK`, `ALERT` from `shared/ui`; `SegmentsMap` from Task 1.
- Produces: `sportOptions(): ChipOption[]` (first "Tutti" with `matchingCount()`, then each sport with its count) and `terrainOptions(): ChipOption[]` (first "Tutti" with `ofSportCount()`, then each terrain) as computed signals in `segments.ts`.

- [ ] **Step 1: Write the failing tests** in `segments.spec.ts`
  - "puts the filters in one card with shared chips": search, sport, terrain, sort and "Proposte" are inside one `app-card`; `app-chip-group[label="Sport"]` and `[label="Tipo"]` exist; the chosen sport chip has `bg-navy` and `aria-pressed="true"`, its count is shown; the search input carries the `INPUT` classes (`bg-paper`) and its label `FIELD_LABEL` (`font-bold`).
  - "sorts with chips that keep their arrow": the chosen sort chip has `bg-navy`, the others `border-line`; `aria-label` and ↑/↓ as today. The "Proposte" toggle uses `chip()` too.
  - "lists segments in one card, names wrap, badges pearl": the `ul[aria-label="Segmenti"]` has `divide-hairline` and `rounded-2xl`; the name element has `min-w-0`, `font-bold`, `text-navy`, `wrap-anywhere`; sport and terrain badges have `bg-pearl`; no `bg-sky-`/`bg-lime-` anywhere.
  - "puts the map in a card": `app-segments-map` sits inside an `app-card`.
  - "uses the shared look for messages": the error is an `ALERT` (`border-danger-line`); the empty state is an `app-card` whose link has `text-coral-deep`; the "Segmento creato" status has `text-ok`; `main` `innerHTML` does not match `/slate-|indigo-|emerald-|red-|gray-/`.
  - Section headings "Proposti" and "I tuoi segmenti" have `text-[22px] font-bold`; proposal rows are in one card with `divide-hairline`, their name link `NAME_LINK` with `wrap-anywhere`.
- [ ] **Step 2: Run them and watch them fail** — `npm test -- --watch=false --include src/app/features/segments/segments.spec.ts`. Expected: the new tests fail; the old ones still pass.
- [ ] **Step 3: Implement** — `main` as on the activity list: `mx-auto flex max-w-5xl flex-col gap-6 px-3.5 py-6 sm:px-6 md:px-10`. Sport and terrain become `app-chip-group` with `[selected]` from `chosen()`/`chosenTerrain()` and `(selectedChange)` calling `choose`/`chooseTerrain`; sort and "Proposte" stay hand-written buttons with `chip(on)` (their extra aria and arrows do not fit `ChipGroup`). The row link keeps the whole row clickable: `flex flex-wrap … px-4 py-3 hover:bg-pearl` with the name in its own `span`; figures `text-muted` labels and navy values. Delete `sportBadges` and `SEGMENT_SPORT_BADGES`.
- [ ] **Step 4: Run them and watch them pass**, then the folder. Expected: all green, including the 20 existing list tests.
- [ ] **Step 5: Commit** — `feat: segments list on paper with a filter card, shared chips and one list card`

### Task 4: Segment detail

**Files:**
- Modify: `frontend/src/app/features/segments/segment-detail.html`, `segment-detail.ts`
- Test: `segment-detail.spec.ts`

**Interfaces:**
- Consumes: `placeClasses` (Task 2); `CHART_FRAME` from `features/activities/line-chart.ts`; `FigureList`, `badge`, `button`, `INPUT`, `FIELD_LABEL`, `LINK`, `NAME_LINK`, `ALERT`.
- Produces: nothing new.

- [ ] **Step 1: Write the failing tests** in `segment-detail.spec.ts`
  - "has the shared buttons": "Rinomina" and "Modifica inizio e fine" carry `button('secondary')` (`border-line`), "Elimina" `button('danger')` (`text-danger`); in the rename form "Salva" is primary (`bg-navy`), "Annulla" secondary, the input `INPUT`.
  - "shows its figures in one card": `app-figure-list` holds the six figures of `figures()`; the sport badge has `bg-pearl`.
  - "ranks the passes in a card, the first in coral": the table sits in a `rounded-2xl border-hairline` wrapper; the rank cell of row 1 has `bg-coral text-navy`, row 2 `bg-pearl`; the date link has `NAME_LINK` classes; header cells `text-muted`.
  - "keeps notices and the chart in the shared look": headings `text-[22px] font-bold`; the "still comparing" status is a pearl box (`bg-pearl`); the times figure has the `CHART_FRAME` classes; the proposal section is `bg-pearl`; errors `ALERT`; `main` `innerHTML` does not match `/slate-|indigo-|emerald-|amber-|red-/`.
- [ ] **Step 2: Run them and watch them fail** — `npm test -- --watch=false --include src/app/features/segments/segment-detail.spec.ts`.
- [ ] **Step 3: Implement** — `main` like Task 3; rank cell `<span class="inline-flex size-7 items-center justify-center rounded-full text-xs font-bold {{ place(p.rank) }}">` holding the rank number as its text, as the cell does today (the column header "#" names it); "moved" notice `rounded-2xl border border-hairline bg-white px-4 py-3 text-ok`; not-found link `LINK`. Delete `sportBadges`.
- [ ] **Step 4: Run them and watch them pass**, then the folder.
- [ ] **Step 5: Commit** — `feat: segment detail on paper with a figures card, a ranking card and the shared buttons`

### Task 5: Segment forms

**Files:**
- Modify: `frontend/src/app/features/segments/proposal-answer.ts`, `segment-form.ts`, `segment-ends.ts`
- Test: `segment-form.spec.ts`, `segment-ends.spec.ts`, and a new `proposal-answer.spec.ts`

**Interfaces:**
- Consumes: `button`, `INPUT`, `FIELD_LABEL` from `ui-classes.ts`.
- Produces: nothing new.

- [ ] **Step 1: Write the failing tests** — one per component, "uses the shared buttons and inputs": the confirming button ("Crea segmento", "Salva") has `bg-navy`; the others `border-line`; text inputs `bg-paper`; inline errors `text-danger`; `innerHTML` does not match `/slate-|emerald-|red-/`. `segment-form`'s "created" status reads `text-ok`; its form sits in a `rounded-2xl border-hairline` box. For `proposal-answer.spec.ts` also "creates the segment with the typed name" (`SegmentsService` stubbed, as in `segments.spec.ts`), so the new file tests behaviour too.
- [ ] **Step 2: Run them and watch them fail** — `npm test -- --watch=false --include src/app/features/segments`.
- [ ] **Step 3: Implement** with the helpers; `segment-ends` arrow buttons `button('secondary')` at small padding (`px-2.5 py-1`), labels `text-muted`.
- [ ] **Step 4: Run them and watch them pass.**
- [ ] **Step 5: Commit** — `feat: segment forms with the shared buttons and inputs`

### Task 6: Whole check

- [ ] **Step 1: No old colours left**
  Run: `cd frontend && grep -rnE "slate-|indigo-|gray-|emerald-|amber-|sky-|lime-|orange-|red-[0-9]|#0369a1|#c026d3|#65a30d|SEGMENT_SPORT_(BADGES|COLORS)" src/app/features/segments`
  Expected: no output.
- [ ] **Step 2: Lint, format, tests, build**
  Run, one at a time: `npm run lint`, `npm run format:check`, `npm test -- --watch=false`, `npm run build`
  Expected: all exit 0.
- [ ] **Step 3: Visual check** with the synthetic mock API (add `/api/segments` list, `/api/segments/:id` detail and the proposals the list reads, synthetic data only, including a no-space long name and a segment with no pass): the list and a detail at desktop width and at 375 px. Expected: `document.documentElement.scrollWidth === innerWidth` on both pages at 375 px; screenshots match the "Segmenti · elenco e mappa" artboard in look (map frame may stay empty if MapLibre's worker fails in the dev server, as on main).
