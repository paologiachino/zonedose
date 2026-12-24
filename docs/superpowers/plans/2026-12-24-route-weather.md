# Weather on a planned route — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The page of a planned route shows the conditions measured near its start, highest point and finish.

**Architecture:** `Zonedose.Routes` picks the places from the stored line and asks `meteo-vda` for them through a small client; a new endpoint gives the answer, in a call separate from the route. An Angular component of its own loads and shows it.

**Tech Stack:** Orchard Core 3 / .NET 10, xUnit v3, Bruno, Angular, Tailwind CSS, Vitest. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-24-route-weather-design.md`

**Delivery:** tasks 1 and 2, one pull request each to `staging`, then `staging` to `main`; task 3 in the `homelab` repository.

## Global Constraints

- Places: start, highest (the first of the highest points), finish; merged within 1 km and 100 m of height; at most 3.
- `ZONEDOSE_WEATHER_URL`, empty by default: 204, and no section on the page.
- Sent to the service: `lat`, `lon`, `elevation` only. 8 s, one try, 256 KB, no redirects.
- Places never in the logs, at any level, nor in an error answer.
- Null is "no data", never 0. Every value shows its station and its time.
- The route page never waits for the weather.
- Tests never call a real service; `FakeWeather` as `FakeGarmin`.
- Every endpoint has a Bruno request.
- UI in Italian, "Notte e corallo", no horizontal scroll at 375 px. Code, commits and docs in English.

## Review Focus

1. The service answers 200 with something that is not its JSON (a proxy's page), or a document without `points`, or with fewer points than asked: 503, never a value on the wrong place (Task 1).
2. A route whose altitudes are missing at the start but not elsewhere: the start is asked without elevation, the highest point is still found (Task 1).
3. The person opens another route while the first weather is still loading: the late answer is dropped (Task 2).
4. A snow change of 0 cm, a temperature of 0 °C, a total of 0 mm: shown as 0, not treated as missing (Task 2).
5. The service stopped for a day: no current value, and the 24-hour figures say until when (Task 2).

**RUN(<Class>)**, **RUN(all)** and **RUN(web)** are those of [the plan of the routes](2026-12-24-planned-routes.md).

---

### Task 1: The conditions of a route

Branch `feature/route-conditions`.

**Files:**
- Create: `src/Modules/Zonedose.Routes/Weather/{RoutePlaces,WeatherOptions,WeatherClient,WeatherAnswer}.cs`, `bruno/routes/route-conditions.yml`, `tests/Zonedose.Web.Tests/{FakeWeather,RoutePlacesTests,RouteConditionsTests}.cs`
- Modify: `Controllers/RoutesController.cs`, `Startup.cs`, `src/Zonedose.Web/ZonedoseConfiguration.cs`, `tests/Zonedose.Web.Tests/OrchardFixture.cs`, `.env.example`, `docker-compose.yml`

**Interfaces:**
- Consumes: `RouteStore.GetAsync(userId, id, ct)` → `(StoredRoute Route, SegmentLine Line)?`.
- Produces:
  - `sealed record RoutePlace(IReadOnlyList<string> Roles, double Latitude, double Longitude, double? ElevationMeters, double FromStartMeters)`
  - `static IReadOnlyList<RoutePlace> RoutePlaces.Of(SegmentLine line)`, with `MergeMeters = 1000` and `MergeHeightMeters = 100`. In order along the route. A merged place has the position of its first role in the order start, highest, finish. Two places merge on distance alone if either has no elevation. An elevation outside -500 to 9000 m counts as missing: the service refuses it.
  - `WeatherOptions`: `Uri? Address`, `TimeSpan Timeout` (8 s), `HttpMessageHandler? Handler` (tests).
  - `Task<WeatherAnswer> WeatherClient.ConditionsAsync(IReadOnlyList<RoutePlace> places, CancellationToken ct)`; throws `WeatherUnavailableException`. `WeatherClient.IsConfigured`.
  - `WeatherAnswer(WeatherSource Source, IReadOnlyList<PlaceConditions> Points)`: records with the field names of `meteo-vda`'s `/api/v1/openapi.json`.
  - `GET /api/routes/{routeId}/conditions` as in the spec.

- [ ] **Step 1: Failing tests**, `RoutePlacesTests` (pure)
  - `A_ride_has_start_highest_and_finish`: altitudes 600, 2400, 1200 at 0, 20 and 40 km → roles `[start]`, `[highest]`, `[finish]`, `FromStartMeters` 0, 20000, 40000.
  - `A_loop_has_start_and_finish_together`: the same position at both ends → two places, the first `[start, finish]` at 0 m.
  - `A_climb_ends_at_the_highest_point` → `[start]`, `[highest, finish]`.
  - `Close_but_much_higher_is_another_place`: finish 500 m from the start and 101 m higher → separate; 100 m higher → together.
  - `Without_altitudes_there_is_no_highest_point` → `[start]`, `[finish]`, elevations null.
  - `A_start_without_altitude`: null, 900, 700 → start with elevation null, highest found.
  - `The_first_of_two_equal_tops_is_taken`; `An_impossible_elevation_is_missing`: 9500.
- [ ] **Step 2: Failing tests**, `RouteConditionsTests` (through the API)
  - `The_conditions_come_with_the_places_of_the_route`: 200, roles, `from_start_m`, `elevation_m`, a value with station and time, nulls kept, `source.licence` `CC BY 4.0`.
  - `Only_places_are_sent`: the body received by `FakeWeather` is exactly `{"points":[{"lat":…,"lon":…,"elevation":…}]}`, without cookies or `Authorization`.
  - `Without_a_service_there_is_no_content`: 204 and no request.
  - `A_service_in_trouble_is_unavailable` for: 500, 429, a redirect, an HTML page with 200, JSON without `points`, one point fewer than asked, no answer within the limit → 503 without places in the body.
  - `The_places_are_not_in_the_logs`, after a success and after a failure: `LogCapture` has none of the coordinates.
  - `Another_persons_route_is_missing`: 404 and no request; signed out 401; pending 403.
  - `The_route_is_read_even_if_the_weather_is_not`: `GET /api/routes/{id}` 200 with the service down.
- [ ] **Step 3: See them fail.** RUN(RoutePlacesTests), RUN(RouteConditionsTests).
- [ ] **Step 4: Implement.** The client is built like `GarminClient` (its own `HttpClient`, `SocketsHttpHandler` with `AllowAutoRedirect = false`). `ZonedoseConfiguration` maps `ZONEDOSE_WEATHER_URL` to `OrchardCore:Zonedose:Routes:WeatherUrl`; an address that is not absolute http(s) stops the start and names the variable. The answer is paired with the places by position, after checking the count.
- [ ] **Step 5: Bruno request, `.env.example`, `docker-compose.yml`.** The variable is empty, with a comment: for development, `http://host.docker.internal:8090` with `meteo-vda` running.
- [ ] **Step 6: RUN(all)**. Expected: every test passes, format clean.
- [ ] **Step 7: Commit** `feat: conditions measured near a planned route`, pull request to `staging`.

