# Remaining charts on ECharts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The activity, comparison and home charts drawn with ECharts; on the activity page the profile and line charts are linked (shared pointer, map point, shaded selection).

**Architecture:** `<app-chart>` gains a `group`; `ChartRenderer` sets `chart.group` and calls `connect`, which syncs pointers and tooltips **by x value** (checked in a Node SSR spike on 2026-12-08: a 1000 px and a 400 px chart with different grids both reported x = 5). Feature components build options with pure functions; the page relays hover (to the map) and the profile's selection (to the line charts).

**Tech Stack:** Angular 22, ECharts 6.1 (`echarts/core`), Vitest + `FakeChartRenderer`.

**Spec:** `docs/superpowers/specs/2026-12-08-echarts-remaining-charts-design.md`

## Global Constraints

- ECharts only through `ChartRenderer`'s dynamic import; other files use `import type`. Initial bundle must not grow from this work.
- Line colours: first `#4f46e5`, second `#f97316`; selection band `rgba(249, 115, 22, 0.15)`; theme navy `#141b2d`, coral `#ff5a4e` (from `src/styles.css`).
- Pace: faster is higher (y axis `inverse: true` when `series.inverted`).
- Line options never contain `brush`.
- Sparklines (`home/sparkline.ts`) stay SVG; `seriesPoints`/`pointsPath` stay for them.
- UI text Italian, code English. Synthetic data only.
- Every task ends green, in `frontend/`: `npm run lint && npm run format:check && npm test -- --watch=false && npm run build`.
- PR A = Tasks 1–3 on `feature/echarts-remaining`; PR B = Task 4 on a new branch from `staging` after PR A merges.

## Review Focus

- A measure missing at some points (nulls): the line breaks, the tooltip shows "—" for that point, never 0 (Task 2).
- Moving the pointer fires `updateAxisPointer` on every connected chart: the map is updated once per index change (Task 3).
- Comparison where one activity is much shorter: past its end its value is absent from the tooltip (Task 2).
- An activity without altitude (no profile): line charts are still linked among themselves and to the map (Task 3).
- Home with days missing: HRV gaps stay gaps and sleep keeps empty slots, and the tooltip names the right day (Task 4).

---

### Task 1: Chart groups

**Files:**
- Modify: `frontend/src/app/shared/charts/echarts-setup.ts` (register `MarkAreaComponent`, `MarkLineComponent`, `LegendComponent`; export `connect`)
- Modify: `frontend/src/app/shared/charts/chart-renderer.ts`, `chart.ts`, `fake-chart-renderer.ts`
- Test: `frontend/src/app/shared/charts/chart.spec.ts`, `chart-renderer.spec.ts`

**Interfaces:**
- Produces: `ChartRenderer.render(element, option, group?: string): Promise<ChartHandle>`; `Chart.group = input<string | null>(null)`; `FakeChartRenderer.groups: (string | undefined)[]` (group of each render, in order).

- [ ] **Step 1: Failing tests**: `chart.spec.ts` — `it('joins the group it is given')`: host binds `group="activity-1"`, `expect(fake.groups).toEqual(['activity-1'])`; without the input, `[undefined]`. `chart-renderer.spec.ts` — `it('connects charts of a group')`: stub `importEcharts` with `{ init: () => chart, connect: vi.fn() }`, `render(el, {}, 'g')`, expect `chart.group === 'g'` and `connect` called with `'g'`; without a group, `connect` not called.
- [ ] **Step 2: Run** `npm test -- --watch=false --include src/app/shared/charts` → FAIL.
- [ ] **Step 3: Implement.** Pass `group() ?? undefined` from `Chart` to `render`.
- [ ] **Step 4: Run** the same → PASS; then the Global Constraints command.
- [ ] **Step 5: Commit** `feat: charts can be linked in a group`.

### Task 2: Line chart option and shared indexes

