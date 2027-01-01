# Drawing a route on the map — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Plan a route by placing points on the map, save it, change it, and download it as GPX.

**Architecture:** `Zonedose.Routes` asks a BRouter on the internal network for one leg at a time through a small client, and stores the finished line with its points. An Angular page keeps the points and legs, draws them and saves what it shows.

**Tech Stack:** Orchard Core 3 / .NET 10, PostGIS, xUnit v3, Bruno, Angular, MapLibre, Vitest, BRouter 1.7.11 (separate container). No new package.

**Spec:** `docs/superpowers/specs/2026-12-27-route-planner-design.md`

**Delivery:** tasks 1 to 4, one pull request each to `staging`; task 5 in the production stack (a private repository); then `staging` to `main`.

## Global Constraints

- Points go to the engine only, in the body of a POST, never in a log at any level nor in an error answer.
- `ZONEDOSE_ROUTING_URL`, empty by default: `GET /api/routes/planner` 204, no button.
- 2 to 100 points; at most 50,000 points in the line; at most 100 km between two points.
- Profiles: cycling without type and `e_bike_fitness` `trekking`; `road_biking` `fastbike`; `gravel_cycling` `gravel`; `mountain_biking` `mtb`; everything else `hiking-mountain`.
- What is saved is the line sent by the page; nothing is worked out again.
- `drawing` is null for an imported route, which cannot be changed (409).
- Tests never call BRouter: `FakeRouting`, as `FakeWeather`. Synthetic data only.
- Every endpoint has a Bruno request. No new package.
- UI in Italian, "Notte e corallo", no horizontal scroll at 375 px, usable from the keyboard. Code, commits and docs in English.

## Review Focus

1. Answers of legs arriving in another order than asked, after a point was moved again: only the last counts (Task 3).
2. The engine stops while drawing: the points stay, the page says so and can try again; saving waits (Task 3).
3. A leg whose ends are the same place, or two points on the same spot of the road: no broken line, no division by zero (Tasks 1 and 3).
4. A line where only some points have altitudes, because a leg is straight: profile and climb still work (Tasks 2 and 3).
5. A name with `<`, `&` or a slash in the downloaded GPX and its file name (Task 2).

**RUN(<Class>)**, **RUN(all)** and **RUN(web)** are those of [the plan of the routes](2026-12-24-planned-routes.md).

---

### Task 1: A leg from the engine

Branch `feature/route-legs`.

**Files:**
- Create: `src/Modules/Zonedose.Routes/Planning/{RoutingOptions,RoutingClient,RoutingProfiles}.cs`, `bruno/routes/{planner,route-leg}.yml`, `tests/Zonedose.Web.Tests/{FakeRouting,RouteLegsTests}.cs`
- Modify: `Controllers/RoutesController.cs`, `Startup.cs`, `src/Zonedose.Web/ZonedoseConfiguration.cs`, `tests/Zonedose.Web.Tests/OrchardFixture.cs`, `.env.example`, `docker-compose.yml`, `docs/operations.md`

**Interfaces:**
- Produces:
  - `RoutingOptions`: `Uri? Address`, `TimeSpan Timeout` (15 s), `HttpMessageHandler? Handler`; section `Zonedose:Routes:Routing`.
  - `static string RoutingProfiles.Of(string sport, string? type)`.
  - `sealed record RouteLeg(double[] Longitudes, double[] Latitudes, double?[] AltitudesMeters)`.
  - `Task<RouteLeg> RoutingClient.LegAsync((double Longitude, double Latitude) from, (double Longitude, double Latitude) to, string profile, CancellationToken ct)`; throws `NoWayException` (`NoWay` or `OutsideArea`) and `RoutingUnavailableException`. `RoutingClient.IsConfigured`.
  - `GET /api/routes/planner` and `POST /api/routes/legs` as in the spec.