### Task 2: The section on the page

Branch `feature/route-conditions-page`, after Task 1 is merged.

**Files** (in `frontend/src/app/features/routes/`):
- Create: `route-conditions.ts`, `route-conditions.html`, `route-conditions.spec.ts`, `conditions.format.ts`, `conditions.format.spec.ts`
- Modify: `routes.service.ts`, `routes.service.spec.ts`, `route-detail.html`, `route-detail.ts`, `route-detail.spec.ts`

**Interfaces:**
- Consumes: the endpoint of Task 1.
- Produces:
  - `RoutesService.conditions(id: number): Promise<RouteConditions | null>`: null on 204.
  - `byStation(place: PlaceConditions, now: Date): StationReport[]`: `{ name, distance, height, current: string[], day: string[], more: string[] }`, stations in order of distance.
  - `placeTitle(place)`: "Partenza · 580 m", "Partenza e arrivo · 580 m", "Punto più alto · km 38,2 · 2.469 m".
  - `<app-route-conditions [routeId]="r.id" />`.

- [ ] **Step 1: Failing tests**, `conditions.format.spec.ts`
  - Titles above; a place without elevation has none in its title.
  - Two stations for one place give two reports, each with its own values only.
  - 0 °C, 0 mm and a snow change of 0 cm are written; null is left out.
  - Wind 1.7 m/s from 315° → "vento 6 km/h da NO"; without direction → "vento 6 km/h"; 0 m/s → "vento assente".
  - Hours in Europe/Rome: "alle 15:00", "ieri alle 23:00"; values of one station at different hours each have theirs.
  - A period whose last hour is over 3 hours old ends with "(fino alle 3:00)"; within 3 hours, nothing.
  - Height: "30 m più in alto", "120 m più in basso", nothing under 10 m or when null.
- [ ] **Step 2: Failing tests**, `route-conditions.spec.ts`, service and page
  - 204 → no section; error → "Il meteo non è disponibile in questo momento." and the rest of the page there; loading → "Caricamento…" in the section only.
  - A place with all nulls → "Nessun dato da stazioni vicine".
  - "Mostra di più" opens humidity and 72 hours, with `aria-expanded`; absent when there is nothing more.
  - The source, linked, with licence and "Dati non validati".
  - The id changes while loading: the first answer is dropped.
  - Renaming the route does not ask for the weather again.
- [ ] **Step 3: See them fail**, then implement: `npm test -- --watch=false`.
- [ ] **Step 4: RUN(web)**. Expected: lint, format, tests and build pass.
- [ ] **Step 5: Look at it** with a faked backend at 1280 and 375 px: three places, one place, no data, service down. No horizontal scroll, no cut text.
- [ ] **Step 6: Commit** `feat: weather on the page of a planned route`, pull request to `staging`; then `staging` to `main`.

### Task 3: The address on the homelab

In the `homelab` repository, branch `feature/zonedose-weather`.

- [ ] **Step 1:** `stacks/zonedose/compose.yaml`, service `web`: `ZONEDOSE_WEATHER_URL: ${ZONEDOSE_WEATHER_URL-http://meteo-vda:8080}`, with `-` and not `:-`, so that an empty value in `.env` switches the weather off. Both containers are already on the network `proxy`. `.env.example` and `docs/16-zonedose.md` explain it.
- [ ] **Step 2:** `docker compose config` with the variable unset, empty and set: the default, empty, the value.
- [ ] **Step 3:** Pull request. On the server, done by the owner: `git pull --ff-only`, then `docker compose up -d` in `stacks/zonedose`.
- [ ] **Step 4:** Check from the site: the section is there. With the collection off it says "Nessun dato da stazioni vicine".

## After these tasks

- An independent review of tasks 1 and 2 together, with the Review Focus above.
- The collection of `meteo-vda` is still a separate decision of the owner.
