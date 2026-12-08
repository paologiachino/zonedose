# ECharts zones and elevation profile Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Zone bars and an elevation profile with a selectable stretch, highlighted on the map, drawn with Apache ECharts on the activity page.

**Architecture:** A shared `ChartRenderer` service loads ECharts in parts with a dynamic `import()` and draws an option in an element; a shared `<app-chart>` component wraps it, so feature components only build option objects (pure functions) and tests swap the renderer for a fake, as they already do for `TrackMapRenderer`. The profile reports a selection as full-track indexes; the page passes it to `TrackMap`, which draws it over the track.

**Tech Stack:** Angular 22 (standalone, signals), ECharts 6 (`echarts/core`), Leaflet, Vitest in jsdom.

**Spec:** `docs/superpowers/specs/2026-12-08-echarts-charts-design.md`

## Global Constraints

- ECharts never in the initial bundle: imported only through `ChartRenderer`'s dynamic `import()`; other files use `import type` only. Build budget `initial` stays under its 500 kB warning.
- Only `echarts/core` parts: `BarChart`, `LineChart`, `GridComponent`, `TooltipComponent`, `BrushComponent`, `CanvasRenderer`.
- Heart rate colours: Z1 `#C0C0C0`, Z2 `#66B2FF`, Z3 `#00CC00`, Z4 `#FF9933`, Z5 `#CC0000`.
- Power colours: Z1 `#C0C0C0`, Z2 `#66B2FF`, Z3 `#00CC00`, Z4 `#FFCC33`, Z5 `#FF9933`, Z6 `#CC0000`, Z7 `#B266FF`.
- Highlighted stretch on the map: `#f97316`; hover point white fill, dark border.
- UI text in Italian, code and comments in English. Synthetic test data only.
- Every task ends green on, in `frontend/`: `npm run lint && npm run format:check && npm test -- --watch=false && npm run build`.
- One pull request at a time to `staging`: PR 1 = Tasks 1–2 (branch `feature/echarts-charts`), PR 2 = Tasks 3–5 (new branch from `staging` once PR 1 is merged).

## Review Focus

- A track whose altitude is all null: no profile, no error; the other charts still show (test in Task 5).
- A selection reversed or on a single point (from ≥ to): stats of zero length, never NaN (test in Task 3).
- A selection over a stretch with no altitude values: gain and loss shown as "—", distance and time still shown (test in Task 3).
- The selection arrives before Leaflet has finished loading: the highlight is still drawn once the map is ready (test in Task 4).
- Clearing the selection (button or empty brush): the map highlight disappears and the figures go (test in Task 5).

---

### Task 1: ECharts dependency, `ChartRenderer` and `<app-chart>`

**Files:**
- Modify: `frontend/package.json`, `frontend/package-lock.json` (`npm install echarts@^6`)
- Create: `frontend/src/app/shared/charts/chart-renderer.ts`
- Create: `frontend/src/app/shared/charts/chart.ts`
- Create: `frontend/src/app/shared/charts/fake-chart-renderer.ts` (test helper)
- Test: `frontend/src/app/shared/charts/chart.spec.ts`

**Interfaces:**
- Produces:
  ```ts
  // chart-renderer.ts
  import type { EChartsCoreOption } from 'echarts/core';
  export type ChartOption = EChartsCoreOption;
  export interface ChartHandle {
    setOption(option: ChartOption): void;
    on(event: string, handler: (params: unknown) => void): void;
    dispatchAction(action: Record<string, unknown>): void;
    dispose(): void;
  }
  @Injectable({ providedIn: 'root' })
  export class ChartRenderer {
    render(element: HTMLElement, option: ChartOption): Promise<ChartHandle>;
  }
  // chart.ts — selector 'app-chart'
  export class Chart {
    readonly option = input.required<ChartOption>();
    readonly label = input.required<string>();      // aria-label of the role="img" element
    readonly height = input('16rem');               // CSS height of the element
    readonly events = input<string[]>([]);          // ECharts events to forward
    readonly chartEvent = output<{ type: string; params: unknown }>();
    dispatch(action: Record<string, unknown>): void; // no-op until rendered
  }
  ```
