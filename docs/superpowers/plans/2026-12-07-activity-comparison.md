# Comparison of two activities — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** compare any two of the signed-in user's activities side by side, with
suggestions of similar activities (same route first) from the activity page.

**Architecture:** the backend adds one read-only endpoint,
`GET /api/garmin/activities/{id}/similar`, a PostGIS query under RLS. The
frontend computes every figure of the comparison in the browser from the
existing detail and track endpoints, in pure functions next to `format.ts`.

**Tech Stack:** Orchard Core 3 on .NET 10, Npgsql and PostGIS, xUnit against
the database; Angular 22 (standalone components, signals), Tailwind 4, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-07-activity-comparison-design.md`

## Global Constraints

- Code, comments, docs, commits and PR descriptions in English; interface text in Italian.
- Commit prefixes `feat:`, `fix:`, `docs:`, `test:`; trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Branch `feature/activity-comparison` (PR 1), then one new branch per PR from `origin/staging`; PRs go to `staging`.
- Every query of user data sets `zonedose.user_id` (`RowSecurity.SetUserAsync`) and filters by `user_id`.
- Every new endpoint has a Bruno request (`BrunoCollectionTests`).
- Tests use `FakeGarmin`, synthetic data only; Vitest never calls the backend (HttpTestingController).
- No new packages.
- Same route: start within **200 m**, end within **200 m**, Hausdorff distance between the simplified tracks under **150 m**; constants in one place.
- `similar`: `limit` default **20**, at most **50**, else 422.
- `a` is the more recent activity, deltas are `a − b`; "equal" means within **2 %**.
- Backend tests: SDK container command from `CLAUDE.md`; style: `dotnet format Zonedose.slnx --verify-no-changes`.
- Frontend checks: `npm run lint`, `npm run format:check`, `npm test -- --watch=false`, `npm run build` (in `node:26-alpine`).

## Review Focus

1. `/activities/compare` opened with the route `activities/:id` declared first → "compare" read as an id. The compare route must be declared before `activities/:id` (Task 5 test).
2. The same id as `a` and `b`, or a non-numeric id → the page says "Scegli due attività diverse" or "Attività non trovata", never a blank page (Task 5 tests).
3. An activity with no heart rate, no power or no track → "—" and a grey delta, never `NaN` (Task 3 tests).
4. A reference activity with no distance (null or 0) → `similar` orders by recency, no division by zero (Task 1 test).
5. One track answering 404 while the other loads → the page still shows the summary sections (Task 5 test).

---

## Pull request 1: similar activities (backend)

### Task 1: `GET /api/garmin/activities/{id}/similar`

**Files:**
- Modify: `src/Modules/Zonedose.Garmin/Activities/GarminActivityStore.cs` (new method and record)
- Modify: `src/Modules/Zonedose.Garmin/Controllers/GarminActivitiesController.cs` (endpoint, summary comment, out record)
- Create: `tests/Zonedose.Web.Tests/GarminSimilarTests.cs`
- Modify: `tests/Zonedose.Web.Tests/FakeGarmin.cs` (a track builder with a chosen origin)
- Create: `bruno/garmin/list-similar.yml` (seq 10)
- Modify: `docs/orchard-migration-plan.md` (phase 5 step 11 and the agreed order of the next steps: comparison, visibility with a decision record on GDPR article 9 and Garmin's terms, shared segments, personal segments), `README.md` status line if it lists endpoints

**Interfaces:**
- Produces (store): `public sealed record SimilarActivity(StoredActivity Activity, bool SameRoute);`
  `Task<IReadOnlyList<SimilarActivity>?> SimilarAsync(string userId, long activityId, string[] types, int limit, CancellationToken ct)`
  — null when the reference is not the user's; `types` are the Garmin type keys of the reference's sport (`""` for null), computed by the controller like `List` does.
- Produces (API): `GarminSimilarOut` = every `GarminActivityOut` field plus `[JsonPropertyName("same_route")] bool SameRoute`. Ordered: `same_route` first, then `abs(distance − ref) / ref` ascending (null distances last; when the reference distance is null or 0, by recency only), then `start_time` descending. The reference itself is excluded.
- Produces (fake): `FakeActivity WithTrack(int count, double lat, double lon, double step = 0.0001)` — the existing `WithTrack(count)` calls it with 45.07, 7.68.

- [ ] **Step 1: Write the failing tests** in `GarminSimilarTests.cs` (same helpers as `GarminTrackTests`):
  - `Same_route_comes_first_and_a_different_route_of_similar_distance_is_not_marked`: reference `WithTrack(40)`; `sameRoute` = an older run, same origin, `WithTrack(40)`; `elsewhere` = a run with `Distance` equal to the reference's, `WithTrack(40, 45.50, 9.20)`. Assert order `[sameRoute, elsewhere]`, `same_route` true then false.
  - `Only_the_same_sport_is_suggested`: a `"road_biking"` activity is absent from a run's suggestions.
  - `Closer_distance_ranks_higher_without_tracks`: reference indoor 10 000 m, others 9 800 m and 15 000 m, the 15 000 m one more recent; assert 9 800 first, all `same_route` false.
  - `A_reference_without_distance_orders_by_recency`: reference `Distance = 0`; assert newest first.
  - `Someone_else_s_activities_are_never_suggested_and_their_reference_is_not_found`: bob's same-route run absent from alice's list; alice asking for bob's id gets 404; a pending user gets 403.
  - `The_limit_is_checked`: `limit=0` and `limit=51` → 422; `limit=1` → one item.

- [ ] **Step 2: Run them to verify they fail** (404 on the new route).
  Run: the SDK container command with `dotnet test --solution Zonedose.slnx --filter GarminSimilarTests`
  Expected: FAIL.

- [ ] **Step 3: Implement `SimilarAsync`** in one SQL statement inside the RLS transaction: the reference row (with its track if any) joined to candidates of the same user and `coalesce(type_key,'') = ANY(types)`, `activity_id <> ref`; `same_route` computed only for candidates whose track `&&` the reference track (GiST index), from `ST_StartPoint`/`ST_EndPoint` distances and `ST_HausdorffDistance` on `ST_Simplify`-ed tracks, in metres (geography, or a projection: your choice). Thresholds as `const double` fields `SameRouteEndsMeters = 200`, `SameRouteHausdorffMeters = 150`.

- [ ] **Step 4: Implement the endpoint** `[HttpGet("activities/{activityId:long}/similar")]` with `[FromQuery] int? limit`: `RequireAsync(admin: false)`, limit check (`DefaultSimilarLimit = 20`, `MaxSimilarLimit = 50`), the reference's sport from `GetAsync` (404 if null) and its type keys from `TypeCountsAsync` as in `List`, then `SimilarAsync`. Add the endpoint to the class summary comment.

- [ ] **Step 5: Write the Bruno request** `bruno/garmin/list-similar.yml` on the model of `get-activity.yml`: path param `activity_id`, query `limit`, assertion `res.status neq 500`, docs naming the order and `same_route`, and saying it only suggests: any two activities can be compared.

- [ ] **Step 6: Run all backend tests and the style check.**
  Run: the SDK container command (all tests), then `dotnet format Zonedose.slnx --verify-no-changes`
  Expected: all pass (107+ tests), no format changes.

- [ ] **Step 7: Update the docs and commit.**

```bash
git add src tests bruno docs README.md
git commit -m "feat: suggest activities similar to one, same route first"
```

Then push and open PR 1 to `staging` (with the design doc and this plan, already committed on the branch).

---

## Pull request 2: comparison page (frontend)

New branch from `origin/staging` after PR 1 is merged.

### Task 2: service method

**Files:**
- Modify: `frontend/src/app/features/garmin/garmin.service.ts`
- Test: `frontend/src/app/features/garmin/garmin.service.spec.ts` (create if absent)

**Interfaces:**
- Produces: `export interface GarminSimilarActivity extends GarminActivity { same_route: boolean }`;
  `similar(activityId: number, limit = 20): Promise<GarminSimilarActivity[]>` (empty array on 404).

- [ ] **Step 1: Failing test** `similar asks /api/garmin/activities/7/similar?limit=20 and returns the list; [] on 404`.
- [ ] **Step 2: Run it, expect FAIL.** `npm test -- --watch=false`
- [ ] **Step 3: Implement** on the model of `activity()`.
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** `feat: similar activities in the Garmin service`.

### Task 3: comparison figures (pure functions)

**Files:**
- Create: `frontend/src/app/features/activities/compare.ts`
- Test: `frontend/src/app/features/activities/compare.spec.ts`

**Interfaces:**
- Consumes: `GarminActivityDetail`, `GarminTrack`, `Sport` (service); `zones`, `usesPace`, `formatDuration`, `formatNumber`, `formatSpeed`, `formatPaceFromSpeed` (format.ts).
- Produces:
  - `type Tone = 'better' | 'worse' | 'neutral'`
  - `interface CompareRow { key: string; label: string; a: string; b: string; delta: string; tone: Tone }`
  - `interface CompareSide { detail: GarminActivityDetail; track: GarminTrack | null }`
  - `orderPair<T extends { id: number; start_time: string }>(x: T, y: T): [T, T]` — newer first
  - `compareQuery(x, y): { a: number; b: number }` — from `orderPair`
  - `summaryRows(a: CompareSide, b: CompareSide): CompareRow[]` — durations, distance, elevation gain and loss, calories, Training Effect, load
  - `rangeRows(a: CompareSide, b: CompareSide): CompareRow[]` — keys `hr_min|hr_avg|hr_max`, `speed_avg|speed_max` (or `pace_avg|pace_max`), `power_avg|power_np|power_max`, `cadence_min|cadence_avg|cadence_max`, `alt_min|alt_max`; average and maximum from the detail when present, else the track; minimum from the track; no speed or pace minimum
  - `zoneRows(a: (number|null)[] | null, b: (number|null)[] | null): { zone: number; a: number; b: number; delta: number }[] | null`
  - `curveRows(a, b: { seconds: number; watts: number | null }[]): { seconds: number; a: number|null; b: number|null; delta: number|null; tone: Tone }[]`
  - `tone(key: string, a: number | null, b: number | null, ctx: { sameSport: boolean; similarDistance: boolean; effortNotWorse: boolean }): Tone`

- [ ] **Step 1: Failing tests:**
  - `orderPair puts the newer first whatever the argument order`.
  - `tone`: duration lower with `similarDistance` → better; with distances 10 % apart → neutral; `speed_avg` higher → better; `pace_avg` lower (faster) → better; `power_np` higher → better; `hr_avg` lower with `effortNotWorse` true → better, false → neutral; `distance`, `elevation_gain`, `cadence_avg`, `alt_max` → neutral; any key with `sameSport` false → neutral; a null side → neutral.
  - `effort`: both with power → compares average power; one without power → compares speed; within 2 % counts as not worse.
  - `rangeRows` with `track: null` on one side → its minimums are "—", deltas "—", tone neutral, no "NaN" in any string.
  - `rangeRows` has no `speed_min` or `pace_min` row.
  - `zoneRows` gives a per-zone delta `a − b`; null when both sides are null.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.** `effortNotWorse` and `similarDistance` are computed inside `summaryRows`/`rangeRows` from the two sides (2 % relative difference); track statistics skip nulls and use the full arrays, not the sampled ones.
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** `feat: figures for comparing two activities`.

### Task 4: two lines on one chart

**Files:**
- Modify: `frontend/src/app/features/activities/line-chart.ts`, `format.ts` (if `linePath` needs an x range)
- Test: `frontend/src/app/features/activities/line-chart.spec.ts` (create if absent)

**Interfaces:**
- Produces: `LineChart` gains `readonly second = input<{ axis: Axis; series: Series; label: string } | null>(null)` and `readonly firstLabel = input<string | null>(null)`. With `second`, the x range is the union of both axes, the y range the union of both series, the second line drawn in a second colour, and a legend with both labels. Without it, the chart renders exactly as today.
- Produces: `overlayCharts(a: CompareSide, b: CompareSide): { key: string; a: { axis: Axis; series: Series }; b: { axis: Axis; series: Series } | null }[]` in `compare.ts` — from `trackCharts` of each; both axes by distance only when both tracks have distance, otherwise both by time.

- [ ] **Step 1: Failing tests:** `linePath with an x range wider than the series leaves room on the right`; `overlayCharts uses time for both when one track lacks distance`; `overlayCharts keeps a series present on one side only`.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run all frontend tests, expect PASS** (the detail page's charts unchanged).
- [ ] **Step 5: Commit** `feat: a second line on activity charts`.

### Task 5: comparison page

**Files:**
- Create: `frontend/src/app/features/activities/activity-compare.ts`, `activity-compare.html`
- Modify: `frontend/src/app/app.routes.ts` (route `activities/compare`, title `Confronto · Zonedose`, **declared before** `activities/:id`)
- Test: `frontend/src/app/features/activities/activity-compare.spec.ts`

**Interfaces:**
- Consumes: `GarminService.activity`, `GarminService.track`; Task 3 functions; Task 4 `LineChart` inputs.
- Produces: component `ActivityCompare` with query inputs `a` and `b` (strings).

- [ ] **Step 1: Failing tests** (RouterTestingHarness, HttpTestingController, as in `activities.spec.ts`):
  - `/activities/compare?a=2&b=1` requests both details and both tracks and shows both names and a "Riepilogo" section.
  - the route is not taken by `activities/:id` (the compare component renders).
  - `a=1&b=1` → "Scegli due attività diverse", no requests.
  - `a=x` or a detail 404 → "Attività non trovata".
  - one track 404 → "Riepilogo" and "Tempo nelle zone" still shown, no charts section.
  - different sports → the note "Sport diversi: i valori non sono colorati" and no green or red class.
  - the "Scambia" link points to `?a=1&b=2`.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement** the sections of the spec in order (Riepilogo, Valori minimi medi massimi, Tempo nelle zone, Curva di potenza, Grafici), each shown only when it has a row; delta classes `text-emerald-700` (better), `text-rose-700` (worse), `text-slate-500` (neutral); stale answers dropped like the detail page.
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** `feat: comparison page for two activities`.

### Task 6: "Confronta con…" on the activity page

**Files:**
- Create: `frontend/src/app/features/activities/compare-picker.ts`
- Modify: `frontend/src/app/features/activities/activity-detail.ts`, `.html`
- Test: `frontend/src/app/features/activities/compare-picker.spec.ts`

**Interfaces:**
- Consumes: `GarminService.similar`, `GarminService.activities(limit, undefined, { q, sport })`, `GarminService.sports()`, `compareQuery`.
- Produces: component `ComparePicker` with `readonly activity = input.required<GarminActivity>()`; opened by a "Confronta con…" button on the detail page.

- [ ] **Step 1: Failing tests:**
  - opening the panel asks `similar`, shows the suggestions with a "stesso percorso" badge on `same_route`.
  - typing in the search (after `SEARCH_DELAY_MS`) asks `/api/garmin/activities?q=…` and lists the results instead of the suggestions; choosing a sport chip adds `sport=`, including a sport other than the activity's.
  - choosing an older activity links to `/activities/compare?a=<this>&b=<chosen>`; choosing a newer one to `?a=<chosen>&b=<this>`.
  - the activity itself is never listed.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run all frontend checks** (lint, format, tests, build), expect PASS.
- [ ] **Step 5: Commit** `feat: compare an activity with a suggested or searched one`, push, open PR 2.

---

## Pull request 3: pick two from the list (frontend)

New branch from `origin/staging` after PR 2 is merged.

### Task 7: ticks in the list and compare mode

**Files:**
- Modify: `frontend/src/app/features/activities/activities.ts`, `.html`, `compare-picker.ts`
- Test: `frontend/src/app/features/activities/activities.spec.ts`, `compare-picker.spec.ts`

**Interfaces:**
- Consumes: `compareQuery`.
- Produces: list query param `compare=<id>`; the picker's link "Scegli un'altra attività" to `/activities?compare=<id>`.

- [ ] **Step 1: Failing tests:**
  - ticking two rows shows "Confronta", linking via `compareQuery`; one or three ticks → no button (a third tick is refused).
  - ticks survive a filter change and "carica altri".
  - `/activities?compare=5` shows activity 5 fixed at the top ("Confronta con: …") and one tick opens the comparison; removing it returns to the normal list.
  - the picker shows the link to `/activities?compare=<id>`.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement** (ticks in a signal holding the activities, not in the address; the fixed activity loaded with `GarminService.activity`).
- [ ] **Step 4: Run all frontend checks, expect PASS.**
- [ ] **Step 5: Commit** `feat: pick two activities from the list to compare`, update `frontend/README.md` status, push, open PR 3.
