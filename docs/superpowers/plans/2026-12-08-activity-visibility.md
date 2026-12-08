# Activity visibility Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each Garmin activity gets a private/public flag, each person an explicit sharing consent, and one tested function decides what others would see; no page shows other people's activities yet.

**Architecture:** A `visibility` and a `visibility_chosen_at` column on the activities table, a new RLS table for each person's consent, endpoints under `/api/garmin/sharing` and `PATCH /api/garmin/activities/{id}`, and a pure `SharedActivity.From(...)` that strips health data and the 200 m privacy zone. The frontend adds a sharing section on `/garmin`, a switch on the activity page and a lock in the list.

**Tech Stack:** Orchard Core 3 / .NET 10, Npgsql, PostgreSQL with PostGIS and RLS, xUnit v3; Angular 22 with signals, Vitest, Tailwind.

**Spec:** `docs/superpowers/specs/2026-12-08-activity-visibility-design.md`

## Global Constraints

- Visibility values: exactly `private` and `public`; the column defaults to `private`; existing rows become `private`.
- Default visibility for new activities after consent: `public`.
- Consent version now: `"1"`. A consent with another version counts as no consent.
- Effective visibility to others = `visibility = 'public'` AND `consented_at IS NOT NULL` AND `consent_version = '1'`.
- Privacy zone: 200 m along the track at each end.
- Others never see: average/max heart rate, heart-rate zones, `heart_rate` track array, calories, Training Effect (aerobic, anaerobic, label), training load, VO2 max, respiration, Body Battery, Training Stress Score, Intensity Factor, min/max elevation, start latitude/longitude.
- RLS policies are not changed; no query reads another user's rows.
- The sync never changes `visibility` or `visibility_chosen_at` of an existing row.
- Every new endpoint has a Bruno request (`BrunoCollectionTests`).
- Code, comments, docs, commits in English; UI copy in Italian.
- Two PRs to `staging`: PR 1 = Tasks 1–5 (backend, ADR, docs), PR 2 = Tasks 6–8 (frontend).

## Review Focus

1. An activity made private by hand, then renamed on Garmin and synced again: stays private, `visibility_chosen_at` kept (test in Task 1).
2. Consent withdrawn and given again: each activity's own choice comes back; "publish all" skips the ones chosen by hand (test in Task 3).
3. A track shorter than 400 m, or one without the distance array: no track shared, or the zone cut by geometry (tests in Task 4).
4. A consent stored with an older version: `GET /sharing` reports no consent and new activities sync as `private` (test in Task 2).
5. Saving the visibility switch fails: the switch goes back to the stored value and an error is shown (test in Task 7).

---

## PR 1 — backend

Backend test command (from the repository root, with `set -a; . ./.env; set +a` first and the dev database up):

```bash
docker run --rm --network zonedose-dev_default -v "$PWD":/src -w /src -e "ZONEDOSE_TEST_DB_CONNECTION=Host=db;Database=zonedose_dev;Username=zonedose_dev_migrator;Password=$ZONEDOSE_MIGRATOR_PASSWORD" -e "ZONEDOSE_TEST_DB_APP_CONNECTION=Host=db;Database=zonedose_dev;Username=zonedose_dev_app;Password=$ZONEDOSE_APP_PASSWORD" mcr.microsoft.com/dotnet/sdk:10.0 sh -c "dotnet test --solution Zonedose.slnx -- --filter-class Zonedose.Web.Tests.<Class>"
```

Called **RUN(<Class>)** below. The full run drops the `--filter-class` part and adds `dotnet format Zonedose.slnx --verify-no-changes &&` before `dotnet test`.

### Task 1: Visibility column, sync default, per-activity switch

