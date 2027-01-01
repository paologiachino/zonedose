# Webcams, Casa and position: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** the webcams of meteo-vda on the maps, a button to Casa and, in "Pianifica", one to one's position.

**Architecture:** `WeatherClient` asks meteo-vda for the webcams as it does for the stations. In the page a webcam is one more kind of `MapPlace`, so the three maps draw and open it as a station. Casa and position are two buttons of `MapButtons`.

**Tech stack:** ASP.NET Core in `Zonedose.Routes`, Angular, MapLibre, Vitest, xUnit.

**Spec:** [design](../specs/2027-01-01-webcams-home-position-design.md)

## Global constraints

- Everything in English but the words of the page, in Italian.
- Tests never call meteo-vda or the sources. Every endpoint has a request in `bruno/`.
- Signs from zoom 12 (`POI_ZOOM`). Frames only from `live.panoramica.it` and `*.panomax.com`.
- Feature pull requests go to `staging`.

## Review focus

- A choice saved before the webcams (a JSON array): webcams on, the rest as it was. Task 2.
- Esc in the full screen dialog closes the dialog, not the popover under it. Task 3.
- A touch on a webcam in "Pianifica" adds no point to the route. Task 3.
- A photo that does not load: a message, and the link to the source stays. Task 3.
- An activity has no weather store: opening a webcam there must not need one. Task 3.

---

## Pull request 1: webcams (`feature/map-webcams`)

### Task 1: the endpoint

**Files:** `src/Modules/Zonedose.Routes/Weather/WebcamsAnswer.cs` (new), `WeatherClient.cs`, `Controllers/RoutesController.cs`, `bruno/routes/webcams.yml` (new), `tests/Zonedose.Web.Tests/FakeWeather.cs`, `RouteConditionsTests.cs`.

**Produces:** `Task<WebcamsOut> WeatherClient.WebcamsAsync(CancellationToken)`; `GET /api/routes/webcams` → `{"webcams":[{"id","name","source","page_url","image_url","embed_url","latitude","longitude"}]}`.

- [ ] Tests: of three webcams, the one without a position is left out and the others keep photo or frame; one request, `GET http://weather.test/api/v1/webcams`, with no body and only `Accept`; 503 for `{}`, `{"webcams":[null]}` and HTML; 204 without a service; 401 and 403 as `/stations`.
- [ ] Run them: they fail with 404.
- [ ] Implement. The `try` of `Stations` becomes a private helper used by both actions.
- [ ] Run them: they pass. `dotnet format --verify-no-changes`. Commit.

### Task 2: the layer

**Files:** `frontend/src/app/features/webcams/webcams.service.ts`, `webcams.store.ts` (new), `features/layers/map-layers.ts`, `map-signs.ts`, `layers-panel.ts`, `place-markers.ts`, their specs, the `LAYERS_CHOICE` of the five pages.

**Produces:**
- `interface Webcam { id: string; name: string; source: string; page_url: string; image_url: string | null; embed_url: string | null; latitude: number; longitude: number }`
- `WebcamsService.list(): Promise<Webcam[] | null>`; `WebcamsStore` (root): `webcams`, `state: 'idle' | 'loading' | 'ready' | 'none' | 'failed'`, `load()`.
- `type PlaceId = number | string`; `MapPlace { kind: 'station' | 'webcam'; id: PlaceId; … }`: a station has a number, a webcam a text.
- `MapLayers.webcams`, `MapLayers.places` (stations, then webcams), `MapLayers.webcam(id: PlaceId | null): Webcam | null`.
- Kept by the browser: `{"segments":true,"weather":false,"webcams":true}`; what is not in it, or in an old array, is as the page starts.

- [ ] Tests in `map-layers.spec.ts`: asked for only while on, once for two pages; off and on again; an old array `["weather"]` keeps the weather on, the segments off and has the page's default for the webcams; switched off they stay off; notes "Carico le webcam…", "Le webcam non sono arrivate." with retry, "Le webcam non sono disponibili.". In `layers-panel.spec.ts`: "Avvicinati per vedere i POI, le stazioni meteo e le webcam".
- [ ] Run them: they fail. Implement. Run them: they pass. Commit.

### Task 3: on the maps, opened, and full screen

**Files:** `features/webcams/webcam-view.ts` (picture and source), `webcam-viewer.ts` (dialog), `webcam-popover.ts` (new, with specs), `features/layers/place-popover.ts` (new); `track-map.ts`, `planner-map.ts`, `poi-map.ts` and the five pages; `frontend/README.md`.

**Produces:** `<app-webcam-view [webcam] [large]>`, `<app-webcam-viewer [webcam] (closed)>`, `<app-webcam-popover [webcam]>`, `<app-place-popover [place]>` (`PlaceId | null`; the values of a station or a webcam, and the store of the weather only for a station). `PlannerMap` and `PoiMap`: `stations`, `station`, `stationPicked` become `places`, `place`, `placePicked`.

- [ ] Tests: photo with the ten minutes in the address and no referrer; message when it fails, link kept; a frame of another site is not shown; "Schermo intero" opens the dialog, closing it leaves the popover, Esc does not reach the map; in "Pianifica" and in an activity a picked webcam shows its name.
- [ ] Run them: they fail. Implement. Run them: they pass. Commit.

### Task 4: checks and pull request

- [ ] `npm run lint && npm run format:check`, `npm test -- --watch=false`, `npm run build`; format and tests of the backend in the SDK container.
- [ ] In the browser, with Orchard and meteo-vda's list: the five pages, a photo, both kinds of frame, full screen, a phone's width.
- [ ] Pull request to `staging`.

## Pull request 2: Casa and position (`feature/map-home-position`, after the first is merged)

### Task 5: Casa

**Files:** `features/poi/home-button.ts` (new, with spec), `poi.store.ts`, `planner-map.ts`, `poi-map.ts`, `track-map.ts`, `segments-map.ts`, `features/segments/segments.ts`.

**Produces:** `PoiStore.home: Signal<Poi | null>` (the first of kind `home`, as the list has the latest first); `<app-home-button (pressed)="…">` with the place, which calls `loadOwn()` and is there only with a home and a `PoiStore`. The list of the segments provides a `PoiStore` with the choice `zonedose.poi.segments`, so that nothing else is asked for.

- [ ] Tests: no button without a home, without a store, or when the list does not come; of two the first; pressed, the map goes there at zoom 14 at least; gone after the home is deleted.
- [ ] Fail, implement, pass, commit.

### Task 6: position

**Files:** `features/routes/planner/locate-button.ts` (new, with spec), `planner-map.ts`, `route-planner.ts`.

**Produces:** `<app-locate-button (found)="…">` with `Place`; `PlannerMapHandle.here(place: Place): void` draws the dot. One `getCurrentPosition` with `enableHighAccuracy: true`, `timeout: 10_000`, `maximumAge: 60_000`.

- [ ] Tests: centred between the boxes at zoom 14 at least, with the dot; refused: "Il browser non permette di leggere la posizione."; not found or too late: "Posizione non trovata. Riprova."; a second press while it is looking asks nothing; no button where the browser has no geolocation; no request to the server.
- [ ] Fail, implement, pass, commit. Checks as in Task 4, pull request to `staging`.

## Pull request 3: the production stack (a private repository)

### Task 7: the permission

**Files:** the security headers of the reverse proxy.

- [ ] For Zonedose: `Permissions-Policy: camera=(), microphone=(), geolocation=(self)`, with a comment saying why.
- [ ] Checks of that repository, pull request. After the deploy: the headers of the site (`curl -sI`) have `geolocation=(self)`.