- [ ] **Step 1: Failing tests**, `RouteLegsTests`
  - `Each_type_has_its_profile`: the table above, for every type in `RouteSports`.
  - `A_leg_follows_the_engine`: coordinates and altitudes of the fake answer, in order; an elevation of -8192 or missing is null.
  - `The_points_are_only_in_the_body`: a POST to `brouter` with an empty query, `lonlats=7.32,45.737|7.314,45.687&profile=fastbike&alternativeidx=0&format=geojson`, with a dot for decimals whatever the culture, no cookies nor `Authorization`.
  - `No_way_and_outside_the_area_say_which`: a 400 with `datafile E10_N35.rd5 not found` → 422 `outside_area`; any other 400 → 422 `no_way`.
  - `An_engine_in_trouble_is_unavailable`: 500, a redirect, HTML with 200, JSON without a line, one point only, no answer within the limit → 503.
  - `Two_equal_points_are_a_leg_of_no_length`: 200 with that point twice, engine not asked.
  - `Wrong_input_is_refused`: coordinates out of range or not finite, 101 km apart, unknown sport, a type of another sport → 422 and no request.
  - `Without_an_engine`: planner 204, legs 503.
  - `The_points_are_not_in_the_logs`, after a success and after each failure. Signed out 401, pending 403.
- [ ] **Step 2: See them fail.** RUN(RouteLegsTests).
- [ ] **Step 3: Implement.** The client is built like `WeatherClient` (no redirects, cookies or proxy; answer at most 4 MB). `ZONEDOSE_ROUTING_URL` maps like `ZONEDOSE_WEATHER_URL`.
- [ ] **Step 4: Development engine.** Service `brouter` in `docker-compose.yml` under the profile `planner`: `ghcr.io/abrensch/brouter:v1.7.11`, `JAVA_OPTS` with `-Xmx256M -DmaxRunningTime=20 -DusePOSTRequests=true`, `MAXTHREADS=4`, `logging: driver: none`, data in the volume `brouter`. `docs/operations.md` says how to fetch the data, one command per block.
- [ ] **Step 5: Bruno requests**, RUN(all). Expected: every test passes, format clean.
- [ ] **Step 6: Commit** `feat: legs of a route from a routing engine`, pull request to `staging`.

### Task 2: Saving a drawing, and the GPX

Branch `feature/route-drawings`.

**Files:**
- Create: `src/Modules/Zonedose.Routes/Planning/RouteDrawing.cs`, `src/Modules/Zonedose.Routes/GpxWriter.cs`, `bruno/routes/{draw-route,change-drawing,route-gpx}.yml`, `tests/Zonedose.Web.Tests/{RouteDrawingTests,GpxWriterTests}.cs`
- Modify: `RouteMigrations.cs`, `RouteStore.cs`, `Controllers/RoutesController.cs`; `frontend/src/app/features/routes/{routes.service,route-detail}.ts`, `route-detail.html` and their specs

**Interfaces:**
- Produces:
  - `RouteMigrations.UpdateFrom2Async()` → 3: `ADD COLUMN drawing jsonb`.
  - `sealed record DrawnPoint(double Longitude, double Latitude, bool Straight, int At)`; JSON `lon`, `lat`, `straight`, `at`. `Straight` is about the leg that ends there.
  - `RouteStore.AddAsync(..., IReadOnlyList<DrawnPoint>? drawing, ...)`, `Task<bool?> RouteStore.RedrawAsync(...)`: null when there is no such route, false when it was imported.
  - `static string GpxWriter.Write(string name, SegmentLine line)`.
  - `POST /api/routes/drawn`, `PUT /api/routes/{id}/drawing`, `GET /api/routes/{id}/gpx`; `drawing` in the detail.
  - Frontend: `RouteDrawingIn`, `DrawnPoint`, `RoutesService.draw(route)`, `RoutesService.redraw(id, route)`, `RoutesService.gpxUrl(id)`.