**Files:**
- Modify: `src/Modules/Zonedose.Garmin/Activities/GarminActivityMigrations.cs` (add `UpdateFrom3Async`)
- Create: `src/Modules/Zonedose.Garmin/Sharing/GarminVisibility.cs`
- Create: `src/Modules/Zonedose.Garmin/Sharing/GarminSharingTable.cs`
- Create: `src/Modules/Zonedose.Garmin/Sharing/GarminSharingMigrations.cs`
- Modify: `src/Modules/Zonedose.Garmin/Startup.cs` (register the migration)
- Modify: `src/Modules/Zonedose.Garmin/Activities/GarminActivityStore.cs`
- Modify: `src/Modules/Zonedose.Garmin/Controllers/GarminActivitiesController.cs`
- Create: `bruno/garmin/set-visibility.yml` (seq 11)
- Test: `tests/Zonedose.Web.Tests/GarminVisibilityTests.cs`

The sharing table is created here (not in Task 2) because the sync's insert reads it.

**Interfaces:**
- Produces:
  - `public static class GarminVisibility { public const string Private = "private"; public const string Public = "public"; public static readonly string[] All = [Private, Public]; public const string ConsentVersion = "1"; }`
  - `GarminSharingTable.Name(ShellSettings)` → quoted `<prefix>_zonedose_garmin_sharing` (same shape as `GarminKeyTable`).
  - Table columns: `user_id text PRIMARY KEY, consented_at timestamptz, consent_version text, default_visibility text NOT NULL DEFAULT 'public' CHECK (default_visibility IN ('private','public')), updated_at timestamptz NOT NULL`; RLS policy `garmin_sharing_owner` like the others. `GarminSharingMigrations.CreateAsync` returns 1.
  - Activities: `UpdateFrom3Async` adds `visibility text NOT NULL DEFAULT 'private' CHECK (visibility IN ('private','public'))` and `visibility_chosen_at timestamptz`; returns 4.
  - `StoredActivity` gains a last parameter `string Visibility`. `Columns` gains `visibility` after `track_status = 'stored'`; `SimilarAsync` reads `same_route` at index 14 instead of 13.
  - `GarminActivityStore` constructor also keeps `_sharing = GarminSharingTable.Name(shellSettings)`.
  - `Task<bool> GarminActivityStore.SetVisibilityAsync(string userId, long activityId, string visibility, DateTimeOffset now, CancellationToken ct)`: sets `visibility` and `visibility_chosen_at = now`; false when no row.
  - `GarminActivityOut` gains `[property: JsonPropertyName("visibility")] string Visibility` (last); list, detail and similar all carry it.
  - `PATCH /api/garmin/activities/{activityId:long}` body `GarminVisibilityIn([property: JsonPropertyName("visibility")] string? Visibility)` → 200 with `GarminActivityOut`, 404 not the user's, 422 value not in `GarminVisibility.All`.

- [ ] **Step 1: Write the failing tests** in `GarminVisibilityTests` (same helpers as `GarminSimilarTests`: `ConnectedUserAsync`, `SyncedUserAsync`):
  - `New_activities_are_private_without_consent`: sync two activities; `GET /api/garmin/activities` → every `visibility == "private"`.
  - `New_activities_take_the_default_visibility_with_consent`: insert a sharing row for the user through the migrator connection (`consented_at = now(), consent_version = '1', default_visibility = 'public'`), sync → `"public"`; with `default_visibility = 'private'` → `"private"`. (Task 2 replaces the raw insert with `PUT /sharing` in its own tests; here the raw insert keeps Task 1 independent.)
  - `An_old_consent_version_syncs_activities_as_private`: sharing row with `consent_version = '0'`, sync → `"private"`.
  - `The_owner_switches_one_activity`: `PATCH` with `{visibility:"public"}` → 200 and body `visibility == "public"`; detail and list show it; `visibility_chosen_at` is not null (read via the migrator connection).
  - `A_choice_survives_a_resync_of_a_changed_activity`: PATCH to `public` without consent, rename the activity in `FakeGarmin`, `POST /sync` → still `"public"` and `visibility_chosen_at` unchanged.
  - `An_unknown_visibility_is_refused`: `"friends"`, `null`, missing body → 422.
  - `Someone_else_s_activity_cannot_be_switched`: Bob PATCHes Alice's id → 404; Alice's row still `"private"`; a pending user → 403.

