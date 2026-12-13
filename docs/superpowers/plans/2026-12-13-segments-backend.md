# Personal segments, backend — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A person creates a segment from a stretch of one of their activities, and Zonedose keeps every pass on it, past and future, with a personal ranking, through the API.

**Architecture:** A pure C# matcher finds the passes of a track on a segment line. Two module tables with RLS hold segments and passes. One service, `SegmentExaminer`, runs the matcher in three moments: a segment is created, a track is stored, the hourly catch-up. PostGIS only narrows which activities are worth matching.

**Tech Stack:** Orchard Core 3 / .NET 10, Npgsql, PostgreSQL with PostGIS and RLS, xUnit v3, Bruno.

**Spec:** `docs/superpowers/specs/2026-12-13-personal-segments-design.md`

**Scope:** the first of the spec's three pull requests. The frontend and the proposals get a plan each once this is merged. Left to the proposals PR: `status` in `PATCH` and as a list filter, and the `dismissed` outcome of `DELETE`. The columns they need exist from now on.

## Global Constraints

- Sports: `cycling` (category cycling, without e-bikes, virtual and indoor rides), `cross_country_skiing` (types containing `cross_country` or `skate_ski`), `hiking` (types containing `hiking`). The ski words count only inside the `winter` category, so `cross_country_running` is not skiing.
- Distance allowed from the line: 25 m, 25 m, 40 m in that order. Shortest segment by hand: 300 m.
- Distance covered within 5% of the segment's length.
- Time = difference between the two crossings, interpolated, stops included; the ranking uses it. Time moving is stored beside it.
- All passes of an activity are kept and never overlap. Closed loops are allowed.
- Never store or return heart rate with a pass.
- RLS on both tables; nobody reads another person's rows.
- A failure on one activity is logged without positions and never fails a sync.
- The manual sync examines only the tracks it has just stored.
- Every endpoint has a Bruno request. No new dependency. Code, comments and docs in English.
- All thresholds live in `SegmentSports`.

## Review Focus

1. A track with GPS points far apart (smart recording, 100 m or more between points): the pass is still found, because crossings use the line between points (Task 1).
2. A long stop in the middle of a segment, with or without auto-pause: the pass counts, time includes the stop, time moving does not (Task 1).
3. Two segments or tracks arriving at once (segment created while a sync runs): no pass is lost or doubled (Task 3).
4. An activity trimmed on Garmin, or changed to another sport: its old passes do not stay in the ranking (Task 4).
5. Hundreds of past activities on a new segment: the answer comes back, says it is not complete, and the hourly task finishes (Tasks 3 and 4).

---

**RUN(<Class>)**, from the repository root with the development database up and `set -a; . ./.env; set +a` done:

```bash
docker run --rm --network zonedose-dev_default -v "$PWD":/src -w /src -e "ZONEDOSE_TEST_DB_CONNECTION=Host=db;Database=zonedose_dev;Username=zonedose_dev_migrator;Password=$ZONEDOSE_MIGRATOR_PASSWORD" -e "ZONEDOSE_TEST_DB_APP_CONNECTION=Host=db;Database=zonedose_dev;Username=zonedose_dev_app;Password=$ZONEDOSE_APP_PASSWORD" mcr.microsoft.com/dotnet/sdk:10.0 sh -c "dotnet test --solution Zonedose.slnx -- --filter-class Zonedose.Web.Tests.<Class>"
```

**RUN(all)** drops the filter and puts `dotnet format Zonedose.slnx --verify-no-changes &&` first.

New files go in `src/Modules/Zonedose.Garmin/Segments/` unless a path is given; tests in `tests/Zonedose.Web.Tests/`.

### Task 1: The matcher

**Files:**
- Create: `SegmentSports.cs`, `SegmentGeometry.cs`, `SegmentMatcher.cs`
- Test: `SegmentMatcherTests.cs`, `SegmentSportsTests.cs`