- [ ] **Step 1: Failing tests**, `RouteDrawingTests`
  - `A_drawing_is_saved_as_sent`: line, altitudes, points; length and climb worked out by the server; the detail has segments covered.
  - `A_line_with_some_altitudes_has_a_climb`; with none, gain and loss are null.
  - `A_drawing_can_be_changed`: the same id and `imported_at`, a new line. An imported route 409; another person's 404.
  - `Wrong_drawings_are_refused`, 422: 1 or 101 points; 50,001 in the line; altitudes of another number; `at` not increasing, not from 0 to the last; a line without length; bad name, sport or type.
  - `Row_security_covers_the_drawing`; `It_goes_away_with_the_account`; `An_imported_route_has_no_drawing`.
- [ ] **Step 2: Failing tests**, `GpxWriterTests`
  - What it writes, `GpxReader` reads back the same: line, altitudes, name with `<`, `&` and an emoji.
  - A point without altitude has no `ele`. No times. Decimals with a dot whatever the culture.
  - The file name in `Content-Disposition` has only safe characters, with the full name in `filename*`; `application/gpx+xml`.
- [ ] **Step 3: See them fail**, implement, RUN(all).
- [ ] **Step 4: Frontend.** "Scarica GPX" on the page of every route, a plain link with `download`. Test: its address, for drawn and imported.
- [ ] **Step 5: RUN(web)**, commit `feat: save a drawn route, and download any as GPX`, pull request to `staging`.

### Task 3: The page to draw

Branch `feature/route-planner`.

**Files** (in `frontend/src/app/features/routes/planner/`):
- Create: `drawing.ts`, `legs.store.ts`, `terrain.ts`, `planner-map.ts`, `route-planner.ts`, `route-planner.html`, `unsaved.guard.ts`, and a spec for each
- Modify: `app.routes.ts` (`routes/new` before `routes/:id`), `routes.html`, `routes.ts`, `routes.service.ts`, `features/activities/elevation-profile.ts` and its spec

**Interfaces:**
- Consumes: the endpoints of Tasks 1 and 2, `styleSwitcher`, `firstBase`, `overBase`, `MAP_GESTURES`, `MapStyleMenu`, `ElevationProfileView`.
- Produces:
  - `drawing.ts`, pure: `Waypoint { id, lon, lat, straight }`, `History { past, now, future }`, and `add`, `insert`, `move`, `remove`, `toggleStraight`, `closeLoop`, `outAndBack`, `undo`, `redo`, each `(h: History, …) => History`.
  - `LegsStore`: signals `legs`, `pending`, `failed`; `line()` gives `{ coordinates, altitude_m, distance_m, at }` once every leg is there. A leg is kept by its ends, profile and `straight`.
  - `terrain.ts`: `elevations(points: [number, number][]): Promise<(number | null)[]>`, terrarium: `r * 256 + g + b / 256 - 32768`.
  - `PlannerMapRenderer.render(element, events, style)` → `{ show(view), setStyle, fit, remove }`; events `add`, `insert`, `move`, `open`.
  - `ElevationProfileView` gains `marks = input<readonly { index: number; label: string }[]>([])`: a thin line with its number at that point of the track; none by default, so the other pages do not change.
  - `RoutesService.planner(): Promise<boolean>`, `RoutesService.leg(...)`.

- [ ] **Step 1: Failing tests, pure**
  - Every change can be undone and done again; a new change empties the future; at the limits nothing happens.
  - `insert` puts the point in the leg touched; `remove` of the first, the last, the only one.
  - `closeLoop` adds the start at the end, once; `outAndBack` mirrors the points and their straight legs; both refused over 100 points.
  - Terrarium values: `(128, 0, 0)` is 0 m, `(137, 164, 128)` is 2468.5 m; a tile that does not load gives nulls.
