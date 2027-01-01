# The remaining charts on ECharts — design

Date: 2026-12-08 · Status: approved (2026-12-08)

## Intent

Paolo wants every Zonedose chart on Apache ECharts, after the zone bars and
the elevation profile (design `2026-12-08-echarts-charts-design.md`, merged).
On the activity page the charts become **linked** (Paolo's choice,
2026-12-08): reading one tells you what the others and the map were doing at
the same point, e.g. "what was my heart doing on that climb".

## Goals

- Activity page: heart rate, pace or speed, power and cadence drawn with
  ECharts, with axes, units and a tooltip.
- Linked on the activity page, together with the elevation profile:
  - hovering any chart shows the vertical pointer and tooltip at the same
    distance (or time) on all of them, and moves the point on the map;
  - the stretch selected on the profile is shaded on every chart.
- Comparison page: the same measures with the two activities overlaid, each
  in its colour (`#4f46e5` first, `#f97316` second, as today), a legend and
  a tooltip with both values. Not linked: the two activities have different
  distances.
- Home: overnight HRV (line over a light area, personal range as a band,
  weekly average dashed) and sleep stages (stacked bars per night, legend)
  with ECharts and a tooltip naming the day.

## Non-goals

- The three small sparklines in the home cards stay plain SVG (my
  proposal, not contested): decorative, 120×30 px, nothing to hover.
- Logo and login illustrations: not charts.
- Selecting a stretch on the line charts: selection stays on the profile.
- Linking the comparison or home charts.

## Anti-goals

- Losing what the page shows today without a pointer: each chart keeps its
  title and its lowest–highest value in the caption, and an `aria-label`.
- Pace drawn the wrong way: faster is higher, as today (inverted axis).
- Tests that need a real chart: `FakeChartRenderer` as before.

## Approaches

- **One ECharts group per activity page (chosen, 2026-12-08).** Each chart
  stays its own component; all charts of the page (profile included) get the
  same `group` and ECharts' `connect` keeps their pointers and tooltips in
  step, since they share the same x values (same `sampleIndexes` of the
  track). The page takes the hovered point from any chart for the map, and
  passes the profile's selection to the others as a shaded band.
- One ECharts instance with stacked panels: one canvas, shared axis and
  brush, but the profile would be rebuilt, the height is rigid on phones,
  and a missing measure changes the layout.
- Synchronising by hand from the page (a hover signal turned into
  `showTip` actions on each chart): rewrites what `connect` already does.

## Design

### Shared

- `ChartRenderer.render(element, option, group?)`: when a group is given,
  `chart.group = group` and `connect(group)` (exported by `echarts-setup.ts`
  next to `init`). Add `MarkAreaComponent` and `LegendComponent` to the
  parts `echarts-setup.ts` registers.
- `<app-chart>` gains an optional `group` input, passed to the renderer.

### Activity page (PR A)

- `lineOption(axis, series, options)` in `line-chart.ts`, pure: a value x
  axis (km or minutes, formatted by `axis.format`), a y axis formatted by
  `series.format` and inverted for pace, `connectNulls: false` so gaps stay
  gaps, tooltip `trigger: 'axis'` showing x and the value, and, when given,
  `options.selection` (x0, x1 in axis units) as a `markArea` band in the
  same orange as the profile's (`rgba(249, 115, 22, 0.15)`).
- `LineChart` keeps its inputs (`axis`, `series`, `second`, `firstLabel`)
  and adds `group`, `selection` (`TrackRange | null`, turned into axis
  values through the sampled indexes) and an output `hover` (full-track
  index or null, from `updateAxisPointer` / `globalout`, as the profile
  does). Caption with title and lowest–highest stays HTML above the chart.
- `ElevationProfileView` gets the same `group` input.
- `activity-detail`: one group id per page (e.g. `activity-<id>`), given to
  the profile and every line chart; `hover` from any of them sets the page's
  `hover` signal (the map point); `selection` from the profile goes to every
  line chart.
- `linePath` and the SVG drawing go; `trackCharts` stays the data source.

### Comparison page (PR A)

- The same `LineChart` with `second`: two series, the legend with the two
  activity labels, tooltip with both values at the pointer. No group.

### Home (PR B)

- `HrvTrend` and `SleepBars` rebuilt on `<app-chart>` with pure option
  builders (`hrvOption`, `sleepOption`), keeping today's look: navy and
  coral from the theme, the band (`markArea`) and dashed average
  (`markLine`) for HRV; stacked bars deep / light / REM / awake with the
  HTML legend kept for sleep. Both get a `dates` input so the tooltip names
  the day; the home page already has the dates.
- Their `aria-label`s stay as today.

## Left to the builder

- The theme colours as hex constants in one place, matching the Tailwind
  theme (my call: read them once from the CSS custom properties, falling
  back to constants in tests).
- Chart heights (my call: line charts `10rem`, HRV `10rem`, sleep `12rem`).
- Throttling map updates from hover (my call: skip when the index has not
  changed; this also settles the deferred minor from PR 2). Every connected
  chart reports the hover, so the page dedupes by index.

## Settled after the builder check (my calls)

- **Sync by value, not pixel.** The charts have different widths (profile
  full width, line charts two per row). The first task is a short spike in
  the browser: if `connect` lines the pointers up by x value across widths,
  keep it; if it syncs by pixel, the page dispatches value-based
  `showTip`/`updateAxisPointer` to each chart of the group instead (approach
  three, as a fallback only), recorded as a ruling.
- **Same x scale everywhere.** Line charts use the profile's fixed x `min`
  and `max` (first and last axis value), so pointers line up.
- **No selection on the line charts.** `connect` forwards the profile's brush
  actions to the group; line options never contain `brush`, and a test pins
  that.
- **Full-track indexes for the line charts.** `trackCharts` also returns
  the sampled `indexes` (the comparison page ignores them); a test pins that
  they equal `elevationProfile(track).indexes`, so profile and line charts
  stay on the same points.
- **Comparison tooltip.** Each activity shows its nearest value at the
  pointer; past the end of the shorter one, its value is left out rather
  than repeating its last point.
- **Legends.** ECharts legend on the comparison charts only; the sleep chart
  keeps its HTML legend (`LegendComponent` is registered for the comparison).
