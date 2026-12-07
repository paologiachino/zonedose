# Signed-in area with sidebar and dashboard — design

Date: 2026-12-07 · Status: approved

## Intent

The signed-in area still uses the first, plain look: a slate top bar and a home
page with a greeting and two buttons. Paolo wants it organised like a modern
dashboard: functions in a sidebar on the left, and a home page that answers at
a glance **"how did I recover, and how have I been training?"** with health
metrics (HRV status, sleep, Body Battery…) and the last 5 activities.

It uses the visual identity of the login (spec
`2026-12-07-login-visual-design-design.md`): pearl, navy, coral, Sora and Inter,
the `Logo` component.

Approved mockup (not committed, a reference, not code to copy):
`/Users/paologiachino/Documents/zonedose/.superpowers/brainstorm/18034-1796652805/content/dashboard-v1.html`.
Reference that inspired it: an analytics dashboard with a grouped sidebar,
breadcrumb, large title, period switch, KPI cards with sparklines, charts.

## Goals

- A new frame for every signed-in page: navy sidebar on desktop, top bar with a
  menu on phones, and a common page header (breadcrumb, title, subtitle).
- The home page (`/`) becomes the dashboard: four metric cards, three secondary
  values, two trend charts, a 7/30/90-day period switch, the last 5 activities.
