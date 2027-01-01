# Planned routes — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A person imports the GPX of a tour planned on Komoot and sees it on a map, with its elevation profile and their own segments it covers.

**Architecture:** The geometric part of `SegmentMatcher` is separated from the measuring of a pass and also accepts a line without times. A new Orchard module, `Zonedose.Routes`, reads the GPX, keeps the routes in one table with RLS, and works out the segments covered at each reading. Two Angular pages use its API.

**Tech Stack:** Orchard Core 3 / .NET 10, Npgsql, PostgreSQL with PostGIS and RLS, xUnit v3, Bruno, Angular, Tailwind CSS, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-24-planned-routes-design.md`

**Delivery:** one task is one pull request, on its own branch, opened when the one before is merged. Tasks 1 and 2 went to `main`, then to `staging`. From Task 3 on (owner, 2026-12-24) each goes to `staging`, from the updated `origin/staging`, then a second pull request brings `staging` into `main`.

## Global Constraints

- Only confirmed segments of the route's sport are compared; a segment covered in part is not listed.
- Distance allowed from the line: `PlannedToleranceMeters` of `SegmentSports.Rules` (at first `ToleranceMeters`, changed after the first real route). Length tolerance: 10% for planned routes, still 5% for activities. `RulesVersion` stays 2.
- The segments covered are never stored.
- GPX: at most 5 MB and 50,000 points, at least 2 distinct points; DTDs and external references refused. The file and its times are not kept.
- Sports of a route: `cycling`, `cross_country_skiing`, `hiking`, `other`; `other` has no segments.
- Names: 1 to 100 characters, trimmed.
- RLS on `user_id`; every insert takes the `AccountLock` first; rows are deleted with the account.
- Positions, route names and file contents never go in the logs.
- No request to Komoot, no new dependency, no real GPX file in the repository.
- Every endpoint has a Bruno request.
- UI in Italian, "Notte e corallo": no white text on coral, no colours by sport, no ellipsis, no horizontal scroll at 375 px.
- Code, comments, commits and docs in English.

## Review Focus

1. A long straight road drawn by the planner with two points kilometres apart: the segment on it is still found (Task 1).
2. A GPX whose elevation is missing at some points only: it is imported, gain and loss come from the points that have it (Task 2).
3. A name or a file with a NUL character, or a coordinate written as `NaN`: 422, never a 500 from the database (Task 2).
4. The sport changed after the import: the segments listed are those of the new sport (Task 3).
5. The same file chosen twice in a row after an error: the import form starts again (Task 4).

---

**RUN(<Class>)**, from the repository root with the development database up and `set -a; . ./.env; set +a` done:

```bash
docker run --rm --network zonedose-dev_default -v "$PWD":/src -w /src -e "ZONEDOSE_TEST_DB_CONNECTION=Host=db;Database=zonedose_dev;Username=zonedose_dev_migrator;Password=$ZONEDOSE_MIGRATOR_PASSWORD" -e "ZONEDOSE_TEST_DB_APP_CONNECTION=Host=db;Database=zonedose_dev;Username=zonedose_dev_app;Password=$ZONEDOSE_APP_PASSWORD" mcr.microsoft.com/dotnet/sdk:10.0 sh -c "dotnet test --solution Zonedose.slnx -- --filter-class Zonedose.Web.Tests.<Class>"
```

**RUN(all)** drops the filter and puts `dotnet format Zonedose.slnx --verify-no-changes &&` first.

**RUN(web)**, from `frontend/`: `npm run lint && npm run format:check && npm test -- --watch=false && npm run build`

### Task 1: Where a line covers a segment

Branch `feature/routes-segment-matcher`. No change in behaviour for activities.

**Files** (in `src/Modules/Zonedose.Garmin/`):
- Modify: `Segments/SegmentMatcher.cs`, `Segments/SegmentSports.cs`, `Tracks/TrackDistance.cs`
- Test: `tests/Zonedose.Web.Tests/SegmentMatcherTests.cs` (additions only)

**Interfaces:**
- Produces:
  - `record CoveredStretch(double FromMeters, double ToMeters, int FromPoint, int ToPoint)`: distances along the path; the points are the last one at or before the start and the first one at or after the end.
  - `SegmentMatcher.Covered(SegmentLine path, SegmentLine line, double toleranceMeters, double lengthTolerance) -> IReadOnlyList<CoveredStretch>`, in the order covered, never overlapping.
  - `SegmentSports.PlannedLengthTolerance = 0.10`
  - `TrackDistance.Along(double[] latitudes, double[] longitudes) -> double[]`, which `Along(StoredTrack)` now uses as its fallback.

- [ ] **Step 1: Write the failing tests.** `Planned(corners)` builds a `SegmentLine` with a point at the corners only. `Covered(path, line)` calls the matcher with 25 m and `PlannedLengthTolerance`. `North` is the existing 1000 m segment.

```csharp
[Fact] public void A_planned_line_covers_the_segment_on_it()
{
    // Two points 3 km apart: planners draw straight roads like this
    var found = Assert.Single(Covered(Planned((0, -1000), (0, 2000)), North));
    Assert.Equal(1000, found.FromMeters, 15.0);
    Assert.Equal(2000, found.ToMeters, 15.0);
    Assert.Equal((0, 1), (found.FromPoint, found.ToPoint));
}
[Fact] public void The_other_direction_is_not_covered() => Assert.Empty(Covered(Planned((0, 2000), (0, -1000)), North));
[Fact] public void A_parallel_road_is_not_covered() => Assert.Empty(Covered(Planned((40, -1000), (40, 2000)), North));
[Fact] public void A_segment_covered_in_part_is_not_listed() => Assert.Empty(Covered(Planned((0, 300), (0, 2000)), North));
[Fact] public void Two_laps_cover_it_twice() =>
    Assert.Equal(2, Covered(Planned((0, -100), (0, 1100), (300, 1100), (300, -100), (0, -100), (0, 1100)), North).Count);