- Also produces, in `fake-chart-renderer.ts`:
  `class FakeChartRenderer { options: ChartOption[]; actions: Record<string, unknown>[]; fire(event: string, params: unknown): void; render(...): Promise<ChartHandle> }` — records the last option per render and lets tests fire events.

- [ ] **Step 1: Install ECharts**

Run (in `frontend/`): `npm install echarts@^6`
Expected: `package.json` lists `echarts`; `npm audit --omit=dev` reports no advisory for it.

- [ ] **Step 2: Write the failing tests** in `chart.spec.ts`, with `FakeChartRenderer` provided for `ChartRenderer`:

```ts
it('draws the option in a labelled element and redraws when it changes', async () => {
  // host binds [option]="opt()" label="Zone"
  expect(el.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe('Zone');
  expect(fake.options.at(-1)).toEqual({ series: [{ type: 'bar', data: [1] }] });
  host.opt.set({ series: [{ type: 'bar', data: [2] }] }); await fixture.whenStable();
  expect(fake.options.at(-1)).toEqual({ series: [{ type: 'bar', data: [2] }] });
});
it('forwards only the events it was asked for', async () => {
  // events = ['brushEnd']
  fake.fire('brushEnd', { areas: [] }); fake.fire('click', {});
  expect(received).toEqual([{ type: 'brushEnd', params: { areas: [] } }]);
});
it('disposes the chart when destroyed', ...); // fake records dispose
```

- [ ] **Step 3: Run to see them fail**

Run: `npm test -- --watch=false src/app/shared/charts`
Expected: FAIL, `Chart` not defined.

- [ ] **Step 4: Implement `ChartRenderer`, `FakeChartRenderer` and `Chart`**

`ChartRenderer.render`: `await import('echarts/core')`, `await import('echarts/charts')`, `await import('echarts/components')`, `await import('echarts/renderers')`; `use([...])` once; `init(element, undefined, { renderer: 'canvas' })`, `setOption(option)`, a `ResizeObserver` on the element calling `resize()`; `dispose()` disconnects the observer. `Chart` follows `TrackMap`'s pattern (`afterNextRender`, destroyed flag, `DestroyRef`), plus an `effect` that calls `setOption(option, { notMerge: true })` when the option changes after the first render.

- [ ] **Step 5: Run the tests and the full check**

Run: `npm test -- --watch=false src/app/shared/charts`, then the Global Constraints command.
Expected: PASS; build output shows ECharts only in a lazy chunk.

- [ ] **Step 6: Commit**

```bash
git add frontend/package.json frontend/package-lock.json frontend/src/app/shared/charts
git commit -m "feat: ECharts renderer loaded on demand"
```

### Task 2: Zone bars on the activity page

**Files:**
- Modify: `frontend/src/app/features/activities/format.ts` (colour constants, `zoneBarsOption`, `zonesLabel`)
- Create: `frontend/src/app/features/activities/zone-bars.ts`
- Modify: `frontend/src/app/features/activities/activity-detail.html:52-84`, `activity-detail.ts` (imports)
- Test: `frontend/src/app/features/activities/format.spec.ts`, `frontend/src/app/features/activities/activities.spec.ts`

**Interfaces:**
- Consumes: `Chart`, `ChartOption`, `FakeChartRenderer` (Task 1); existing `Zone`, `formatDuration`.
- Produces:
  ```ts
  export const HR_ZONE_COLOURS: readonly string[];    // 5 values, Global Constraints
  export const POWER_ZONE_COLOURS: readonly string[]; // 7 values
  export function zoneBarsOption(zones: readonly Zone[], colours: readonly string[]): ChartOption;
  export function zonesLabel(title: string, zones: readonly Zone[]): string;
  // zone-bars.ts — selector 'app-zone-bars', inputs title, zones (Zone[]), colours
  ```