- [ ] **Step 2: Run** RUN(GarminVisibilityTests). Expected: compile error or FAIL (no `visibility` property, no PATCH route).

- [ ] **Step 3: Implement** the migrations, `GarminVisibility`, the store changes and the PATCH action. In `UpsertAsync`'s `INSERT`, add `visibility` to the column list with the value

  ```sql
  coalesce((SELECT default_visibility FROM {_sharing}
            WHERE user_id = $1 AND consented_at IS NOT NULL AND consent_version = '1'), 'private')
  ```

  (the version as a parameter or interpolated from `GarminVisibility.ConsentVersion`); the `DO UPDATE SET` list stays without `visibility` and `visibility_chosen_at`. Update the controller's summary comment with the PATCH line.

- [ ] **Step 4: Write `bruno/garmin/set-visibility.yml`** (seq 11, `PATCH {{baseUrl}}/api/garmin/activities/:activity_id`, JSON body `{"visibility": "private"}`, `res.status neq 500`, docs: values, that it takes effect for others only with consent, 404/422/401/403).

- [ ] **Step 5: Run** RUN(GarminVisibilityTests), then RUN(GarminSimilarTests), RUN(GarminSyncTests), RUN(BrunoCollectionTests). Expected: PASS.

- [ ] **Step 6: Commit** `feat: activity visibility flag and per-activity switch`.

### Task 2: Consent endpoints

**Files:**
- Create: `src/Modules/Zonedose.Garmin/Sharing/GarminSharingStore.cs`
- Create: `src/Modules/Zonedose.Garmin/Controllers/GarminSharingController.cs`
- Modify: `src/Modules/Zonedose.Garmin/Startup.cs` (`AddSingleton<GarminSharingStore>()`)
- Create: `bruno/garmin/get-sharing.yml` (seq 12), `bruno/garmin/set-sharing.yml` (seq 13)
- Test: `tests/Zonedose.Web.Tests/GarminSharingTests.cs`

**Interfaces:**
- Consumes: `GarminVisibility`, `GarminSharingTable` (Task 1).
- Produces:
  - `public sealed record SharingSettings(DateTimeOffset? ConsentedAt, string DefaultVisibility)`; `ConsentedAt` is null without consent or with a version other than `GarminVisibility.ConsentVersion`. No row = `(null, "public")`.
  - `Task<SharingSettings> GarminSharingStore.GetAsync(string userId, CancellationToken ct)`
  - `Task<SharingSettings> GarminSharingStore.SetAsync(string userId, bool consent, string defaultVisibility, DateTimeOffset now, CancellationToken ct)`: upsert; consent true keeps an existing current-version `consented_at`, otherwise sets `now` and version `"1"`; consent false clears both.
  - `GET /api/garmin/sharing` → `GarminSharingOut([property: JsonPropertyName("consented_at")] DateTimeOffset? ConsentedAt, [property: JsonPropertyName("default_visibility")] string DefaultVisibility)`.
  - `PUT /api/garmin/sharing` body `GarminSharingIn(bool? Consent /* "consent" */, string? DefaultVisibility /* "default_visibility" */)` → 200 `GarminSharingOut`; 422 if either is missing or the visibility is unknown. Active users only (`RequireAsync(admin: false)`), like the other controllers. Time from the injected `TimeProvider`.