[Fact] public void A_path_of_one_point_covers_nothing() => Assert.Empty(Covered(Planned((0, 0)), North));
```

Add `A_line_drawn_shorter_than_the_recording_is_covered`: a segment line zigzagging 7% longer than the straight road and never more than 20 m from it is found with 0.10 and not with `SegmentSports.LengthTolerance`.

- [ ] **Step 2: RUN(SegmentMatcherTests).** Expected: compile error, `Covered` is missing.
- [ ] **Step 3: Implement.** Move the body of `Passes` up to the choice of `(from, to)` into a private `Find(Point[] path, double[] along, SegmentLine line, double tolerance, double lengthTolerance) -> List<(Position From, Position To)>`. `Passes` calls it with `SegmentSports.LengthTolerance` and measures each pair; `Covered` turns each pair into a `CoveredStretch`. The projection stays centred on the segment's start.
- [ ] **Step 4: RUN(all).** Expected: all pass, with no existing test modified.
- [ ] **Step 5: Commit** `feat: find the segments covered by a line without times`, open the pull request.

### Task 2: The routes module: import, list, delete

Branch `feature/routes-module`.

**Files:**
- Create in `src/Modules/Zonedose.Routes/`: `Zonedose.Routes.csproj` (references `Zonedose.Accounts` and `Zonedose.Garmin`), `Manifest.cs` (depends on both), `Startup.cs`, `GpxReader.cs`, `RouteSports.cs`, `RouteTable.cs`, `RouteMigrations.cs`, `RouteStore.cs`, `RouteCleanup.cs`, `Controllers/RoutesController.cs`
- Create: `bruno/routes/{folder,list-routes,import-route,get-route,update-route,delete-route}.yml`
- Modify: `Zonedose.slnx`, `Dockerfile` (project file before the restore), `docker-compose.yml` (its `bin` and `obj` volumes, as for Garmin), `src/Zonedose.Web/Zonedose.Web.csproj`, `src/Modules/Zonedose.Platform/Recipes/zonedose.recipe.json`, `tests/Zonedose.Web.Tests/BrunoCollectionTests.cs` (the module's assembly)
- Test: `tests/Zonedose.Web.Tests/GpxReaderTests.cs`, `tests/Zonedose.Web.Tests/RoutesTests.cs`

**Interfaces:**
- Consumes: `TrackDistance.Along`, `SegmentLine`, `SegmentGeometry.Climb`, `AccountLock.HoldAsync`, `ApiControllerBase.RequireAsync`.
- Produces:
  - `record ImportedGpx(string? Name, SegmentLine Line)`; `GpxReader.Read(string text) -> ImportedGpx`, throws `InvalidGpxException`; `GpxReader.MaxBytes = 5 * 1024 * 1024`, `GpxReader.MaxPoints = 50_000`
  - `RouteSports.All`: `[.. SegmentSports.All, "other"]`
  - `record StoredRoute(long Id, string Name, string Sport, double LengthMeters, double? GainMeters, double? LossMeters, DateTimeOffset ImportedAt)`
  - `RouteStore`: `AddAsync(userId, name, sport, SegmentLine line, double? gain, double? loss, DateTimeOffset now, ct) -> long`; `ListAsync(userId, ct) -> IReadOnlyList<StoredRoute>`; `GetAsync(userId, id, ct) -> (StoredRoute Route, SegmentLine Line)?`; `UpdateAsync(userId, id, string? name, string? sport, ct) -> bool`; `RemoveAsync(userId, id, ct) -> bool`; `DeleteAllAsync(NpgsqlConnection conn, string userId, ct)` for the cleanup
  - JSON of a route: `id`, `name`, `sport`, `length_m`, `gain_m`, `loss_m`, `imported_at`; `GET /api/routes/{id}` adds `coordinates` ([longitude, latitude]), `distance_m`, `altitude_m`

- [ ] **Step 1: Write the failing reader tests** on GPX text built in the test:
  - a track in two `trkseg` and a second `trk`: points joined in order, `Line.DistancesMeters[0] == 0`, name from the first `trk`, else from `metadata`
  - only an `rte`: its points; both GPX 1.0 and 1.1 namespaces are read
  - no `ele` anywhere: altitudes all null; `ele` at some points only: null at the others, `Climb` not null
  - under culture `it-IT`, `lat="45.5"` reads 45.5
  - `InvalidGpxException` for: empty text, text that is not XML, XML without points, one point, two equal points, `lat="91"`, `lon="NaN"`, a missing `lat`, a DOCTYPE, 50,001 points
- [ ] **Step 2: RUN(GpxReaderTests).** Expected: compile error.
- [ ] **Step 3: Implement the reader** with `XmlReader` over the string (`DtdProcessing.Prohibit`, `XmlResolver = null`), matching elements by local name. An altitude that is not a finite number counts as missing. The exception's message says what is wrong and never quotes the file.
- [ ] **Step 4: RUN(GpxReaderTests).** Expected: pass.
- [ ] **Step 5: Write the failing API tests**, using `orchard.ActiveUserAsync()`:
  - `POST` then list and get: 201 with `Location`, name of the file when none is given, `Percorso` when the file has none either, a name over 100 characters in the file cut to 100; newest first in the list; the list has no `coordinates`
  - 422: no `gpx`, invalid GPX, sport missing or unknown, blank name, 101 characters, a name containing `\u0000`; `PATCH` without name and sport. 413: a `gpx` of 5 MB + 1 byte. Nothing is stored in any of them
  - `PATCH` changes name and sport, `DELETE` answers 204, then 404
  - another person's route: 404 to `GET`, `PATCH` and `DELETE`, and unchanged afterwards
  - 401 signed out, 403 pending
  - as the app role without `zonedose.user_id` set, the table shows no rows
  - deleting the account empties its rows and leaves another person's; disabling it keeps them; an import for an account deleted meanwhile answers 401
  - with `LogCapture`, neither the name nor a coordinate of a refused or accepted route is in the logs
- [ ] **Step 6: RUN(RoutesTests).** Expected: fail with 404 on `/api/routes`.
- [ ] **Step 7: Implement.** Table `zonedose_routes`, with the tenant's prefix:

```sql
route_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
user_id text NOT NULL, name text NOT NULL, sport text NOT NULL,
line geometry(LineString, 4326) NOT NULL,
altitudes_m double precision[] NOT NULL, distances_m double precision[] NOT NULL,
length_m double precision NOT NULL, gain_m double precision, loss_m double precision,
imported_at timestamptz NOT NULL
```

  with an index on `(user_id, imported_at DESC)` and the RLS policy of `ProfilePhotoMigrations`. Store and cleanup follow `ProfilePhotoStore` and `ProfilePhotoCleanup`. `POST` takes `{ gpx, sport, name? }`; the 5 MB are the UTF-8 bytes of `gpx`. A name with a control character is refused; those in a file's name are removed.
- [ ] **Step 8: Add the Bruno requests**, with the answers and errors in their `docs`, on a small synthetic GPX.
- [ ] **Step 9: RUN(all)**, then `docker build -t zonedose:dev .` and `docker compose up -d --force-recreate migrate web`. Expected: tests pass, the image builds, the migrate log lists `Zonedose.Routes` among the enabled features with no pending migration.
- [ ] **Step 10: Commit** `feat: planned routes module with GPX import`, open the pull request.

### Task 3: The segments on a route

Branch `feature/routes-segments`.

**Files:**
- Create: `src/Modules/Zonedose.Routes/RouteSegments.cs`
- Modify: `src/Modules/Zonedose.Routes/Startup.cs`, `src/Modules/Zonedose.Routes/Controllers/RoutesController.cs`, `bruno/routes/get-route.yml`
- Test: `tests/Zonedose.Web.Tests/RouteSegmentsTests.cs`

**Interfaces:**
- Consumes: `SegmentMatcher.Covered`, `SegmentSports.PlannedLengthTolerance`, `GarminSegmentStore.ListAsync(userId, sport, ct)` (confirmed only) and `ShapesAsync(userId, sport, ct)` (also proposals: keep the ids of the first).
- Produces:
  - `RouteSegments.FindAsync(string userId, string sport, SegmentLine line, CancellationToken ct) -> IReadOnlyList<(StoredSegment Segment, CoveredStretch Stretch)>`, ordered by `FromMeters`; empty for `other` without a query
  - in `GET /api/routes/{id}`, `segments`: `id`, `name`, `kind`, `length_m`, `average_grade`, `passes`, `best_s`, `from_m`, `to_m`, `from`, `to` (positions in `coordinates`)

- [ ] **Step 1: Write the failing tests.** Segments are created through the API from synthetic rides, as in `GarminSegmentsTests`:
  - a route over two segments lists both in the order met, with `best_s` and `passes` equal to those of `GET /api/garmin/segments/{id}`
  - a route in the other direction: `segments` is empty
  - a proposed segment on the route is not listed
  - another person's segment on the same road is not listed
  - `PATCH` of the sport to `hiking`, then to `other`: empty; back to `cycling`: listed again
  - a segment deleted after the import is no longer listed
- [ ] **Step 2: RUN(RouteSegmentsTests).** Expected: fail, no `segments` in the answer.
- [ ] **Step 3: Implement** the service and add `segments` to the answer.
- [ ] **Step 4: RUN(all).** Expected: pass.
- [ ] **Step 5: Commit** `feat: segments covered by a planned route`, open the pull request.

### Task 4: The routes page and the import

Branch `feature/routes-page`.

**Files:**
- Create in `frontend/src/app/features/routes/`: `routes.service.ts`, `routes.format.ts`, `routes.ts`, `routes.html`, `route-import.ts`, each with its `.spec.ts`; `frontend/src/testing/routes.ts` (synthetic data)
- Modify: `frontend/src/app/app.routes.ts` (`routes`, title `Percorsi · Zonedose`), `frontend/src/app/features/shell/shell.ts` ("Percorsi" after "Segmenti") and its spec

**Interfaces:**
- Produces:
  - `type RouteSport = SegmentSport | 'other'`; `interface PlannedRoute` and `interface PlannedRouteDetail extends PlannedRoute`, with the JSON names of Tasks 2 and 3; `interface RouteSegment`
  - `RoutesService`: `list()`, `get(id): Promise<PlannedRouteDetail | null>`, `import({ gpx, sport, name? }): Promise<PlannedRouteDetail>`, `update(id, { name?, sport? }): Promise<PlannedRoute>`, `delete(id)` (one already gone is fine)
  - `ROUTE_SPORT_LABELS` (those of the segments, and `other: 'Altro'`); `describeRouteError(error, action)`
  - `RouteImport`, selector `app-route-import`, output `imported: PlannedRouteDetail`

- [ ] **Step 1: Write the failing tests:**
  - the list shows name, sport, distance and gain, and links to `/routes/{id}`
  - with no routes, the page explains how to export from Komoot: open the planned tour, download the GPX file, import it here; the region where it starts must be unlocked
  - the import sends the text of the chosen file and the sport; the name is sent only if typed; on success the page goes to `/routes/{id}`
  - the button stays disabled without a file or a sport, and while sending
  - a file over 5 MB is refused in the page, with no request
  - 422 and 413 show a message about the file; choosing the same file again clears it and allows another try (the input's value is emptied after each choice)
  - the menu has "Percorsi" linking to `/routes`
- [ ] **Step 2: `npm test -- --watch=false`.** Expected: the new tests fail.
- [ ] **Step 3: Implement**, with `PageHeader`, `Card`, `ChipGroup` and `ui-classes`; the list has the look of the segments list.
- [ ] **Step 4: RUN(web).** Expected: pass.
- [ ] **Step 5: Check in the browser** at desktop width and 375 px, with a synthetic GPX and a route name of 100 characters without spaces: no horizontal scroll, no cut text, keyboard use of the form.
- [ ] **Step 6: Commit** `feat: planned routes page with GPX import`, open the pull request with a screenshot of synthetic data.

### Task 5: The page of a route

Branch `feature/route-page`. Name and sport are changed in one form, "Modifica".

**Files:**
- Create in `frontend/src/app/features/routes/`: `route-detail.ts`, `route-detail.html`, `route-detail.spec.ts`
- Modify: `frontend/src/app/app.routes.ts` (`routes/:id`, title `Percorso · Zonedose`), `docs/orchard-migration-plan.md` (one line: planned routes, linking the design), `CLAUDE.md` (the module, in one line)

**Interfaces:**
- Consumes: `RoutesService`, `TrackMap` (`coordinates`, `highlight`, `position`), `ElevationProfileView` (`track`, `selectable`, `selected`, `pointer`), `FigureList`, `Confirm`. The profile reads a `GarminTrack`: build one without times, as `SegmentDetailPage.track` does.

- [ ] **Step 1: Write the failing tests**, with `TrackMapRenderer` faked as in `segment-detail.spec.ts`:
  - heading, figures, and the segments in the given order with the kilometre where each starts, length, grade, best time and passes; the name links to `/segments/{id}`
  - pressing a segment's "Mostra sul percorso" passes `{ from, to }` to map and profile and sets `aria-pressed`; pressing again removes it
  - a segment with no pass says "Nessun passaggio"
  - no segments: "Nessuno dei tuoi segmenti è su questo percorso."; sport `other`: "Per questo sport non ci sono segmenti."
  - no altitudes: the profile is not shown, the map is
  - rename; change of sport, after which the route is read again; delete after the confirmation, then `/routes`
  - an unknown id: "Percorso non trovato"; an answer for an older id is dropped
- [ ] **Step 2: `npm test -- --watch=false`.** Expected: the new tests fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: RUN(web)**, then check in the browser at desktop width and 375 px, with a synthetic route over a synthetic segment. Expected: pass, map and profile highlight the same stretch.
- [ ] **Step 5: Commit** `feat: planned route page with its segments`, open the pull request with a screenshot of synthetic data.

After the merge, the owner imports real Komoot files on the site. The 10% (`PlannedLengthTolerance`) is confirmed or changed in a `fix:` pull request of its own.