- [ ] **Step 1: Write the failing tests** in `format.spec.ts`:

```ts
it('builds horizontal zone bars, Z1 on top, one colour per zone', () => {
  const o = zoneBarsOption([{ zone: 1, seconds: 600, percent: 20 }, { zone: 2, seconds: 2400, percent: 80 }], HR_ZONE_COLOURS) as any;
  expect(o.yAxis.data).toEqual(['Z1', 'Z2']);
  expect(o.yAxis.inverse).toBe(true);
  expect(o.series[0].data.map((d: any) => d.value)).toEqual([20, 80]);
  expect(o.series[0].data.map((d: any) => d.itemStyle.color)).toEqual(['#C0C0C0', '#66B2FF']);
  expect(o.series[0].data.map((d: any) => d.label.formatter)).toEqual(['10:00 · 20%', '40:00 · 80%']);
});
it('has the agreed colours', () => {
  expect(HR_ZONE_COLOURS).toEqual(['#C0C0C0', '#66B2FF', '#00CC00', '#FF9933', '#CC0000']);
  expect(POWER_ZONE_COLOURS).toEqual(['#C0C0C0', '#66B2FF', '#00CC00', '#FFCC33', '#FF9933', '#CC0000', '#B266FF']);
});
it('describes the zones for screen readers', () => {
  expect(zonesLabel('Frequenza cardiaca', [{ zone: 3, seconds: 1200, percent: 40 }]))
    .toBe('Frequenza cardiaca: Z3 20:00 · 40%');
});
```

In `activities.spec.ts`, provide `FakeChartRenderer` for `ChartRenderer`; in "shows an activity with…" replace `expect(text).toContain('Z3')` and `'20:00 · 40%'` with an assertion that an `app-zone-bars [role="img"]` has an `aria-label` containing `'Z3 20:00 · 40%'`, and that a rendered option uses `'#00CC00'` for Z3.

- [ ] **Step 2: Run to see them fail**

Run: `npm test -- --watch=false src/app/features/activities`
Expected: FAIL, `zoneBarsOption` not defined.

- [ ] **Step 3: Implement** the constants, `zoneBarsOption` (x axis value 0–100 hidden, labels on the right of each bar, no tooltip needed, height fits the number of zones: `${zones.length * 2}rem` passed by `ZoneBars` to `<app-chart [height]>`), `zonesLabel` (zones joined with `, `), `ZoneBars` (card with `<h3>` title and `<app-chart>`), and the template change: `HR_ZONE_COLOURS` for "Frequenza cardiaca", `POWER_ZONE_COLOURS` for "Potenza".

- [ ] **Step 4: Run the tests and the full check** (Global Constraints command)
Expected: PASS.

- [ ] **Step 5: Commit, then open PR 1 to `staging`**

```bash
git add frontend/src/app/features/activities
git commit -m "feat: zone bars drawn with ECharts in Garmin's colours"
```

PR description in English: what changes, how to test (`npm ci`, `npm start`, open an activity with zones). Stop here until PR 1 is merged; Tasks 3–5 start on a new branch from `staging`.

### Task 3: Profile data and selection figures

**Files:**
- Create: `frontend/src/app/features/activities/elevation.ts`
- Test: `frontend/src/app/features/activities/elevation.spec.ts`