- [ ] **Step 1: Write the failing tests** in `GarminSharingTests`:
  - `Without_a_choice_there_is_no_consent_and_the_default_is_public`: GET → `consented_at == null`, `default_visibility == "public"`.
  - `Consent_is_given_kept_and_withdrawn`: PUT `{consent:true, default_visibility:"public"}` → `consented_at` = fixture clock time; advance `orchard.Clock`, PUT again with `"private"` → same `consented_at`, `default_visibility == "private"`; PUT `{consent:false,...}` → `consented_at == null`.
  - `An_old_consent_version_reads_as_no_consent`: set `consent_version = '0'` via the migrator connection → GET `consented_at == null`; PUT consent true → a new `consented_at`, version `'1'` in the row.
  - `A_consent_reaches_newly_synced_activities`: PUT consent true + `"public"`, sync → activities `"public"`.
  - `Incomplete_or_unknown_choices_are_refused`: missing `consent`, missing `default_visibility`, `"friends"` → 422.
  - `The_app_role_sees_only_its_own_sharing_row`: like `GarminKeyTests.The_app_role_sees_only_the_row_of_the_user_set_in_the_transaction` on the sharing table (1, 1, 0, 0).
  - `Only_active_users_reach_sharing`: anonymous → 401, pending → 403.

- [ ] **Step 2: Run** RUN(GarminSharingTests). Expected: FAIL (404 on the route).

- [ ] **Step 3: Implement** `GarminSharingStore` (RLS transaction like the other stores) and `GarminSharingController` (`[Route("api/garmin/sharing")]`, summary comment listing the endpoints as the other controllers do).

- [ ] **Step 4: Write the two Bruno requests** (GET, PUT with body `{"consent": true, "default_visibility": "public"}`), docs saying what others see, the version rule and the error codes.

- [ ] **Step 5: Run** RUN(GarminSharingTests), RUN(BrunoCollectionTests). Expected: PASS.

- [ ] **Step 6: Commit** `feat: sharing consent endpoints`.

### Task 3: Publish all, and the effective-visibility rule

**Files:**
- Modify: `src/Modules/Zonedose.Garmin/Activities/GarminActivityStore.cs`
- Modify: `src/Modules/Zonedose.Garmin/Controllers/GarminSharingController.cs`
- Create: `bruno/garmin/publish-all.yml` (seq 14)
- Test: `tests/Zonedose.Web.Tests/GarminSharingTests.cs` (add)

**Interfaces:**
- Consumes: `GarminSharingStore.GetAsync` (Task 2), `SetVisibilityAsync` (Task 1).
- Produces:
  - `Task<int> GarminActivityStore.PublishUnchosenAsync(string userId, CancellationToken ct)`: `UPDATE ... SET visibility = 'public' WHERE user_id = $1 AND visibility = 'private' AND visibility_chosen_at IS NULL`; returns rows changed; leaves `visibility_chosen_at` null.
  - `Task<bool> GarminActivityStore.SharedWithOthersAsync(string userId, long activityId, CancellationToken ct)`: the effective-visibility rule, the only place it is written in SQL, as a `private const string EffectivelyPublic` predicate over aliases `a` (activity) and `s` (sharing, LEFT JOIN on `user_id`) so step 3 can reuse it. Runs in the owner's RLS transaction.
  - `POST /api/garmin/sharing/publish-all` → 200 `GarminPublishAllOut([property: JsonPropertyName("changed")] int Changed)`; 409 when `GetAsync(...).ConsentedAt` is null.

- [ ] **Step 1: Write the failing tests**:
  - `Publish_all_needs_consent`: no consent → 409, activities still private.
  - `Publish_all_skips_activities_hidden_by_hand`: sync three without consent; PATCH one to `private` (chosen); PUT consent; POST → `changed == 2`; the chosen one stays `"private"`.
  - `Withdrawing_consent_keeps_each_choice_for_later`: consent + publish-all + PATCH one private; withdraw; `SharedWithOthersAsync` false for all; give consent again → the public ones true again, the hidden one false. The store is reached as `GarminScheduledSyncTests` reaches tenant services: `(await ShellHost.GetScopeAsync("zonedose")).UsingAsync(s => s.ServiceProvider.GetRequiredService<GarminActivityStore>()...)`.
  - `Shared_with_others_follows_the_rule`: table of (visibility, consent, version) → expected bool: (public, yes, "1") true; (public, no, –) false; (public, yes, "0") false; (private, yes, "1") false.