**Files:**
- Modify: `frontend/src/app/features/activities/format.ts` (`trackCharts` returns `indexes`)
- Modify: `frontend/src/app/features/activities/line-chart.ts` (add `lineOption`; remove `linePath`)
- Test: `format.spec.ts` (drop `linePath` tests), `line-chart.spec.ts`

**Interfaces:**
- Consumes: `Axis`, `Series`, `TrackRange`, `elevationProfile`.
- Produces:
  ```ts
  // format.ts
  trackCharts(...): { axis: Axis; series: Series[]; indexes: number[] };
  // line-chart.ts
  export interface LineOptions {
    colour: string;                                   // first line
    second?: { axis: Axis; series: Series; label: string; colour: string } | null;
    firstLabel?: string | null;                       // legend label of the first line
    selection?: [number, number] | null;              // x0, x1 in axis units
    xRange?: { min: number; max: number };            // shared scale; default: both lines' extent
  }
  export function lineOption(axis: Axis, series: Series, options: LineOptions): ChartOption;
  export function selectionOnAxis(indexes: readonly number[], axis: Axis, range: TrackRange | null): [number, number] | null;
  ```

- [ ] **Step 1: Failing tests** (`line-chart.spec.ts`, options typed through a local shape interface as in `format.spec.ts`):
  - `it('draws one measure on a value x axis, gaps kept')`: `xAxis.type === 'value'`, series `data` = `[[x, v], …]` with `null` kept, `connectNulls === false`, no `brush` key, no `legend`.
  - `it('draws pace upside down')`: `series.inverted` → `yAxis.inverse === true`.
  - `it('shades the selected stretch')`: `selection: [1, 2]` → `series[0].markArea.data` equals `[[{ xAxis: 1 }, { xAxis: 2 }]]`; without selection no `markArea`.
  - `it('overlays a second activity with a legend, nothing past its end')`: second axis shorter; `legend.data` = `['Giro di oggi', 'Giro di ieri']`; tooltip formatter at an x beyond the second's last value lists only the first.
  - `it('formats the tooltip with "—" for a missing value')`.
  - `it('maps a track range to axis values')`: `selectionOnAxis([0, 2, 4], axis{values:[0, 0.2, 0.4]}, { from: 1, to: 4 })` → `[0.2, 0.4]` (nearest kept point at or after `from`, at or before `to`); null range → null.
  - `format.spec.ts`: `it('samples the charts on the same points as the profile')`: `trackCharts(t, 'running').indexes` equals `elevationProfile(t)!.indexes` for a 1000-point synthetic track.