**Interfaces:**
- Consumes: `GarminTrack`, `Axis`, `sampleIndexes`, `hasDistance`, `trackLength`, `formatNumber`, `formatDuration` from `format.ts`.
- Produces:
  ```ts
  export interface ElevationProfile {
    axis: Axis;                    // km if hasDistance(track), else minutes, as trackCharts does
    altitude: (number | null)[];   // sampled
    indexes: number[];             // full-track index of each sampled point
  }
  export interface TrackRange { from: number; to: number } // full-track indexes, from <= to
  export interface SelectionStats {
    distance_m: number;
    seconds: number;
    gain_m: number | null;         // null: fewer than 2 altitude values in range
    loss_m: number | null;
  }
  export const ELEVATION_WINDOW = 7;      // points in the moving average
  export const ELEVATION_THRESHOLD_M = 2; // changes below are ignored
  export function elevationProfile(track: GarminTrack): ElevationProfile | null; // null if no altitude
  export function smoothedClimb(altitudes: readonly (number | null)[]): { gain: number; loss: number } | null;
  export function selectionStats(track: GarminTrack, range: TrackRange): SelectionStats;
  export function rangeFromAxis(profile: ElevationProfile, x0: number, x1: number): TrackRange;
  export function indexFromAxis(profile: ElevationProfile, x: number): number; // nearest full-track index
  ```

- [ ] **Step 1: Write the failing tests** (synthetic tracks built in the spec file):

```ts
it('profiles altitude against km and keeps full-track indexes', () => {
  const p = elevationProfile(track({ points: 1000, altitude: (i) => i / 10 }))!;
  expect(p.axis.label).toBe('km');
  expect(p.indexes.length).toBe(600); expect(p.indexes.at(-1)).toBe(999);
});
it('has no profile when no altitude was recorded', () => {
  expect(elevationProfile(track({ points: 10, altitude: () => null }))).toBeNull();
});
it('measures a noisy climb close to its true gain', () => {
  // 0 → 100 m over 1000 points, then back to 0; noise ±1.5 m alternating
  const alt = [...ramp(0, 100, 1000), ...ramp(100, 0, 1000)].map((v, i) => v + (i % 2 ? 1.5 : -1.5));
  const c = smoothedClimb(alt)!;
  expect(c.gain).toBeGreaterThan(95); expect(c.gain).toBeLessThan(105);
  expect(c.loss).toBeGreaterThan(95); expect(c.loss).toBeLessThan(105);
});
it('ignores a flat road with noise', () => {
  const c = smoothedClimb(Array.from({ length: 500 }, (_, i) => 50 + (i % 2 ? 1 : -1)))!;
  expect(c.gain).toBeLessThan(2);
});
it('gives the figures of a stretch', () => {
  // distance 10 m per point, 1 s per point, altitude climbing 0.5 m per point
  expect(selectionStats(t, { from: 100, to: 300 })).toEqual({ distance_m: 2000, seconds: 200, gain_m: expect.closeTo(100, 0), loss_m: 0 });
});
it('measures the distance on the coordinates when the watch did not', ...); // distance_m all null → trackLength of the slice
it('gives zero for a single point and no NaN for a reversed range', () => {
  expect(selectionStats(t, { from: 50, to: 50 })).toEqual({ distance_m: 0, seconds: 0, gain_m: null, loss_m: null });
  expect(selectionStats(t, { from: 300, to: 100 })).toEqual(selectionStats(t, { from: 100, to: 300 }));
});
it('has no climb for a stretch without altitude', () => {
  expect(selectionStats(noAltitude, { from: 0, to: 9 })).toMatchObject({ gain_m: null, loss_m: null });
});
it('maps axis values back to full-track indexes', () => {
  expect(rangeFromAxis(p, 1.0, 0.5)).toEqual({ from: /* index nearest 0.5 km */, to: /* nearest 1.0 km */ });
  expect(indexFromAxis(p, 0)).toBe(0);
});
```

- [ ] **Step 2: Run to see them fail**

Run: `npm test -- --watch=false src/app/features/activities/elevation`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement `elevation.ts`**

`smoothedClimb`: drop nulls; centred moving average of `ELEVATION_WINDOW` points (shorter at the ends); then hysteresis, which the tests do not determine:

```ts
let ref = smooth[0], gain = 0, loss = 0;
for (const v of smooth) {
  const d = v - ref;
  if (d >= ELEVATION_THRESHOLD_M) { gain += d; ref = v; }
  else if (d <= -ELEVATION_THRESHOLD_M) { loss -= d; ref = v; }
}
```

Return null with fewer than 2 values. `selectionStats` normalises `from`/`to`, uses `distance_m[to] - distance_m[from]` when both are numbers, else `trackLength(coordinates.slice(from, to + 1))`; `seconds[to] - seconds[from]`.

- [ ] **Step 4: Run the tests and the full check**
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/app/features/activities/elevation.ts frontend/src/app/features/activities/elevation.spec.ts
git commit -m "feat: elevation profile data and smoothed figures of a stretch"
```

### Task 4: Highlight and position on the map

**Files:**
- Modify: `frontend/src/app/features/activities/track-map.ts`
- Modify: `frontend/src/app/features/activities/activities.spec.ts:134-143` (the fake)
- Test: `frontend/src/app/features/activities/track-map.spec.ts` (new)

**Interfaces:**
- Consumes: `TrackRange` (Task 3).
- Produces:
  ```ts
  export interface TrackMapHandle {
    highlight(range: TrackRange | null): void; // orange #f97316 polyline over the track, weight 6
    position(index: number | null): void;      // circleMarker radius 5, white fill, dark border
    remove(): void;
  }
  TrackMapRenderer.render(element, coordinates): Promise<TrackMapHandle>;
  // TrackMap gains: highlight = input<TrackRange | null>(null); position = input<number | null>(null)
  ```

- [ ] **Step 1: Write the failing tests** in `track-map.spec.ts`, with a fake renderer whose `render` resolves on demand:

```ts
it('draws a highlight given before the map was ready', async () => {
  host.range.set({ from: 2, to: 5 });        // before render resolves
  resolveRender(); await fixture.whenStable();
  expect(handle.highlights).toEqual([{ from: 2, to: 5 }]);
});
it('follows the highlight and the position, and clears them', async () => {
  host.range.set({ from: 1, to: 3 }); host.index.set(2); await fixture.whenStable();
  host.range.set(null); host.index.set(null); await fixture.whenStable();
  expect(handle.highlights.at(-1)).toBeNull(); expect(handle.positions.at(-1)).toBeNull();
});
it('removes the map when destroyed', ...);
```

- [ ] **Step 2: Run to see them fail**

Run: `npm test -- --watch=false src/app/features/activities/track-map`
Expected: FAIL.

- [ ] **Step 3: Implement** the handle in `TrackMapRenderer` (one highlight polyline and one marker, replaced or removed on each call) and two `effect`s in `TrackMap` that call the handle when it exists; when `render` resolves, apply the current `highlight()` and `position()`. Update the fake in `activities.spec.ts` to return a handle with no-op `highlight`/`position`.

- [ ] **Step 4: Run the tests and the full check**
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/app/features/activities/track-map.ts frontend/src/app/features/activities/track-map.spec.ts frontend/src/app/features/activities/activities.spec.ts
git commit -m "feat: track map highlights a stretch and a position"
```

### Task 5: Elevation profile component on the activity page

**Files:**
- Create: `frontend/src/app/features/activities/elevation-profile.ts`
- Modify: `frontend/src/app/features/activities/elevation.ts` (`elevationOption`)
- Modify: `frontend/src/app/features/activities/activity-detail.ts`, `activity-detail.html:136-150`
- Test: `frontend/src/app/features/activities/elevation-profile.spec.ts`, `elevation.spec.ts`, `activities.spec.ts`

**Interfaces:**
- Consumes: `Chart`, `FakeChartRenderer` (Task 1); everything in Task 3; `TrackMap` inputs (Task 4).
- Produces:
  ```ts
  export function elevationOption(profile: ElevationProfile): ChartOption;
  // line series, areaStyle, smooth: false, showSymbol: false; tooltip trigger 'axis';
  // brush: { xAxisIndex: 0, brushType: 'lineX', brushMode: 'single', throttleType: 'debounce' }
  // elevation-profile.ts — selector 'app-elevation-profile'
  export class ElevationProfileView {
    readonly track = input.required<GarminTrack>();
    readonly selection = output<TrackRange | null>();
    readonly hover = output<number | null>();
  }
  ```