- [ ] **Step 2: Run** RUN(GarminSharingTests). Expected: FAIL.

- [ ] **Step 3: Implement** the two store methods and the action.

- [ ] **Step 4: Write `bruno/garmin/publish-all.yml`** (POST, docs: skips activities whose visibility was chosen by hand, 409 without consent).

- [ ] **Step 5: Run** RUN(GarminSharingTests), RUN(BrunoCollectionTests). Expected: PASS.

- [ ] **Step 6: Commit** `feat: publish past activities and the effective visibility rule`.

### Task 4: What others see (`SharedActivity`)

**Files:**
- Create: `src/Modules/Zonedose.Garmin/Sharing/SharedActivity.cs`
- Test: `tests/Zonedose.Web.Tests/SharedActivityTests.cs` (pure unit tests: no database, no `Assert.SkipWhen`)

**Interfaces:**
- Consumes: `StoredActivity`, `GarminActivityDetails`, `StoredTrack`, `GarminSports.Of`.
- Produces:
  - `public sealed record SharedActivity(long Id, string? Name, string? TypeKey, string Sport, DateTimeOffset StartTime, double? DurationSeconds, double? DistanceMeters, double? ElevationGainMeters, double? MovingDurationSeconds, double? ElapsedDurationSeconds, double? ElevationLossMeters, double? AverageSpeed, double? MaxSpeed, double? AverageGradeAdjustedSpeed, double? AverageRunCadence, double? MaxRunCadence, double? AverageBikeCadence, double? MaxBikeCadence, double? AverageStrideLengthCm, double? AverageGroundContactMs, double? AverageVerticalOscillationCm, double? AverageVerticalRatio, double? AveragePower, double? MaxPower, double? NormalizedPower, IReadOnlyDictionary<int, double>? PowerCurve, double?[]? PowerZonesSeconds, SharedTrack? Track)` with `public static SharedActivity From(StoredActivity activity, GarminActivityDetails details, StoredTrack? track)` and `public const double PrivacyZoneMeters = 200;`
  - `public sealed record SharedTrack(DateTimeOffset StartedAt, double[] Longitudes, double[] Latitudes, double[] Seconds, double?[] AltitudesMeters, double?[] DistancesMeters, double?[] SpeedsMetersPerSecond, int?[] PowersWatts, double?[] CadencesRpm)`
- Privacy zone: distance along the track at each point = `DistancesMeters` when every value is non-null, otherwise the cumulative haversine distance between consecutive points. Keep the points with `along >= 200` and `along <= total - 200`; every array is filtered with the same indexes. `Track` is null when the input track is null or fewer than 2 points remain.

- [ ] **Step 1: Write the failing tests**:
  - `Only_the_shown_fields_exist`: reflection over `SharedActivity` and `SharedTrack` public properties; the name sets equal exactly the two parameter lists above (so adding a field fails the test).
  - `No_health_or_location_value_leaks`: build inputs whose hidden values are distinctive (average HR 151.5, max HR 182.5, calories 777.5, start lat 45.0123, TSS 88.5, IF 0.915, VO2 max 55.5, min elevation 123.5, heart-rate track values 199); serialise `From(...)` with `JsonSerializer` (web defaults) and assert none of those numbers appears in the JSON text.
  - `The_first_and_last_200_metres_are_cut`: a straight track of 101 points 10 m apart with `DistancesMeters` 0..1000 → kept distances are exactly 200..800 (61 points); every array has 61 items; seconds and altitudes are the ones at those indexes.
  - `Without_distances_the_zone_is_cut_by_geometry`: same track with `DistancesMeters` all null → first kept point is at least 200 m (haversine) from the first input point and the last at least 200 m from the last.
  - `A_track_under_400_metres_is_not_shared`: 30 points 10 m apart → `Track == null`; null input → `Track == null`.
  - `Shown_figures_are_copied`: name, sport (`GarminSports.Of`), distance, power curve and power zones equal the inputs.

