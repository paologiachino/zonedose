# Segment Proposals Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Zonedose proposes climbs and repeated flat stretches as segments; the person confirms or dismisses them.

**Architecture:** Pure finders work on one track brought to a point every 10 m: climbs from its altitude alone, flats with an index of where the person's other activities of that sport went. A candidate is kept only if the existing matcher finds enough passes on it, so the number shown is the true one. Everything runs in the hourly task, after the catch-up.

**Tech Stack:** Orchard Core 3 / .NET 10, PostGIS, Angular 22.

**Spec:** `docs/superpowers/specs/2026-12-13-personal-segments-design.md` (third pull request of three)

## Global Constraints

- Thresholds exactly as in the spec's table, all in `SegmentSports`. Climb: 2 activities; flat: 3. At most 5 proposals shown, most passes first.
- Proposals are looked for in the hourly task only, never in a sync: the spec asks that the manual sync stays fast.
- Every query sets the user for RLS. Logs carry ids and the kind of error, never a position.
- The backend writes no Italian: a proposal has an empty name, and the frontend suggests one from its figures.
- Interface in Italian. Every endpoint has its Bruno request. Synthetic data only.

## My calls where the spec leaves room

- A climb is broken by 200 m that gain less than 1%, or by a drop of more than 10 m; what is left is trimmed to its steepest worthwhile part.
- The allowed swing of a flat is 10 m a kilometre, or what its allowed grade makes in a kilometre if that is more (15 m skiing, 20 m hiking): otherwise the two thresholds would contradict each other.
- A flat also ends where more than twice as many activities join, the mirror of routes parting, and where the track comes back on itself, so a lap is proposed once.
- The index holds the 500 most recent activities of a sport.
- Creating a segment by hand removes a proposal that is nearly the same.
- Proposed segments do not appear on activity pages until confirmed.

## Review Focus

- GPS and altitude noise: a flat road must not become climbs.
- Laps on one day only: no proposal.
- A dismissed proposal, or a deleted segment that was one, coming back with the next ride.
- The same road ridden the other way counting as a repetition.
- A new version of the thresholds: unanswered proposals replaced, confirmed and dismissed untouched.

---

### Task 1: Finders

**Files:** Create in `Segments/`: `TrackProfile.cs`, `ClimbFinder.cs`, `RouteIndex.cs`, `FlatFinder.cs`, `SegmentOverlap.cs`. Modify `SegmentSports.cs`. Test: `SegmentFinderTests.cs`.

**Interfaces (produced):**
- `SegmentRules` gains `ClimbRules Climb(MinLengthMeters, MinGrade, MinGainMeters)` and `FlatRules Flat(MinLengthMeters, MaxLengthMeters, MaxGrade)`; `SegmentSports.ProposalRulesVersion = 1`
- `TrackProfile.Of(StoredTrack) : TrackProfile?` (null without altitudes), a point every `StepMeters = 10`; `Cut(track, Stretch) : SegmentLine`
- `readonly record struct Stretch(int From, int To)`, in profile steps
- `ClimbFinder.Find(TrackProfile, ClimbRules) : IReadOnlyList<Stretch>`
- `RouteIndex(double toleranceMeters)`, `Add(long activityId, double[] lons, double[] lats)`, `At(lon, lat, heading) : IReadOnlySet<long>`
- `FlatFinder.Find(TrackProfile, IReadOnlyList<Stretch> climbs, RouteIndex, FlatRules, int minActivities)`
- `SegmentOverlap.NearlySame(SegmentLine, SegmentLine, double toleranceMeters) : bool`

- [ ] Tests first: a climb between flats; a dip of 8 m over 150 m kept in, a descent of 15 m and 400 m of flat splitting; noise on the flat giving nothing; a gentle drag before a climb trimmed off. A flat covered by 3, by 2, by 3 of which one the other way; routes parting; longer than the maximum; a stop; a hill; laps of a loop. Overlap: same, other direction, a ramp inside a climb, a shift of 20%.
- [ ] Implement, commit `feat: find climbs and repeated flat stretches in a track`.

### Task 2: Storing and answering

**Files:** Create `Segments/SegmentProposer.cs`. Modify `GarminActivityMigrations.cs` (`UpdateFrom5Async`: segments `proposal_rules integer`, activities `proposals_seen text`), `GarminSegmentStore.cs`, `GarminSegmentTask.cs`, `GarminSegmentsController.cs`, `Startup.cs`, Bruno `list-segments`, `rename-segment`, new `list-proposals`, `confirm-proposal`. Test: `GarminProposalTests.cs`.

**API:** `GET /segments?status=confirmed|proposed` (default confirmed; proposed: at most 5, most passes first). `PATCH` takes `{name?, status?}`: `confirmed` needs a name, sent or stored; `dismissed` only for a proposal, 422 otherwise. `DELETE` of a climb or flat leaves it dismissed, without passes. A dismissed segment is a 404 everywhere.

- [ ] Tests first, through the hourly task with fake Garmin rides. Implement, commit `feat: propose segments and let the person answer`.

### Task 3: Frontend

**Files:** Create `features/segments/proposal-answer.ts`. Modify `segments.service.ts`, `segments.format.ts` (`suggestedName(meters, grade, kind)`: "Pianura di 4 km"), `segments.ts/html`, `segment-detail.ts/html`, specs.

- [ ] Tests first: cards with figures, suggested name, confirm, dismiss, the next proposals arriving, errors; the detail page of a proposal with the same answer instead of rename and delete. Implement, commit `feat: proposals on the segments page`.

### Task 4: Check and deliver

- [ ] Docs (phase 5 step 15, README). A run of the task on a large synthetic history, timed. Whole suites, browser check, review of the whole diff, pull request to `staging`.