- [ ] **Step 2: Run** `npm test -- --watch=false --include src/app/features/activities` → FAIL.
- [ ] **Step 3: Implement** `lineOption` (grid like the profile's, `tooltip.trigger: 'axis'` with a formatter built from `axis.format` / `series.format`, `xAxis.min/max` from `xRange`), `selectionOnAxis`, and `indexes` in `trackCharts`. Remove `linePath` and its tests.
- [ ] **Step 4: Run** → PASS (the `LineChart` component still compiles: it is rewired in Task 3; keep its template building until then, or do Steps 3 of both tasks before running the full check — record a ruling if so).
- [ ] **Step 5: Commit** `feat: line chart option for ECharts`.

### Task 3: Linked charts on the activity page, comparison on ECharts

**Files:**
- Modify: `frontend/src/app/features/activities/line-chart.ts` (component on `<app-chart>`)
- Modify: `elevation-profile.ts` (`group` input; hover deduped)
- Modify: `activity-detail.ts`, `activity-detail.html`, `activity-compare.html`
- Test: `line-chart.spec.ts`, `elevation-profile.spec.ts`, `activities.spec.ts`, `activity-compare.spec.ts`

**Interfaces:**
- Consumes: Task 1 `group`; Task 2 `lineOption`, `selectionOnAxis`, `trackCharts().indexes`.
- Produces: `LineChart` inputs `axis`, `series`, `second`, `firstLabel` (unchanged), plus `group = input<string | null>(null)`, `indexes = input<number[] | null>(null)`, `selection = input<TrackRange | null>(null)`, `xRange = input<{min:number;max:number} | null>(null)`; output `hover = output<number | null>()` (emitted only when the index changes). `ElevationProfileView` adds `group = input<string | null>(null)`.

- [ ] **Step 1: Failing tests**
  - `line-chart.spec.ts` (fake chart renderer): caption keeps title and lowest–highest (`'100 bpm'`); `aria-label` `'Frequenza cardiaca lungo l'attività'`; with `group="activity-1"` the fake records it; firing `updateAxisPointer` twice at the same x emits `hover` once, a different x emits again, `globalout` emits null; `selection` input → last option has `markArea`; with `second` the legend labels show.
  - `elevation-profile.spec.ts`: `group` reaches the renderer; repeated `updateAxisPointer` at the same x emits `hover` once.
  - `activities.spec.ts`: every chart of the detail page renders with the same group `'activity-1'`; `brushEnd` on the profile → the line charts' last options contain `markArea`; `updateAxisPointer` fired → map fake `position` called with that index; a track without altitude still renders the line charts with the group.
  - `activity-compare.spec.ts`: charts render with two series and the two labels in the legend; no group.
- [ ] **Step 2: Run** `npm test -- --watch=false --include src/app/features/activities` → FAIL.
- [ ] **Step 3: Implement.** `activity-detail`: `group = computed(() => 'activity-' + id())`; pass `group`, `indexes`, `selection()`, `xRange` (first/last of `charts().axis.values`) to each line chart and `group` to the profile; `(hover)="hover.set($event)"` on every chart. Map `position` (Task 4 of the previous plan) already follows `hover`.
- [ ] **Step 4: Run** the Global Constraints command → PASS. Then by hand in the browser if a dev server is available: pointer moves together on all charts and the map; a profile selection shades every chart.
- [ ] **Step 5: Commit** `feat: linked activity charts and comparison on ECharts`; open PR A to `staging`.

### Task 4: Home charts (PR B)

**Files:**
- Create: `frontend/src/app/shared/charts/palette.ts` (`NAVY = '#141b2d'`, `CORAL = '#ff5a4e'`, with a comment pointing at `src/styles.css`)
- Modify: `frontend/src/app/features/home/hrv-trend.ts`, `sleep-bars.ts`, `home.html`
- Test: `frontend/src/app/features/home/charts.spec.ts`

**Interfaces:**
- Produces:
  ```ts
  export function hrvOption(values: readonly (number | null)[], dates: readonly string[], band: { low: number; high: number } | null, weeklyAvg: number | null): ChartOption;
  export function sleepOption(nights: readonly SleepNight[]): ChartOption;
  // HrvTrend gains dates = input.required<readonly string[]>(); SleepNight already has date
  ```

- [ ] **Step 1: Failing tests** (`charts.spec.ts`, replacing the SVG ones for HRV and sleep; sparkline tests stay):
  - `hrvOption`: line in coral with an area, `connectNulls: false`; band as `markArea` from low to high (swapped when low > high, never negative); weekly average as a dashed `markLine`; y range includes band and average; tooltip names the day (`'3 dic'` style via existing date formatting) and value in ms; no band without a range.
  - `sleepOption`: four stacked bar series deep / light / REM / awake in the current colours (navy, navy 35 %, navy 70 %, coral); one category per night, empty nights kept as null; tooltip names the night and each stage's duration.
  - Components: `aria-label`s unchanged (`'HRV notturno: da 58 a 62 ms'`, `'HRV notturno: nessun dato'`, the sleep label counting nights with data); sleep keeps its HTML legend.
- [ ] **Step 2: Run** `npm test -- --watch=false --include src/app/features/home` → FAIL.
- [ ] **Step 3: Implement**; `home.html` passes `[dates]="dates()"` to `app-hrv-trend`.
- [ ] **Step 4: Run** the Global Constraints command → PASS.
- [ ] **Step 5: Commit** `feat: home HRV and sleep charts on ECharts`; open PR B to `staging`.