- [ ] **Step 2: Failing tests, legs**
  - Moving a middle point asks two legs; undoing it asks none.
  - Late answers of an older position are dropped (Review Focus 1).
  - `line()` joins the legs without repeating the shared point; `at` is right with a leg of no length (3).
  - 503 → `failed`, points kept, "Riprova" asks only the missing legs (2). `no_way` and `outside_area` are about their leg, with "Usa una linea dritta".
  - At most 4 requests at a time.
- [ ] **Step 3: Failing tests, page**
  - No engine → no button in the list, and `/routes/new` says that it is not available.
  - Sport first; changing it asks the legs again. Points, figures and profile; "Salva" only with a complete line and a name; saving opens the route.
  - Profile: with one point the line that explains it, with two the chart; a point added, moved, removed or undone changes it; while a leg is pending the last one stays, dimmed, with `aria-busy`.
  - Profile and map point at the same place, both ways; the points are its marks, `1` to `n`; a straight leg without altitudes is a gap.
  - The segments of the sport are on the map; proposals are not.
  - Leaving with changes asks; after saving it does not.
  - From the keyboard: the points are in a list too ("Punto 3 di 7"), with remove, straight line and their order, changed by dragging or with the arrows. (The commands that used the centre of the map were taken out after the first trial: points are added and moved with mouse or touch only.)
- [ ] **Step 4: See them fail**, implement, RUN(web).
- [ ] **Step 5: Look at it** with the real engine at 375 px and 1280 px, on every style: draw, move, straight leg, undo, save, and the profile following each change. No horizontal scroll, logo and credits never covered.
- [ ] **Step 6: Commit** `feat: draw a route on the map`, pull request to `staging`.

### Task 4: Changing a drawn route

Branch `feature/route-redraw`.

**Files:** modify `route-planner.ts`, `route-planner.html`, `legs.store.ts`, `app.routes.ts` (`routes/:id/edit`), `route-detail.html`, their specs, `frontend/README.md`, `CLAUDE.md`.

**Interfaces:** consumes `drawing` of the detail and `RoutesService.redraw`; produces `LegsStore.load(route: PlannedRouteDetail)`.

- [ ] **Step 1: Failing tests**
  - "Modifica il tracciato" on a drawn route only.
  - Opening asks nothing of the engine: the legs come from the line and `at`.
  - Saving keeps the id and goes back to the route; an imported route or a missing one opened by its address says so.
  - The engine off: the page opens, straight legs work, the others say why not.
- [ ] **Step 2: See them fail**, implement, RUN(web), look at it at 375 px.
- [ ] **Step 3: Commit** `feat: change a drawn route`, pull request to `staging`.

### Task 5: The engine in production

In the production stack (a private repository), before the release of tasks 1 to 4 to `main`.

**Files:** modify the Compose file, `.env.example` and the documentation; create a script that updates the data, and its timer.

- [ ] **Step 1: Service `brouter`** as in development, plus: on the application's network only, `read_only`, `no-new-privileges`, a memory limit, data mounted read-only, health check on its port. `web` does not depend on it. `ZONEDOSE_ROUTING_URL: ${ZONEDOSE_ROUTING_URL-http://brouter:17777}`.
- [ ] **Step 2: Data script.** `E5_N45.rd5` and `E5_N40.rd5` from `https://brouter.de/brouter/segments4/` into a temporary folder on the same disk; refused if under 20 MB or if the length is not the one announced; then moved into place and the engine restarted. A failure leaves the old files and exits with an error. Timer: monthly.
- [ ] **Step 3: Check** with `shellcheck`, `docker compose config`, and the script against a local folder: a good file, a short one, no connection.
- [ ] **Step 4: Document** first installation, update, how to switch it off, disk space, exclusion from the backup. Pull request.
- [ ] **Step 5: The owner** pulls, runs the script once and the setup of the timer. Then: engine healthy, unreachable from the network, no output kept.

After the release the owner tries it on real outings; the profiles of the table are confirmed or changed.