- [ ] **Step 1: Write the failing tests**

`elevation.spec.ts`: `elevationOption` has a line series with `areaStyle`, `brush.brushType === 'lineX'`, and x data equal to `profile.axis.values`.

`elevation-profile.spec.ts` (fake chart renderer, `matchMedia` stubbed):

```ts
it('selects a stretch by dragging and shows its figures', async () => {
  fake.fire('brushEnd', { areas: [{ coordRange: [0.5, 1.0] }] });
  expect(selections.at(-1)).toEqual(rangeFromAxis(profile, 0.5, 1.0));
  expect(el.textContent).toContain('D+'); expect(el.textContent).toContain('0,50 km');
});
it('clears the selection with the button and with an empty brush', async () => {
  click(button(el, 'Cancella selezione'));
  expect(selections.at(-1)).toBeNull();
  expect(fake.actions).toContainEqual({ type: 'brush', areas: [] });
});
it('reports the hovered point', () => {
  fake.fire('updateAxisPointer', { axesInfo: [{ value: 0 }] });
  expect(hovers.at(-1)).toBe(0);
});
it('turns selection on with a button on touch screens', () => {
  // matchMedia('(pointer: coarse)').matches = true
  expect(fake.actions).not.toContainEqual(expect.objectContaining({ type: 'takeGlobalCursor' }));
  click(button(el, 'Seleziona tratto'));
  expect(fake.actions).toContainEqual(expect.objectContaining({ type: 'takeGlobalCursor', key: 'brush' }));
});
```

`activities.spec.ts`: the detail page shows `app-elevation-profile`; the line charts' captions no longer include "Quota"; firing `brushEnd` passes the range to the map fake's `highlight`; a track with all altitudes null shows no profile and keeps the other charts.

- [ ] **Step 2: Run to see them fail**

Run: `npm test -- --watch=false src/app/features/activities`
Expected: FAIL.

- [ ] **Step 3: Implement**

`ElevationProfileView`: `<figure>` with `<figcaption>` "Profilo altimetrico", `<app-chart [events]="['brushEnd','updateAxisPointer','globalout']">`; with a fine pointer, after render dispatch `takeGlobalCursor` `{ key: 'brush', brushOption: { brushType: 'lineX', brushMode: 'single' } }`; with a coarse pointer, a "Seleziona tratto" toggle does it. `brushEnd` with no areas emits null; `globalout` emits hover null. Under the chart, when a selection exists: Distanza, Tempo, D+, D− (`formatNumber`, "—" when null) and a "Cancella selezione" button that dispatches `{ type: 'brush', areas: [] }` and emits null. `aria-label`: `Profilo altimetrico, quota da {min} a {max} m`.
`activity-detail`: `selection` and `hover` signals passed to `<app-track-map [highlight] [position]>`; the profile only when `elevationProfile(track)` is not null; the line charts exclude the series with key `'altitude'` (`trackCharts` stays unchanged for the comparison page).

- [ ] **Step 4: Run the tests and the full check**
Expected: PASS. Then by hand (`npm start`, an activity with a track): drag on the profile, the stretch turns orange on the map, the figures appear, the button clears them; whole-route D+ close to "Dislivello positivo".

- [ ] **Step 5: Commit, then open PR 2 to `staging`**

```bash
git add frontend/src/app/features/activities
git commit -m "feat: elevation profile with a stretch shown on the map"
```

If the whole-route D+ is far from Garmin's on real activities, tune `ELEVATION_WINDOW` / `ELEVATION_THRESHOLD_M` and say so in the PR (never commit real data).
