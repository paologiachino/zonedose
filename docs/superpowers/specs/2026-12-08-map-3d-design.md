# 3D activity map — design

Date: 2026-12-08 · Status: approved by the owner (2026-12-08)

## Intent

The activity page shows the route on a flat Leaflet map. For hikes, runs and
rides in the mountains the shape of the ground is half the story: the owner
wants to see the route on the terrain, tilted and rotated, in 3D.

## Goals

- The route map of an activity can switch between a flat 2D view and a 3D view
  where the route lies on the terrain (relief, hillshade, tilt, rotation).
- In 2D the map looks and behaves as today: OpenStreetMap tiles, the route
  line, green start and red finish circles with their tooltips, fitted to the
  route, no scroll-wheel zoom. (Changed on 2026-12-25, for every map: a pinch on the
  trackpad, or ⌘/Ctrl and the wheel, zoom; the wheel alone scrolls the page.)
- No account, key or token with a map provider; nothing to pay.

## Non-goals

- Self-hosting tiles on the homelab (Protomaps/PMTiles, own elevation tiles):
  a later step, which this design must not block (tile URLs in one place).
- A flyover animation along the route, or a map point following the chart
  hover: possible follow-ups.
- Remembering the chosen view between pages or visits.
- 3D anywhere other than the activity detail map (comparison keeps no map).

## Anti-goals (a failure even if it works)

- A proprietary map library or one that needs a secret token in the frontend.
- Other pages getting heavier: the map library stays loaded only when a map is
  shown.
- Unit tests that need WebGL or a network.
- Elevation tiles downloaded for people who never open the 3D view.

## Constraints

- AGPL-3.0: dependencies need compatible licences.
- The frontend is Angular with Tailwind; tests are Vitest in jsdom, which has
  no layout and no WebGL.
- No Content-Security-Policy is set today, so new tile hosts need no header
  change.

## Approaches

| | 3D | Licence | Key / cost | Weight (gzip) |
|---|---|---|---|---|
| Leaflet (today) | no: 2D only | BSD-2 | none | ~40 KB |
| Mapbox GL JS v2+ | yes | proprietary | token, paid past 50k loads/month, telemetry | ~230 KB |
| **MapLibre GL JS** | yes: terrain, pitch, bearing, sky | BSD-3 | none of its own | ~220 KB |
| CesiumJS | full 3D globe | Apache-2 | good terrain needs a Cesium ion token | >1 MB |

Picked by the owner (2026-12-08): **MapLibre GL JS**, the open-source fork of
Mapbox GL v1. Mapbox is out for its licence and token; Cesium is far heavier
than a route map needs; Leaflet cannot do 3D.

## The design

### Library swap

- `maplibre-gl` replaces `leaflet` in `frontend/package.json`; Leaflet, its
  stylesheet in `angular.json` and its `allowedCommonJsDependencies` entry go.
  MapLibre's stylesheet takes their place.
- Everything stays behind `TrackMapRenderer` in
  `frontend/src/app/features/activities/track-map.ts`, loaded with a dynamic
  `import()` as today.

### Sources

- Base map: OpenStreetMap raster tiles as today
  (`https://tile.openstreetmap.org/{z}/{x}/{y}.png`, max zoom 19), as a raster
  source in an inline MapLibre style. Same attribution.
- Terrain: AWS Open Data *Terrain Tiles*, Terrarium encoding
  (`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png`,
  max zoom 15), used as a `raster-dem` source for both `setTerrain` and a
  hillshade layer. Free, no key; its attribution (Mapzen and the data sources
  listed in the dataset's documentation) is added to the map's attribution.
- Both tile servers see which area is displayed, as OpenStreetMap does today
  (the existing code comment says so; keep it).
- Tile URLs live in one constant block, so self-hosting later changes one place.

### Route and markers

- The route is a GeoJSON line layer (colour `#4f46e5`, width 4). With terrain
  on, MapLibre drapes it on the ground: GPS altitudes (`altitude_m`) are not
  used.
- Start and finish are circle markers (green `#16a34a`, red `#dc2626`, radius
  6) with the "Partenza" and "Arrivo" tooltips; still no image files.

### 2D / 3D switch

- Default: 2D, pitch 0, no terrain, no hillshade, so no elevation tile is
  requested until the person asks for 3D (my call).
- A "3D" toggle button sits on the map component, outside the canvas
  (`aria-pressed` reflects the state; Italian label, like the rest of the UI).
- 3D: terrain and hillshade on, the camera eases to a pitch of about 60°,
  keeping the route in view; dragging with the right button (or two fingers)
  rotates and tilts. Back to 2D: terrain and hillshade off, pitch and bearing
  back to 0, refit to the route.
- MapLibre's navigation control (zoom, compass) is added, so a rotated map can
  be reset to north.

### Renderer API

`render(element, coordinates)` returns a handle instead of a bare cleanup
function: `{ remove(): void; setMode(mode: '2d' | '3d'): void }`. The component
keeps the handle, calls `setMode` from the toggle and `remove` on destroy, as
today. The fake renderer in `activities.spec.ts` follows the new shape.

### No WebGL

If MapLibre cannot create a WebGL context, the map area shows a short Italian
message instead of the map, and the toggle is hidden (my call).

## Delivery (one pull request per step, to `staging`)

1. This design, then the implementation plan.
2. Swap Leaflet for MapLibre with 2D parity; Leaflet removed.
3. Terrain, hillshade and the 2D/3D toggle.

## Testing

- Unit (Vitest): the component with a fake renderer: the toggle calls
  `setMode('3d')` then `setMode('2d')`, `aria-pressed` follows, `remove` is
  called on destroy, the no-WebGL message appears when the renderer reports it.
  The real renderer is not unit-tested (it needs WebGL), as today.
- Manual: in the browser, an activity with a mountain route: 2D matches today's
  map, 3D shows the relief with the route on it, back to 2D restores the flat
  view; the network panel shows no elevation tile before the first switch.
- `npm run lint`, `npm run format:check`, `npm test -- --watch=false`,
  `npm run build` (and a look at the lazy chunk size).

## Left to the builder

- The exact MapLibre version (current major, recorded in `package.json`).
- Terrain exaggeration (start at 1, raise slightly if the relief looks flat)
  and hillshade colours.
- How the tooltips are made (MapLibre popups on hover, or a small custom
  element), as long as they say "Partenza" and "Arrivo".
