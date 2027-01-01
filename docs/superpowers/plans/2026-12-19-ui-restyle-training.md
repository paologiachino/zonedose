# UI restyle dashboard · allenamento Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Pull request 4 of the dashboard restyle: below the navy band, an "Allenamento" block on paper with a sport filter, period totals, distance per day (per week at 30 and 90 days), time per sport and the latest activities of the chosen sport.

**Architecture:**
- A pure `features/home/training-summary.ts` computes totals, bars and per-sport times from a list of activities, so the arithmetic is tested without Angular.
- `Home` loads the user's sports once, and the period's activities whenever the period or the sport changes. It pages with `before` while 200 come back, and only the latest request's answer is shown.
- It also loads the five latest activities of the chosen sport.
- The template replaces today's activities table with the new block.
- The bars are plain HTML; ECharts stays for the two recovery charts. No backend change.

**Tech Stack:** Angular 22 signals, Tailwind v4 tokens, Vitest via `ng test`.

**Spec:** `docs/superpowers/specs/2026-12-19-ui-restyle-dashboard-design.md`, "Dashboard" item 2 and 3, "Colour rule", "Phone", "Left to the builder". Mockup: canvas artboard "Proposta 1 · Notte e corallo" and its phone version.

## Global Constraints

- Branch `feature/ui-restyle-training` from `main`; pull request in English.
- Data is navy; today's bar (the current week at 30 and 90 days) is coral, the only coral in the block besides the `coral-deep` link. No per-sport colours: sports are told apart by label and badge (pearl, navy text, 6 px).
- Sport filter: "Tutti gli sport" plus `GET /api/garmin/sports` in its order, labels from `SPORT_LABELS`; selected `bg-navy text-white`, others `bg-white border-line`; real buttons with `aria-pressed`; on phones one row that scrolls sideways.
- Totals, four raised white cards (14 px, shadow `0 1px 2px rgb(21 27 44 / 5%), 0 10px 28px -14px rgb(21 27 44 / 22%)`): Distanza ("in N uscite"), Dislivello ("positivo"), Tempo (sum of `duration_s`, "totale"), Uscite ("in X giorni su Y").
- Weeks run Monday to Sunday; a week's bar counts only the days inside the period.
- Every number comes from the API; an activity without distance, elevation or duration adds nothing (never NaN).
- Latest activities: name (wraps, no ellipsis); sport badge and date; duration, distance, average HR, elevation in columns on desktop, one wrapping line on phones; the whole row opens the activity; "Tutte le attività →" in `coral-deep`.
- Accessibility: the bar chart is `role="img"` with an `aria-label` summary; focus rings navy on paper.
- `npm run lint`, `npm run format:check`, `npm test -- --watch=false`, `npm run build` green.

## Review Focus

- Activities at local midnight and across the DST change: the day comes from the local date of `start_time`.
- More than 200 activities in a period (90 days of a busy user): paging with `before` must not drop or repeat one. Task 2's test pages twice.
- A quick sport or period change while a request is in flight: only the last request's answer shows. Task 2's test uses two deferred answers.
- A period with no activities: the totals show zero, the charts say "Nessuna attività nel periodo", nothing reads NaN.
- 375 px: the sport row scrolls, the totals are 2 × 2, the rows' figures wrap, there is no page overflow.

---

### Task 1: The training summary (pure)

**Files:**
- Create: `frontend/src/app/features/home/training-summary.ts`, `frontend/src/app/features/home/training-summary.spec.ts`

**Interfaces:**
- Produces:

```ts
export interface TrainingBar { key: string; label: string; meters: number; current: boolean }
export interface SportTime { sport: Sport; seconds: number; percent: number }
export interface TrainingSummary {
  distanceM: number; elevationM: number; durationS: number;
  count: number; activeDays: number; days: number;
  weekly: boolean; bars: TrainingBar[]; bySport: SportTime[];
}
export function summarizeTraining(activities: readonly GarminActivity[], from: string, to: string, today: string): TrainingSummary;
export function formatKm(meters: number): string;      // 154321 -> "154 km", 8450 -> "8,5 km", 0 -> "0 km"
export function formatMeters(meters: number): string;  // 2340 -> "2.340 m"
```