- [ ] **Step 2: Run** RUN(SharedActivityTests). Expected: compile error (no `SharedActivity`).

- [ ] **Step 3: Implement** `SharedActivity.From` in `SharedActivity.cs` (haversine with earth radius 6 371 000 m).

- [ ] **Step 4: Run** RUN(SharedActivityTests). Expected: PASS.

- [ ] **Step 5: Commit** `feat: what other people see of a shared activity`.

### Task 5: Decision record, docs, full checks, PR 1

**Files:**
- Create: `docs/decisions/0004-activity-sharing-privacy.md` (format of `0003-garmin-sync-placement.md`; content = the spec's "Decision record 0004" section, with the Garmin terms as an open point)
- Modify: `docs/orchard-migration-plan.md` (phase 5: visibility step done in backend), `README.md` (API list: the four endpoints)
- Add: this plan and nothing under `.superpowers/`

- [ ] **Step 1: Write the ADR and the doc updates.**
- [ ] **Step 2: Full backend run** (format + all tests). Expected: format clean, all tests PASS (114 before this plan, plus the new ones).
- [ ] **Step 3: Commit** `docs: decision 0004 on activity sharing and privacy`.
- [ ] **Step 4: Push and open PR 1 to `staging`** in English: what changes, how to test (one command per code block), the open point on Garmin's terms. Ask for review before merging.

---

## PR 2 — frontend

Frontend commands, from `frontend/`: tests only

```bash
docker run --rm -v "$PWD":/app -w /app node:26-alpine sh -c "[ package-lock.json -ot node_modules/.package-lock.json ] || npm ci; npm test -- --watch=false"
```

full checks: `npm ci && npx prettier --write src && npm run lint && npm test -- --watch=false && npm run format:check && npm run build` (in the same container). Branch from `staging` after PR 1 is merged.

### Task 6: Service and the sharing section on `/garmin`

**Files:**
- Modify: `frontend/src/app/features/garmin/garmin.service.ts` (+ `garmin.service.spec.ts`)
- Create: `frontend/src/app/features/garmin/garmin-sharing.ts`, `garmin-sharing.html`, `garmin-sharing.spec.ts`
- Modify: `frontend/src/app/features/garmin/garmin-key.html` (render `<app-garmin-sharing />` below the key section when `s.connected`)
- Update every test fixture of `GarminActivity` with `visibility: 'private'`.

**Interfaces:**
- Produces:
  - `export type Visibility = 'private' | 'public';` and `visibility: Visibility` on `GarminActivity`.
  - `export interface GarminSharing { consented_at: string | null; default_visibility: Visibility }`
  - `GarminService.sharing(): Promise<GarminSharing>`, `saveSharing(consent: boolean, defaultVisibility: Visibility): Promise<GarminSharing>`, `publishAll(): Promise<number>` (the `changed` field), `setVisibility(activityId: number, visibility: Visibility): Promise<GarminActivity>`.
- Copy (Italian, fixed: it is the text the consent version `1` refers to):
  - Heading "Condivisione".
  - Explanation: "Puoi condividere le tue attività con gli altri account approvati di Zonedose. Vedranno nome, sport, data, distanza, tempi, velocità o passo, dislivello, potenza (con la curva e le zone), cadenza, dinamiche di corsa (lunghezza del passo, tempo di contatto con il suolo, oscillazione verticale) e il percorso senza i primi e gli ultimi 200 metri, con velocità, potenza, cadenza e quota lungo il tragitto. Non vedranno mai la frequenza cardiaca, le calorie, il Training Effect, il carico, il VO2 max, la Body Battery, la respirazione né altri dati sulla salute. I dati arrivano da Garmin con la tua chiave Personal API. Puoi rendere privata ogni attività e ritirare il consenso quando vuoi: le tue attività spariscono subito per tutti."
  - Note: "Per ora nessuna pagina mostra le attività degli altri: arriveranno con le classifiche dei segmenti."
  - Checkbox (not ticked): "Acconsento a condividere le mie attività come descritto qui sopra"; button "Salva".
  - With consent: "Consenso dato il <date>", button "Ritira il consenso".
  - Default: radio "Nuove attività: pubbliche" / "Nuove attività: private".
  - Button "Rendi pubbliche anche le attività già sincronizzate", confirmation (`confirm()`): "Le attività già sincronizzate diventano pubbliche, tranne quelle che hai reso private a mano. Continuare?"; then status "<n> attività rese pubbliche".

- [ ] **Step 1: Write the failing tests**:
  - service spec: each new method hits the right URL and verb (`GET/PUT /api/garmin/sharing`, `POST /api/garmin/sharing/publish-all`, `PATCH /api/garmin/activities/7` with `{visibility}`).
  - `garmin-sharing.spec.ts`: the checkbox starts unticked and "Salva" sends `{consent:true, default_visibility:'public'}` only after ticking; with consent shown the date and "Ritira il consenso" sends `consent:false`; changing the default sends the current consent with the new value; publish-all asks for confirmation (spy on `window.confirm`, false sends nothing, true sends the POST and shows "3 attività rese pubbliche"); publish-all hidden without consent; a failed save shows `role="alert"`.
- [ ] **Step 2: Run** the frontend tests. Expected: FAIL.
- [ ] **Step 3: Implement** the service methods and the component (signals, same style as `garmin-key.ts`).
- [ ] **Step 4: Run** the frontend tests. Expected: PASS.
- [ ] **Step 5: Commit** `feat: sharing consent on the Garmin page`.

### Task 7: Switch on the activity page

**Files:**
- Modify: `frontend/src/app/features/activities/activity-detail.ts`, `activity-detail.html`
- Test: `frontend/src/app/features/activities/activities.spec.ts` (it already drives the detail route `activities/:id` through `RouterTestingHarness`; add a `describe('visibility switch')` there)

**Interfaces:**
- Consumes: `GarminService.setVisibility`, `GarminService.sharing` (Task 6).
- Two buttons in a group with `aria-pressed`: "Pubblica" / "Privata". Without consent, below them: "Diventa visibile agli altri solo quando attivi la condivisione" with a link "Attiva la condivisione" to `/garmin`.

- [ ] **Step 1: Write the failing tests**: shows the stored visibility pressed; clicking "Pubblica" sends the PATCH and keeps it pressed on success; on a 500 it goes back to "Privata" and shows `role="alert"` (Review Focus 5); the note and link appear without consent and not with it.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: public or private switch on the activity page`.

### Task 8: Lock in the list, full checks, PR 2

**Files:**
- Modify: `frontend/src/app/features/activities/activities.ts`, `activities.html`, `activities.spec.ts`
- Modify: `frontend/README.md` (the sharing section and the switch)

**Interfaces:**
- Consumes: `GarminService.sharing` (loaded once with the list), `visibility` on items.
- A lock icon on private activities, with `<span class="sr-only">Privata</span>`. Without consent, above the list: "Condivisione disattivata: nessuno vede le tue attività." with a link "Attiva" to `/garmin`.

- [ ] **Step 1: Write the failing tests**: a private item has the lock and the "Privata" text, a public one does not; the line appears without consent and not with it; a failed `sharing()` call hides the line and leaves the list working.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Full frontend checks.** Expected: lint, format, tests (274 before this plan, plus the new ones) and build all pass.
- [ ] **Step 5: Commit** `feat: lock on private activities in the list`.
- [ ] **Step 6: Push and open PR 2 to `staging`** in English with how to test; ask for review before merging.
