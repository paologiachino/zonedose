# Segments Frontend Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The pages of personal segments: the list, one segment with its ranking, and, on an activity, its passes and a way to create a segment from the selected stretch.

**Architecture:** A new folder `frontend/src/app/features/segments/` with its own service (`/api/garmin/segments`), pure helpers, two lazy pages and two components used by the activity page. The map, the elevation profile and the chart are the existing components.

**Tech Stack:** Angular 22 (signals, standalone), Tailwind, ECharts, MapLibre, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-13-personal-segments-design.md` (second pull request of three)

## Global Constraints

- Branch `feature/segments-frontend` from `origin/staging`; pull request to `staging`. No backend change.
- Interface text in Italian; code, comments and commits in English. Tests never call the backend.
- Sports: `cycling`, `cross_country_skiing`, `hiking`. Shortest segment 300 m. Names 1 to 100 characters.
- The ranking uses the time with stops. Pace instead of speed for hiking. No heart rate.
- Proposals (and `status`, "Non mi interessa") belong to the third pull request: nothing on these pages mentions them yet.

## Review Focus

- A segment or activity page left, or changed to another id, while an answer is on its way: the old answer must not appear.
- A failing segments request on the activity page: the rest of the page still shows.
- An activity with laps: each pass is its own row, told apart by its lap.
- A stretch that is too short, or a sport without segments: no request that the backend would refuse.
- A long name, or the table on a phone: the page itself does not scroll sideways.

---

### Task 1: Service, helpers and the list page

**Files:** Create in `features/segments/`: `segments.service.ts`, `segments.format.ts`, `segments.ts`, `segments.html`, specs for each. Modify `app.routes.ts`, `features/shell/shell.ts`, `features/activities/format.ts` (ski type labels) and their specs.

**Interfaces (produced):**
- `SegmentSport`, `Segment`, `SegmentPass`, `SegmentDetail extends Segment`, `ActivitySegment`: the fields of `GarminSegmentsController`'s records.
- `SegmentsService`: `list(): Promise<Segment[]>`, `get(id): Promise<SegmentDetail | null>` (404 is null), `create({activity_id, from, to, name}): Promise<SegmentDetail>`, `rename(id, name): Promise<Segment>`, `delete(id): Promise<void>` (404 counts as deleted), `ofActivity(id): Promise<ActivitySegment[]>` (404 is empty).
- `SEGMENT_SPORT_LABELS`, `SEGMENT_SPORT_BADGES`, `MIN_SEGMENT_M = 300`, `MAX_SEGMENT_NAME = 100`
- `segmentSport(activity: {sport, type}): SegmentSport | null`, the twin of the backend's `SegmentSports.Of`
- `formatGrade(percent | null)`: "6,1%"; `formatGap(seconds)`: "—" for 0, "+0:16"
- `formatPassSpeed(sport, mps)`: pace for hiking, km/h otherwise
- `suggestedName(meters, grade | null)`: "Salita di 3,2 km al 6%" from 3%, "Discesa di …" from −3%, else "Tratto di 3,2 km"
- `describeSegmentError(error, 'load' | 'create' | 'rename' | 'delete')`

- [ ] Write the specs: the table above as cases (types as in `SegmentSportsTests`), one request per service method, the list (figures, sport filter kept in `?sport=`, empty text, error), the menu entry. Run `npm test -- --watch=false`: FAIL, missing modules.
- [ ] Implement; run: PASS. Lint, format, commit `feat: segments page`.

### Task 2: The page of one segment

**Files:** Create `segment-detail.ts`, `segment-detail.html`, `segment-times.ts` (`timesOption(ranking): ChartOption`, `SegmentTimes`), specs. Modify `features/activities/elevation-profile.ts` (`selectable = input(true)`), its spec, `app.routes.ts`.

**Interfaces:** consumes Task 1. `timesOption` draws passes oldest first on a time axis, seconds on an inverted y axis (faster is higher, as the pace charts), one series.

- [ ] Write the specs: heading and figures; ranking rows with time, moving time, speed or pace, power, gap and a link to the activity; "giro 2" only when an activity has more passes; the technique on ski passes; no chart with one pass; the note while `complete` is false; rename; delete after `Confirm`, then back to `/segments`; not found; an answer for an older id dropped. Profile with `selectable` false: no hint, no brush. Run: FAIL.
- [ ] Implement; run: PASS. Lint, format, commit `feat: page of one segment`.

### Task 3: Segments on the activity page

**Files:** Create `activity-segments.ts`, `segment-form.ts`, specs, and `features/activities/activity-detail.spec.ts`. Modify `activity-detail.ts`, `activity-detail.html`, `docs/orchard-migration-plan.md`, `README.md`, `frontend/README.md`.

**Interfaces:**
- `ActivitySegments`: input `activityId: number`; method `reload()`.
- `SegmentForm`: inputs `activityId`, `track: GarminTrack`, `range: TrackRange`; output `created: SegmentDetail`.

- [ ] Write the specs: passes with place ("2º di 7"), gap, "Miglior tempo"; an empty text; its own error; the form's suggested name, kept once typed; too short says so and sends nothing; a double click sends one request; the success text links to the segment; the page shows both only for a sport with segments, and reloads the passes after a creation. Run: FAIL.
- [ ] Implement; run: PASS. Docs: step 14 of phase 5. Lint, format, build, commit `feat: segments on the activity page`.

### Task 4: Check and deliver

- [ ] Real run with synthetic data: create from a selection, list, ranking, rename, delete, phone width, no console errors.
- [ ] One independent review; fix what matters, test first; all checks again.
- [ ] Push, pull request to `staging`.