- One pull request to `staging` (Paolo's choice).

## Non-goals

- **Training Readiness**, Training Status, Endurance Score: Garmin's Personal API
  does not provide them, and Zonedose will not invent its own index (Paolo's
  decision). They do not appear anywhere, not even as "not available".
- The **"Salute"** page (long-term health trends): approved as an idea, but the
  sidebar entry arrives with its page in a later PR, so no link leads nowhere.
- Restyling the inside of the Activities, Garmin and Users pages: they move into
  the new frame and get the page header; their own content keeps its current
  classes for now (follow-up PRs).
- Backend changes: everything needed already exists.
- Dark mode.

## Anti-goals

- Invented or estimated numbers: every value shown comes from the API; a missing
  value is shown as "—", never guessed.
- A request to a third party at page load.
- A menu entry that leads to a page that does not exist.

## Constraints

- Angular 22, standalone components and signals, Tailwind 4 tokens from
  `frontend/src/styles.css`; unit tests with Vitest never call the backend
  (`HttpTestingController` or a fake service); ESLint and Prettier pass.
- UI copy in Italian; code, comments, docs in English.
- Data (field names as in the API, see `bruno/garmin/*.yml`):
  - `GET /api/garmin/daily?from&to` (yyyy-MM-dd, inclusive, oldest first, only
    days with data): `resting_hr`, `stress_avg`, `body_battery_high`,
    `body_battery_low`, `body_battery_charged`, `body_battery_drained`, `steps`,
    `hrv_status` (BALANCED, UNBALANCED, LOW, POOR, NONE), `hrv_last_night`,
    `hrv_weekly_avg`, `hrv_balanced_low`, `hrv_balanced_high`, `sleep_score`,
    `sleep_quality` (EXCELLENT, GOOD, FAIR, POOR), `sleep_s`, `deep_sleep_s`,
    `light_sleep_s`, `rem_sleep_s`, `awake_s`, `vo2max`; any may be null.
  - `GET /api/garmin/activities?limit=5`: newest first, `id`, `name`, `type`,
    `sport` (category), `start_time`, `duration_s`, `distance_m`,
    `elevation_gain_m`, `average_hr`… (no Training Effect in the list).
  - `GET /api/garmin/key`: `connected`, `last_sync_at`, `last_sync_error`,
    `key_rejected`.
  - `GET /api/admin/users?status=pending` (admins only).
  - Existing frontend: `GarminService` (`keyStatus()`, `activities()`), format
    helpers in `features/activities/format.ts`, `SessionService` (`user()`,
    `isAdmin()`), `LogoutButton`, `Logo`.

## Approaches considered

- A. Two PRs: frame first, then dashboard. Smaller reviews.
- **B. One PR with frame and dashboard (chosen by Paolo).**
- Charts: hand-drawn SVG components like the existing `line-chart.ts`, no chart
  library (lighter, on-palette, nothing new to license). *Claude's call.*

## Decisions

### Theme

Add one token: `--color-ok` for positive states only (HRV "Bilanciato", Garmin
"sincronizzato"), a green chosen by the builder so that its text on its own light
tint passes WCAG AA. Coral stays the 10% accent; navy tints carry everything else.
*Paolo approved the green in the mockup.*

### Frame (replaces `features/shell`)

- **Desktop (md and up):** fixed navy sidebar, 240 px wide, full height:
  - `Logo` at the top (white wordmark).
  - Groups with small uppercase labels:
    - *Allenamento*: Dashboard (`/`), Attività (`/activities`)
    - *Account*: Garmin (`/garmin`)
    - *Amministrazione* (only for admins): Utenti (`/admin/users`), with a coral
      badge showing the number of pending users when it is above 0.
  - Active entry: light background and a small coral dot (router-link-active;
    Dashboard matches `/` exactly).
  - Bottom: a Garmin status box and the user (initial in a coral circle, display
    name or email, "Esci").
  - Garmin box states, from `keyStatus()`: synced (green dot, "Garmin
    sincronizzato", "ultimo aggiornamento HH:mm" or the date when not today);
    error or key refused (coral dot, "Sincronizzazione non riuscita", link to
    `/garmin`); not connected (muted dot, "Collega Garmin", link to `/garmin`).
- **Phones (below md):** a navy top bar with the logo and a menu button that
  opens the same navigation as a drawer; choosing an entry closes it.
- **Page header** (shared component used by every signed-in page): breadcrumb
  (group / page), title in Sora, optional subtitle, and an optional slot on the
  right for page actions (the dashboard puts its period switch there).

### Dashboard (`/`)

- **Header:** breadcrumb "Allenamento / Dashboard"; title "Buongiorno,
  {first name}" (by local hour: "Buongiorno" 5–12, "Buon pomeriggio" 12–18,
  "Buonasera" otherwise; no name → greeting only); subtitle "Recupero e
  allenamento degli ultimi {N} giorni".
- **Period switch:** 7 / 30 / 90 giorni (default 7). It sets the daily range
  `from = today − (N − 1)`, `to = today` and drives sparklines and trend charts.
  The headline values always come from the latest day with that value.
- **Four cards** (white, rounded, each: label, badge or delta, big value with
  unit, sparkline over the period ending in a coral dot, one detail line):
  1. *HRV notte*: `hrv_last_night` ms; badge from `hrv_status` (BALANCED
     "Bilanciato" in ok-green, UNBALANCED "Sbilanciato", LOW "Basso", POOR
     "Scarso" in coral tint, NONE no badge); detail "media 7g {hrv_weekly_avg} ·
     fascia {low}–{high}".
  2. *Sonno*: `sleep_score` /100; badge from `sleep_quality` (EXCELLENT
     "Ottimo", GOOD "Buono", FAIR "Discreto", POOR "Scarso"); a stage bar
     (deep, light, REM in navy shades, awake in coral) instead of a sparkline;
     detail: total sleep and deep/REM durations.
  3. *Body Battery*: `body_battery_high` "massimo"; badge "+{charged} notte";
     sparkline of the daily high; detail "minimo {low} · consumata {drained}".
  4. *FC a riposo*: `resting_hr` bpm; delta against the period average of the
     previous days (↓ shown as good, ↑ neutral); detail "media {N}g {avg}".
- **Secondary values:** Stress medio (`stress_avg`), Passi (`steps`, latest
  day), VO2max (latest non-null `vo2max`).
- **Trends:** *HRV notturno*: line of `hrv_last_night` per day in coral, the
  balanced band (latest `hrv_balanced_low`–`high`) shaded, weekly average dashed.
  *Sonno per notte*: one stacked bar per night (deep, light, REM, awake), with a
  legend. Both have an accessible text summary (`role="img"` + `aria-label`).
- **Ultime attività:** the 5 newest activities: sport icon tile (navy) and name
  (or the sport label when the name is empty), date ("oggi", "ieri", otherwise
  short weekday and date), duration, distance ("—" when null), FC media,
  **dislivello** (`elevation_gain_m`). Each row opens `/activities/:id`. Link
  "Tutte le attività →" to `/activities`. *Claude's call:* the mockup showed
  Training Effect, but the list endpoint does not return it and fetching 5
  details for one column is not worth it; elevation replaces it.
- **Empty and error states:**
  - Garmin not connected: instead of cards, a card "Collega il tuo Garmin per
    vedere recupero e attività" with a button to `/garmin`.
  - Connected but no daily data in the period: the cards show "—" and a line
    "Nessun dato nel periodo".
  - No activities: "Nessuna attività ancora".
  - A request failing: a short message in the affected section, the rest still
    shows.

### Accessibility and responsiveness

- Works from 360 px with no horizontal page scroll: cards in 1 column on phones,
  2 on tablets, 4 on wide screens; the activities table scrolls inside its card.
- Visible keyboard focus on sidebar entries, menu button, period switch and rows.
- The drawer traps nothing: it closes on Escape and on navigation.

## Clarifications (from the builder check, Claude's calls)

1. **Which day each value comes from.** Dates are the browser's local date.
   Overnight metrics come from the latest day that has them: HRV, sleep,
   resting HR, Body Battery high and charged. Daily totals come from the
   latest *complete* day, never today's partial row: steps, stress, Body
   Battery low and drained. The detail text names the day ("oggi", "ieri",
   otherwise a short date), so a card from another day says so. VO2max is the
   latest non-null value.
2. **Averages.** HRV's "media 7g" is Garmin's own `hrv_weekly_avg`, always
   7 days. Resting HR's "media {N}g" and its delta use the selected period,
   leaving out the day being shown.
3. **Fetching.** Each period change fetches the daily range again. During the
   fetch the previous values stay, slightly faded; the first load shows
   skeleton cards. Activities and Garmin status load once.
4. **Garmin states on the dashboard.** While `keyStatus()` loads, the page
   shows skeletons, never the "connect" card. With the key refused or the last
   sync failed, the data still shows, with a coral banner "Sincronizzazione
   Garmin non riuscita" linking to `/garmin`.
5. **Pending-users badge.** It loads with the frame for admins. It is updated
   when an admin approves or disables someone on `/admin/users`, through a
   count signal that the frame and the admin page share. A failed request hides
   the badge.
6. **Sleep card.** It uses the latest day with `sleep_score`. The stage bar
   shows the stages present, in proportion to their sum. The bar is hidden when
   all stages are null.
7. **Page header replaces the old headings.** The existing `h1`s on
   Activities, Garmin and Users are removed. The activity detail page shows
   "Allenamento / Attività / {name}" with the name as title, and "Attività"
   while it loads.
8. **Badge colours.** BALANCED uses the ok-green tint. UNBALANCED and LOW use
   a navy tint. POOR uses a coral tint.

## Left to the builder

- Component split and file names (for example `features/shell/` for the frame,
  `shared/page-header.ts`, `features/home/` for the dashboard and its cards,
  `features/home/daily.service.ts` or a method on `GarminService`).
- Exact SVG geometry, spacing, the `--color-ok` shade, icons (inline SVG).
- How each existing page supplies its breadcrumb and title to the page header
  (route `data` or the component itself).
- Whether `LogoutButton` gets a variant for the navy sidebar.
- Tests: frame (entries, admin-only group, pending badge, Garmin box states,
  mobile drawer), dashboard (period → query, each card's values and "—", badges,
  greeting, last activities with links, empty states). Existing tests updated
  where the old header or home markup changes (for example `app.routes.spec.ts`
  looks for `header` and the greeting).