**Interfaces:**
- Consumes: `StoredTrack` (`Tracks/GarminTrackStore.cs`), `GarminSports.Of`.
- Produces:
  - `record SegmentRules(string Sport, double ToleranceMeters, double StoppedBelowMps)`
  - `static class SegmentSports`: constants `Cycling`, `CrossCountrySkiing`, `Hiking`; `string[] All`; `const double MinLengthMeters = 300`; `const double LengthTolerance = 0.05`; `const int RulesVersion = 1`; `string? Of(string? typeKey)` (null: no segments for this type); `SegmentRules Rules(string sport)`. `StoppedBelowMps` is 0.5, 0.5, 0.3.
  - `record SegmentLine(double[] Longitudes, double[] Latitudes, double?[] AltitudesMeters, double[] DistancesMeters)` with `double LengthMeters` (last distance); distances start at 0.
  - `static class SegmentGeometry`: `double[] Along(StoredTrack track)` (the watch's distance when every point has one, otherwise geometric); `SegmentLine Cut(StoredTrack track, int from, int to)`; `(double Gain, double Loss)? Climb(double?[] altitudes)`; `double? AverageGrade(SegmentLine line)` in percent, null without altitude at both ends.
  - `record SegmentPass(int Number, DateTimeOffset StartTime, double Seconds, double MovingSeconds, double DistanceMeters, double AverageSpeedMps, double? AveragePowerWatts)`; `Number` starts at 1.
  - `static class SegmentMatcher`: `IReadOnlyList<SegmentPass> Passes(StoredTrack track, SegmentLine line, SegmentRules rules)`.

**Algorithm** (decided here, the tests alone do not fix it):

1. Project track and line to metres on a plane centred on the line's first point: x = R·Δlon·cos(lat₀), y = R·Δlat.
2. *Crossings* of a point: group consecutive track edges whose distance from it is within the tolerance; the nearest position in each group, interpolated along its edge, is one crossing (edge index and fraction, hence time, distance along, coordinates).
3. Go through the end crossings in time order. For each, try the start crossings before it and not before the previous pass's end, **latest first**; the first pair that satisfies 4 and 5 is a pass.
4. The distance between the two crossings, from `Along`, is within `LengthTolerance` of `LengthMeters`.
5. The *discrete Fréchet distance* between the track part and the line, both resampled every 10 m, is within the tolerance. That is the spec's "stays near, covers everything, in order" in one measure: two people walk the two lines, never going back, and must never be farther apart than the tolerance. Only the yes/no is needed: two boolean rows, skipping columns that cannot be reached.
6. Moving: an edge counts when the speed over the 10 seconds around its middle is at least `StoppedBelowMps`. Average power: mean over moving edges weighted by time, points without power skipped, null if none has it. Average speed: distance / seconds, stops included.

`Climb` is the C# twin of `smoothedClimb` in `frontend/src/app/features/activities/elevation.ts`: window 7 narrowing evenly at the ends, threshold 2 m, null under two values. Both files say so in a comment.

- [ ] **Step 1: Write the failing tests**

`SegmentSportsTests`, a theory on `Of`: `road_biking`, `gravel_cycling`, `mountain_biking` → `cycling`; `cross_country_skiing_ws`, `skate_skiing_ws` → `cross_country_skiing`; `hiking` → `hiking`; `e_bike_fitness`, `e_bike_mountain`, `virtual_ride`, `indoor_cycling`, `walking`, `running`, `cross_country_running`, `resort_skiing_snowboarding_ws`, `null` → `null`.

`SegmentMatcherTests` builds tracks with one private helper, `Track(params (double East, double North, double Seconds)[] corners)`, which walks between corners placing a point every `spacing` metres (default 10) around 45.07, 7.68, with the watch's distance, altitude 240 + north/20 and power 200. The reference line is 1000 m due north, ridden in 200 s. Each test asserts on `Passes(track, line, cyclingRules)`:

```csharp
// The ride the segment comes from, cut from its middle
var own = Assert.Single(passes);
Assert.Equal(200, own.Seconds, 1.0);
Assert.Equal(200, own.MovingSeconds, 1.0);
Assert.Equal(1000, own.DistanceMeters, 5.0);
Assert.Equal(5.0, own.AverageSpeedMps, 0.05);
Assert.Equal(200, own.AveragePowerWatts!.Value, 0.1);
```

| Test | Expected |
|---|---|
| `A_ride_passes_on_the_segment_cut_from_it` | the block above |
| `The_other_direction_is_not_a_pass` | empty |
| `A_parallel_road_40_m_away_is_not_a_pass` | empty; with hiking rules at 30 m: one |
| `GPS_drift_of_10_m_is_still_a_pass` | one |
| `A_detour_is_not_a_pass` (leaves 100 m to the side and returns) | empty |
| `Turning_back_halfway_and_starting_again_is_not_a_pass` (500 m up, back 200 m, then up) | empty |
| `A_track_that_starts_or_ends_mid_segment_is_not_a_pass` | empty, both cases |
| `Two_laps_are_two_passes` (square loop of 4 × 500 m, segment on one side) | two, `Number` 1 and 2, second starts after the first ends |
| `A_closed_loop_ridden_three_times_is_three_passes` | three |
| `Points_150_m_apart_still_give_the_time` (`spacing` 150, not aligned with the ends) | one, `Seconds` within 2 of 200 |
| `A_stop_counts_in_the_time_but_not_in_the_moving_time` (120 s stop, once as repeated points each second, once as a single gap) | one, `Seconds` 320 ± 1, `MovingSeconds` 200 ± 12 |
| `Without_watch_distance_the_geometry_is_used` | one, 1000 ± 5 m |
| `Without_a_power_meter_power_is_null` | one, null |

And for `SegmentGeometry`: `Cut` starts distances at 0 and keeps the arrays aligned; `AverageGrade` of 50 m over 1000 m is 5.0; `Climb` of `[240, 241, 240, 241, 240]` is `(0, 0)`, of 21 values rising by 1 m each is a gain between 18 and 20 and no loss, of `[null, 240]` is null.

- [ ] **Step 2:** RUN(SegmentMatcherTests). Expected: build fails, types missing.
- [ ] **Step 3:** Implement the three files as above.
- [ ] **Step 4:** RUN(SegmentMatcherTests), RUN(SegmentSportsTests). Expected: PASS.
- [ ] **Step 5:** Commit `feat: find the passes of a track on a segment`.

### Task 2: Tables and store

**Files:**
- Create: `GarminSegmentTable.cs`, `GarminSegmentStore.cs`
- Modify: `Activities/GarminActivityMigrations.cs` (`UpdateFrom4Async`, returns 5; same class because of the foreign keys), `Tracks/GarminTrackStore.cs`, `Startup.cs`
- Test: `GarminSegmentStoreTests.cs`

**Interfaces:**
- Produces tables, both with RLS policies like `garmin_activity_owner` (`garmin_segment_owner`, `garmin_segment_pass_owner`):
  - `<prefix>_zonedose_garmin_segments`: `user_id text`, `segment_id bigint GENERATED ALWAYS AS IDENTITY`, `sport text CHECK (3 sports)`, `kind text CHECK ('climb','flat','custom')`, `name text`, `status text CHECK ('proposed','confirmed','dismissed')`, `line geometry(LineString, 4326)`, `altitudes_m double precision[]`, `distances_m double precision[]`, `length_m double precision`, `gain_m`, `loss_m`, `average_grade` (nullable), `complete boolean DEFAULT false`, `created_at timestamptz`; PK `(user_id, segment_id)`; GiST index on `line`.
  - `<prefix>_zonedose_garmin_segment_passes`: `user_id`, `segment_id`, `activity_id`, `number integer`, `start_time timestamptz`, `seconds`, `moving_s`, `distance_m`, `average_speed_mps` (double precision), `average_power_w` (nullable); PK `(user_id, segment_id, activity_id, number)`; foreign keys to segments and activities `ON DELETE CASCADE`; index on `(user_id, activity_id)`.
  - Activities gain `segments_rules integer`, `segments_track_at timestamptz`, `segments_type text`: what the activity was last examined with.
- `StoredTrack` gains an init property `DateTimeOffset StoredAt` (the row's `created_at`), filled by `GetAsync`.
- `complete` says whether every past activity has been looked at.
- Records: `NewSegment(string Sport, string Kind, string Name, string Status, SegmentLine Line, double? GainMeters, double? LossMeters, double? AverageGrade)`; `StoredSegment(long Id, string Sport, string Kind, string Name, string Status, double LengthMeters, double? GainMeters, double? LossMeters, double? AverageGrade, bool Complete, DateTimeOffset CreatedAt, int Passes, double? BestSeconds, DateTimeOffset? LastPassAt)`; `SegmentShape(long Id, string Sport, SegmentLine Line)`; `RankedPass(long SegmentId, long ActivityId, string? ActivityName, string? ActivityType, SegmentPass Pass, int Rank, int Of, double BehindSeconds)`.
- `GarminSegmentStore` methods, all `(string userId, ..., CancellationToken ct)`, one RLS transaction each:
  - `Task<long> AddAsync(NewSegment segment, DateTimeOffset now)`; `Task<IReadOnlyList<StoredSegment>> ListAsync(string? sport)`, newest first; `Task<(StoredSegment Segment, SegmentLine Line)?> GetAsync(long id)`; `Task<bool> RenameAsync(long id, string name)`; `Task<bool> DeleteAsync(long id)`.
  - `Task<IReadOnlyList<SegmentShape>> ShapesAsync(string sport)`: not dismissed ones.
  - `Task<IReadOnlyList<SegmentShape>> IncompleteAsync()`; `Task SetCompleteAsync(long id)`.
  - `Task<IReadOnlyList<long>> CandidatesAsync(SegmentShape segment, string[] types, double toleranceMeters)`: newest first, stored tracks of those types that meet the box of `toleranceMeters` around the line's start **and** the one around its end (`ST_Intersects`, so the GiST index on tracks serves).
  - `Task SavePassesAsync(long activityId, DateTimeOffset trackStoredAt, IReadOnlyDictionary<long, IReadOnlyList<SegmentPass>> passes)`: replaces this activity's passes on the segments given as keys, an empty list meaning none.
  - `Task SaveExaminedAsync(long activityId, string typeKey, string? sport, DateTimeOffset trackStoredAt, IReadOnlyDictionary<long, IReadOnlyList<SegmentPass>> passes)`: the same, and in the same transaction deletes its passes on segments of any other sport and records `segments_rules`, `segments_track_at`, `segments_type`.
  - `Task<IReadOnlyList<(long ActivityId, string TypeKey)>> PendingAsync(int max)`: activities with `track_status = 'stored'` whose three `segments_*` columns differ (`IS DISTINCT FROM`) from `RulesVersion`, the track's `created_at` and `coalesce(type_key, '')`; newest first.
  - `Task<IReadOnlyList<RankedPass>> RankingAsync(long segmentId)`; `Task<IReadOnlyList<RankedPass>> OfActivityAsync(long activityId)`.

Both save methods start with `pg_advisory_xact_lock(hashtextextended(user_id, 0))`, so two writers of the same person take turns, and write nothing unless the track still has `trackStoredAt` and the segment still exists: a slower writer never brings back what a newer track replaced.

Ranking: `rank() OVER (PARTITION BY segment_id ORDER BY round(seconds))`, so times that look equal share a place; `BehindSeconds` is the difference of the rounded times; order by rank, then start time.

- [ ] **Step 1: Write the failing tests** (users, keys and syncs as in `GarminVisibilityTests`; the store built from the tenant's `ShellSettings` through `IShellHost`, as `GarminScheduledSyncTests` gets its service)
  - `Nobody_sees_the_segments_of_others`: as the app role, with no user set and with another user set, `count(*)` is 0 on both tables; with the owner set it is 1 on both.
  - `A_segment_comes_back_as_it_was_saved`: line, altitudes (one null), distances, gain, kind `custom`, status `confirmed`, `Complete` false, `Passes` 0, `BestSeconds` null.
  - `Passes_are_ranked_and_equal_times_share_a_place`: times 300.2, 299.8, 310, 290 → ranks 2, 2, 4, 1; behind 10, 10, 20, 0; `Of` 4.
  - `Saving_again_replaces_the_passes_of_that_activity_only`.
  - `Passes_of_a_replaced_track_are_not_saved`: a `trackStoredAt` one second older writes nothing.
  - `Deleting_the_activity_or_the_segment_deletes_the_passes`.
- [ ] **Step 2:** RUN(GarminSegmentStoreTests). Expected: build fails.
- [ ] **Step 3:** Implement migration, table names and store; register the store as a singleton.
- [ ] **Step 4:** RUN(GarminSegmentStoreTests), RUN(GarminTrackTests), RUN(SetupTests). Expected: PASS.
- [ ] **Step 5:** Commit `feat: tables and store of segments and passes`.

### Task 3: Creating, reading, renaming, deleting a segment

**Files:**
- Create: `SegmentExaminer.cs`, `Controllers/GarminSegmentsController.cs`
- Create: `bruno/garmin/list-segments.yml`, `create-segment.yml`, `get-segment.yml`, `rename-segment.yml`, `delete-segment.yml` (seq 15–19, shaped like `publish-all.yml`)
- Modify: `Startup.cs`
- Test: `GarminSegmentsTests.cs`

**Interfaces:**
- Consumes: Tasks 1 and 2, `GarminActivityStore.GetAsync` and `TypeCountsAsync`, `GarminTrackStore.GetAsync`.
- Produces: `SegmentExaminer` (singleton), `const int MaxActivitiesAtCreation = 200`:
  - `Task ExamineSegmentAsync(string userId, SegmentShape segment, int? maxActivities, CancellationToken ct)`: candidates newest first, matcher, `SavePassesAsync`; `SetCompleteAsync` only if none was left out by the maximum. An activity that fails is logged (activity id and exception type, never positions) and skipped.
- The order matters: the segment is committed **before** its candidates are read, and a sync stores the track before reading the segments, so whichever comes second sees the other.

API, under `/api/garmin`, with `RequireAsync(admin: false)` first and `Problem` for errors:

| Request | Answer |
|---|---|
| `GET segments?sport=` | 200, array of segments; 422 unknown sport |
| `POST segments` `{activity_id, from, to, name}` | 201, the detail; 404 activity or track not theirs; 422 sport without segments, `from < 0`, `to <= from`, `to` past the last point, under 300 m, name empty or over 100 characters once trimmed, any field missing |
| `GET segments/{id}` | 200, the detail; 404 |
| `PATCH segments/{id}` `{name}` | 200, the segment; 404; 422 name as above |
| `DELETE segments/{id}` | 204; 404 |

Segment: `id, sport, kind, status, name, length_m, gain_m, loss_m, average_grade, complete, created_at, passes, best_s, last_pass_at`. Detail: those fields, plus `coordinates` (`[lon, lat]`), `distance_m`, `altitude_m`, and `ranking`: `activity_id, activity_name, activity_type, number, start_time, seconds, moving_s, distance_m, average_speed_mps, average_power_w, rank, behind_s`.

- [ ] **Step 1: Write the failing tests.** Rides are `FakeActivity.New(day) with { Type = "road_biking" }` with `.WithTrack(60)` (about 800 m); the stretch is points 10 to 40 (about 408 m, 150 s).

```csharp
[Fact]
public async Task A_new_segment_comes_with_the_passes_of_past_rides()
// two rides on the same road (the second with points 4 s apart), one run on it, one ride in the other direction
Assert.Equal(HttpStatusCode.Created, response.StatusCode);
Assert.Equal("custom", segment.Kind);
Assert.Equal("confirmed", segment.Status);
Assert.True(segment.Complete);
Assert.Equal(408, segment.Length_m, 5.0);
Assert.Equal([fast.Id, slow.Id], segment.Ranking.Select(p => p.Activity_id));
Assert.Equal([1, 2], segment.Ranking.Select(p => p.Rank));
Assert.Equal(30, segment.Ranking[1].Behind_s, 1.0);
```

  - `The_answer_never_mentions_heart_rate`: the raw JSON of create, list and get does not contain `heart` nor `_hr`.
  - `A_bad_stretch_is_refused`: a theory, one row for each 422 in the table, the too-short one with points 10 to 20.
  - `An_activity_of_someone_else_is_not_found`; `The_segments_of_others_are_not_found` (GET, PATCH, DELETE → 404, and their list is empty).
  - `A_segment_is_renamed_and_deleted`.
  - `The_list_is_filtered_by_sport`: a hike and a ride, `sport=hiking` gives one, `sport=running` 422.
  - `Signed_out_and_pending_people_are_refused`: 401 and 403.
  - `A_segment_with_too_many_past_rides_says_it_is_not_complete`: call `ExamineSegmentAsync` with `maxActivities: 1` on two rides → one pass, `complete` false; again with `null` → two, true.
- [ ] **Step 2:** RUN(GarminSegmentsTests). Expected: FAIL.
- [ ] **Step 3:** Implement the examiner and the controller; write the Bruno requests.
- [ ] **Step 4:** RUN(GarminSegmentsTests), RUN(BrunoCollectionTests). Expected: PASS.
- [ ] **Step 5:** Commit `feat: create, read, rename and delete segments`.

### Task 4: New tracks and the hourly catch-up

**Files:**
- Create: `GarminSegmentTask.cs`
- Modify: `SegmentExaminer.cs`, `Activities/GarminSync.cs`, `Startup.cs`
- Test: `GarminSegmentSyncTests.cs`

**Interfaces:**
- Produces:
  - `Task SegmentExaminer.ExamineActivityAsync(string userId, long activityId, string typeKey, CancellationToken ct)`: shapes of its sport, matcher, `SaveExaminedAsync`. Without a sport or a segment it loads no point of the track beyond what `StoredAt` needs, and still records the examination.
  - `Task<int> SegmentExaminer.CatchUpAsync(string userId, int maxActivities, CancellationToken ct)`: first every incomplete segment, with no maximum, then up to `maxActivities` pending activities; returns how many activities it examined. A failure on one is logged and the next goes on.
  - `GarminSegmentTask : IBackgroundTask`, schedule `45 * * * *`, off when `GarminOptions.ScheduledSync` is false; scoped `GarminSegmentCatchUp.RunAsync(CancellationToken ct)`: every active user, key or not, `const int ActivitiesPerRun = 100`.
- `GarminSync.SyncTracksAsync` calls `ExamineActivityAsync` after `SaveAsync` returns true; any exception other than cancellation is logged and the sync goes on (the hourly task tries again, since nothing was recorded).

A task of its own rather than a step of the Garmin sync: that one skips people without a working key, and half an hour later it does not compete with the downloads.

- [ ] **Step 1: Write the failing tests**
  - `A_new_ride_adds_its_pass`: create a segment, sync another ride → two passes, no catch-up run.
  - `The_catch_up_finishes_an_incomplete_segment`: insert as in Task 3 with `maxActivities: 1`, run the catch-up → `complete` true, all passes.
  - `The_catch_up_runs_without_a_working_key`: key revoked, passes deleted and activities marked not examined with SQL, catch-up → passes there again.
  - `A_ride_trimmed_on_Garmin_loses_its_pass`: `Replace` with a track of 20 points and another distance, sync → the pass is gone.
  - `A_ride_changed_to_another_sport_loses_its_pass`: `Replace` with type `running`, same distance, sync, catch-up → the pass is gone.
  - `A_ride_deleted_on_Garmin_loses_its_pass`.
  - `Running_the_catch_up_twice_changes_nothing`: second call returns 0, same ranking.
  - `The_catch_up_is_registered_every_hour`: schedule `45 * * * *`.
- [ ] **Step 2:** RUN(GarminSegmentSyncTests). Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** RUN(GarminSegmentSyncTests), RUN(GarminSyncTests), RUN(GarminScheduledSyncTests), RUN(GarminTrackTests). Expected: PASS.
- [ ] **Step 5:** Commit `feat: passes of new tracks and hourly catch-up`.

### Task 5: The passes of one activity, docs, pull request

**Files:**
- Modify: `Controllers/GarminSegmentsController.cs`, `docs/orchard-migration-plan.md` (phase 5, step 13), `README.md` (status line)
- Create: `bruno/garmin/list-activity-segments.yml` (seq 20)
- Test: `GarminSegmentsTests.cs`

**Interfaces:**
- Produces `GET /api/garmin/activities/{id}/segments`: 200, array of `segment_id, name, sport, kind, length_m, average_grade, number, start_time, seconds, moving_s, average_speed_mps, average_power_w, rank, of, behind_s`, in the order they were covered; `[]` when there is none; 404 if the activity is not theirs.

- [ ] **Step 1: Write the failing tests:** `An_activity_lists_its_passes_with_their_rank` (the slower of two rides: rank 2, of 2, behind 30 ± 1), `An_activity_without_passes_gives_an_empty_list`, `The_passes_of_someone_elses_activity_are_not_found`.
- [ ] **Step 2:** RUN(GarminSegmentsTests). Expected: the three new tests FAIL.
- [ ] **Step 3:** Implement the endpoint and its Bruno request; update the two documents.
- [ ] **Step 4:** RUN(all). Expected: format clean, every test passes.
- [ ] **Step 5:** Commit `feat: segments of one activity`.
- [ ] **Step 6:** One independent review of the branch; fix what it finds, test first; RUN(all) again.
- [ ] **Step 7:** Push `feature/segments` and open the pull request to `staging`, described in English with one test command per code block.