- [ ] **Step 1: Failing tests**:
  - totals add distance, elevation and duration, skipping nulls;
  - `count`; `activeDays` counts distinct local days; `days` is the number of days in the period;
  - with 7 days: one bar per day, labelled with the short weekday, today `current`;
  - with 30 days: one bar per Monday-to-Sunday week, labelled with its Monday ("7 dic"), only the period's days counted, the week of today `current`;
  - an activity at 00:30 local time counts on its local day;
  - `bySport` sorted longest first, percent of the longest, sports with no time left out;
  - no activities: zeros and no NaN;
  - `formatKm` and `formatMeters` as above.
- [ ] **Step 2: Run** `npm test -- --watch=false --include src/app/features/home/training-summary.spec.ts` — Expected: FAIL (module missing).
- [ ] **Step 3: Implement** with `localDate`, `datesBetween`, `parseLocal` from `daily-summary.ts`.
- [ ] **Step 4: Run** the same command — Expected: PASS.
- [ ] **Step 5: Commit** `feat: training totals, bars and time per sport for the dashboard`

### Task 2: Loading the training data

**Files:**
- Modify: `frontend/src/app/features/home/home.ts`, `frontend/src/app/features/home/home.spec.ts`

**Interfaces:**
- `Home.sport = signal<Sport | null>(null)`.
- `protected sports`: the user's sports, or empty on failure.
- `protected training`: the summary, or null while loading.
- `trainingFailed`.
- `latest`: the five latest activities of the chosen sport.

- [ ] **Step 1: Failing tests** (`api.sports` added to the fake):
  - the period's activities are asked with `from`, `to`, `limit` 200 and the sport;
  - with 200 back, a second page is asked `before` the last `start_time`, and the totals count both pages;
  - choosing a sport asks again with `sport` and asks the five latest of that sport;
  - a slow first answer arriving after the second is ignored;
  - a failure gives "Non riesco a leggere le attività." without hiding the recovery cards.
- [ ] **Step 2: Run** `npm test -- --watch=false --include src/app/features/home/home.spec.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** with a request counter, as `loadDaily` does; sports asked once with the first data.
- [ ] **Step 4: Run** the same command — Expected: PASS.
- [ ] **Step 5: Commit** `feat: load the period's activities by sport on the dashboard`

### Task 3: The Allenamento block

**Files:**
- Modify: `frontend/src/styles.css` (`--shadow-raised`), `frontend/src/app/features/home/home.html`, `frontend/src/app/features/home/home.spec.ts`

- [ ] **Step 1: Failing tests:**
  - "Allenamento" heading;
  - sport buttons with `aria-pressed`, the selected one `bg-navy`;
  - the four totals with their values and details;
  - the bars: today's bar `bg-coral`, the others `bg-navy`, the `aria-label` summary;
  - the weekly subtitle at 30 days;
  - time per sport longest first;
  - five rows that link to `/activities/:id` with the sport badge;
  - "Tutte le attività →" with `text-coral-deep`;
  - "Nessuna attività nel periodo" with zero totals;
  - the old table gone.
- [ ] **Step 2: Run** `npm test -- --watch=false --include src/app/features/home/home.spec.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** the section as in the Global Constraints. Update the old activities-table tests to the rows (ruling).
- [ ] **Step 4: Run** the same command — Expected: PASS.
- [ ] **Step 5: Commit** `feat: dashboard training block with totals, bars and latest activities`

### Task 4: Whole-app check

- [ ] Run `npm run lint && npm run format:check && npm test -- --watch=false && npm run build`. Expected: all green.
- [ ] Look at the dashboard in the preview at 1440 and 375 px against the synthetic local API: first teach it the `from`, `to`, `sport` and `before` filters. Check the sport filter, 7, 30 and 90 days, and the row links.
