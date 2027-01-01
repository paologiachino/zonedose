# Charts with ECharts: zones and elevation profile — design

Date: 2026-12-08 · Status: approved (2026-12-08)

## Intent

Paolo wants Zonedose's charts rebuilt on Apache ECharts
(https://echarts.apache.org/), starting with the activity page:

1. time in zones as horizontal bar charts, one colour per zone, the colours
   Garmin users recognise;
2. for activities with a GPS track, an elevation profile where a stretch of
   the route can be selected and seen highlighted on the map.

The rest of the charts (the lines along the activity, the comparison page,
the home page) move to ECharts later, one at a time; not in this work.

## Goals

- Heart rate zones: horizontal bars, Z1 at the top,
  Z1 `#C0C0C0`, Z2 `#66B2FF`, Z3 `#00CC00`, Z4 `#FF9933`, Z5 `#CC0000`.
- Power zones: horizontal bars,
  Z1 `#C0C0C0`, Z2 `#66B2FF`, Z3 `#00CC00`, Z4 `#FFCC33`, Z5 `#FF9933`,
  Z6 `#CC0000`, Z7 `#B266FF`.
- Each bar keeps what the page shows today: time in the zone and percentage.
- Elevation profile: altitude against distance (time when the track has no
  distance), as a filled area, the whole route always visible.
- Dragging across the profile selects a stretch: it stays shaded on the
  profile, the same stretch is drawn over the track on the map, and its
  figures appear under the chart: distance, elevation gain, elevation loss,
  time. A control clears the selection.
- Hovering the profile moves a point on the map to that position.

## Non-goals

- Zooming the chart into the selection (option B, set aside: the whole
  profile stays visible).
- Changing the backend or the API: the track already has `altitude_m`,
  `distance_m`, `seconds` and `coordinates`, one value per point, aligned.
  The backend already sends 5 heart rate zones and 7 power zones.
- Moving the other charts to ECharts.
- Selecting on the map to highlight the profile (the other direction).

## Anti-goals

- A page that gets noticeably heavier for everyone: ECharts must not land in
  the main bundle.
- Tests that need a real chart or map: jsdom has no layout.

## Constraints

- Angular 22, standalone components, signals; Vitest in jsdom.
- ECharts is Apache-2.0: compatible with the project's AGPL-3.0.
- Prettier, ESLint, `npm run build` budgets must keep passing.

## Approaches

- **ECharts imported in parts, behind a renderer service (chosen).** Only
  `echarts/core` with the bar and line charts, grid, tooltip, brush and
  mark-area components and one renderer, loaded with a dynamic `import()`
  when a chart is shown, as Leaflet already is. A service draws the chart in
  an element, as `TrackMapRenderer` does for the map, so components are
  tested with a fake renderer.
- `ngx-echarts`: an Angular directive around ECharts. One more dependency
  that often trails new Angular versions; the wrapper we need is a few lines.
- The whole `echarts` package: simplest import, about 1 MB of JavaScript.

Selection behaviour: Paolo chose **A**, the whole profile stays visible with
the selected stretch shaded (2026-12-08).

## Design

### Shared: `ChartRenderer`

`frontend/src/app/shared/charts/chart-renderer.ts`: an injectable service
that loads ECharts on first use, initialises a chart in an element with an
option object, follows the element's size (`ResizeObserver`), and returns a
handle to update the option, listen to events and dispose. Components hold
only the option they build (pure functions, unit tested) and the handle.

### Step 1 (first pull request): zone bars

- `ZoneBars` component with inputs `title`, `zones` (the existing `Zone[]`)
  and `colours`. Builds a horizontal bar option: categories Z1…Zn top to
  bottom, the bar length the percentage, each bar its zone's colour, the
  label at the end "12:34 · 23%".
- The colour lists are constants in `format.ts` (`HR_ZONE_COLOURS`,
  `POWER_ZONE_COLOURS`).
- `activity-detail.html` uses `ZoneBars` in place of the `<span>` bars.
- Accessibility: the chart element has `role="img"` and an `aria-label`
  listing each zone with time and percentage.

### Step 2 (second pull request): elevation profile and map

- `elevationProfile(track)` in `format.ts`: the sampled points (existing
  `sampleIndexes`) with x (km or minutes), altitude, and for each point the
  **index in the full track**, so a selection maps back to the coordinates.
- `selectionStats(track, from, to)`: on the full track between two indexes,
  distance, elevation gain and loss, time. Unit tested.
- Elevation gain and loss are **smoothed** so they come close to Garmin's
  figures (Paolo's decision, 2026-12-08): the altitude is first smoothed
  with a moving average, then the positive and negative differences are
  summed, ignoring changes below a small threshold (about 1–2 m); nulls are
  skipped. A test with a synthetic noisy climb checks that the whole route's
  smoothed gain stays near its true gain; window and threshold are tuned
  against real activities by hand, never with real data in the tests.
- `ElevationProfile` component: ECharts line with area fill, `brush` of type
  `lineX` (drag along the x axis), the selection kept as a shaded band;
  outputs `selection` (`{ from, to } | null`, full-track indexes) and
  `hover` (index or null). Shows the figures of the selection and a
  "Cancella selezione" button.
- `TrackMap` gains two inputs: `highlight` (`{ from, to } | null`) drawn as a
  second polyline over the track, thicker and in another colour, and
  `position` (index or null) drawn as a small circle. `TrackMapRenderer`
  returns a handle with `highlight()` and `position()` besides `remove()`.
- `activity-detail` holds the selection and hover signals and passes them
  from the profile to the map. The profile appears only when the track has
  altitude values; it replaces today's altitude line chart.

## Left to the builder

- The colours of the highlighted stretch and of the hover point (my call:
  orange `#f97316` stretch, consistent with the comparison colour; the hover
  point white with a dark border).
- Whether the map recentres on the selection (my call: no, it only
  highlights; recentring fights with the user's own zoom).
- Canvas or SVG renderer (my call: canvas, better for thousands of points).
- Exact ECharts version: the latest 5.x/6.x that installs cleanly with no
  advisories, pinned in `package.json`.
- Selection time is elapsed time (last second minus first second), not
  moving time (my call: no speed threshold to tune).
- Selection distance from `distance_m`; when the track has none, from the
  coordinates with the existing `trackLength` (my call).
- Touch screens: dragging on the profile is on by default only with a mouse;
  on touch screens a "Seleziona tratto" toggle turns it on, so a drag does
  not fight page scrolling (my call).
- Keyboard selection is out of scope for now; the profile has an
  `aria-label` with the route's lowest and highest altitude (my call).
- `trackCharts` keeps its altitude series, still used by the comparison
  page; only the activity page stops showing it as a line.
