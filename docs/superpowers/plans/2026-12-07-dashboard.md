# Sidebar Frame and Dashboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the signed-in top bar with a navy sidebar frame and turn the home page into a recovery-and-training dashboard.

**Architecture:** Two small root stores (Garmin key status, pending-users count) feed both the frame and the pages. A shared `PageHeader` gives every page its breadcrumb and title. The dashboard's logic sits in pure functions (`daily-summary.ts`), which are tested without Angular. The page then only renders the result through three small SVG chart components.

**Tech Stack:** Angular 22 (standalone, signals), Tailwind CSS 4 tokens, Vitest via `ng test`, `HttpTestingController`.

**Spec:** `docs/superpowers/specs/2026-12-07-dashboard-design.md` (approved). Mockup (not committed): `/Users/paologiachino/Documents/zonedose/.superpowers/brainstorm/18034-1796652805/content/dashboard-v1.html`.

## Global Constraints

- Worktree `/Users/paologiachino/Documents/zonedose-ui-login`, branch `feature/ui-dashboard` (from `staging`); commands run in `frontend/`. One PR to `staging` at the end.
- Palette: `pearl`, `pearl-deep`, `navy`, `coral` (existing) + new `--color-ok` for positive states only; its text on its own light tint must pass WCAG AA. Text on coral is navy.
- No backend changes; no Training Readiness / Training Status / Endurance Score anywhere; no "Salute" entry yet.
- Missing values render as `—`; never estimate.
- Dates are the browser's local date, as `yyyy-MM-dd` (never `toISOString()`, which is UTC).
- UI copy Italian, exact strings below; code/comments/commits in English with prefixes.
- Unit tests never call the backend. Each commit passes `npm run lint`, `npm run format:check`, `npm test -- --watch=false`.

## Review Focus

1. **Today's partial row:** steps, stress, Body Battery low/drained must come from the latest day *before* today → Task 6 test `takes daily totals from the latest complete day`.
2. **Sparse data:** days where every field is null, or a period with no rows, must give `—`, not `0` or `NaN` → Task 6 `returns nulls for an empty period` and Task 8 `shows dashes without data`.
3. **Fast period switching:** a slow 7-day response arriving after the 90-day one must not overwrite it → Task 8 `ignores a stale period response`.
4. **Just after midnight:** the period range must use the local date → Task 6 `computes the range from the local date`.
5. **Phone drawer:** it must close on navigation and on Escape → Task 4 `closes the drawer on navigation and Escape`.

---

### Task 1: `ok` token and PageHeader

**Files:**
- Modify: `src/styles.css` (add `--color-ok`, e.g. `#1f7a55`; tint usage `bg-ok/15 text-ok`)
- Create: `src/app/shared/page-header.ts`, `src/app/shared/page-header.spec.ts`

**Interfaces:**
- Produces: `PageHeader`, selector `app-page-header`, inputs `trail = input.required<readonly string[]>()` (breadcrumb, last item current), `heading = input.required<string>()`, `subtitle = input<string>()`; projects `<ng-content />` on the right (actions). Renders `<nav aria-label="Percorso">` with the trail separated by `/`, the last item `aria-current="page"`, then `<h1>` in `font-display text-3xl font-semibold`.

- [ ] **Step 1: Failing tests** (host component in the spec)

```ts
it('shows trail, heading and subtitle', ...)
  // trail ['Allenamento','Dashboard'], heading 'Buongiorno', subtitle 'Sotto'
  expect(nav.textContent).toMatch(/Allenamento\s*\/\s*Dashboard/);
  expect(nav.querySelector('[aria-current=page]')?.textContent?.trim()).toBe('Dashboard');
  expect(h1.textContent?.trim()).toBe('Buongiorno');
  expect(el.textContent).toContain('Sotto');
it('projects actions', ...) // <button class="act"> inside → found in app-page-header
```

- [ ] **Step 2:** run, expect FAIL (module not found).
- [ ] **Step 3:** implement; add the token.
- [ ] **Step 4:** run, expect PASS; lint + format.
- [ ] **Step 5:** commit `feat: ok colour token and shared page header`

---

### Task 2: Garmin status store

**Files:**
- Create: `src/app/features/garmin/garmin-status.store.ts`, `.spec.ts`
- Modify: `src/app/features/garmin/garmin-key.ts` (call `store.reload()` after save, sync, delete)

**Interfaces:**
- Consumes: `GarminService.keyStatus(): Promise<GarminKeyStatus>` (`connected`, `last_sync_at`, `last_sync_error`, `key_rejected`).
- Produces: `GarminStatusStore` (`providedIn: 'root'`): `status = signal<GarminKeyStatus | null>(null)`, `loaded = signal(false)`, `state = computed<GarminState>()`, `load(): Promise<void>` (first call only), `reload(): Promise<void>` (always). `type GarminState = 'loading' | 'synced' | 'error' | 'disconnected'`: loading until loaded; `disconnected` when not connected or the request failed with 404; `error` when `key_rejected` or `last_sync_error`; else `synced`.

- [ ] **Step 1: Failing tests** (fake `GarminService` with `keyStatus: vi.fn()`)

```ts
it.each([
  [{ connected: false, last_sync_at: null, last_sync_error: null, key_rejected: false }, 'disconnected'],
  [{ connected: true, last_sync_at: '2026-12-07T13:02:00Z', last_sync_error: null, key_rejected: false }, 'synced'],
  [{ connected: true, last_sync_at: null, last_sync_error: 'boom', key_rejected: false }, 'error'],
  [{ connected: true, last_sync_at: null, last_sync_error: null, key_rejected: true }, 'error'],
])('maps %o to %s', ...)
it('is loading before the first answer', ...)   // state() === 'loading' before await
it('asks the backend once for load() and again for reload()', ...) // keyStatus called 1 then 2 times
it('treats a failed request as disconnected', ...) // keyStatus rejects → 'disconnected'
```

- [ ] **Step 2:** run, expect FAIL. **Step 3:** implement; wire `reload()` into `GarminKey` after its three actions (existing `garmin-key.spec.ts` keeps passing; add one assertion there that `reload` runs after a save). **Step 4:** PASS. **Step 5:** commit `feat: shared Garmin status store`

---

### Task 3: Pending-users store

**Files:**
- Create: `src/app/features/admin/pending-users.store.ts`, `.spec.ts`
- Modify: `src/app/features/admin/admin-users.ts` (after a successful approve/disable/role action in `run()`, call `pending.refresh()`)

**Interfaces:**
- Consumes: `AdminUsersService.list('pending')`.
- Produces: `PendingUsersStore` (root): `count = signal<number | null>(null)`, `refresh(): Promise<void>` (sets `list.length`; on any error sets `null`).

- [ ] **Step 1: Failing tests:** `counts pending users` (list resolves 2 items → `count() === 2`); `hides the count on error` (rejects → `null`); in `admin-users.spec.ts`: `refreshes the pending count after approving` (spy `refresh` called once after approve).
- [ ] **Step 2–4:** FAIL → implement → PASS.
- [ ] **Step 5:** commit `feat: pending-users count shared by the frame and the admin page`

---

### Task 4: Sidebar frame

**Files:**
- Modify: `src/app/features/shell/shell.ts`, `shell.html`
- Create: `src/app/features/shell/garmin-status-box.ts`, `src/app/features/shell/shell.spec.ts`
- Modify: `src/app/shared/logout-button.ts` (input `tone = input<'light' | 'dark'>('light')`; dark = text-white/60 on navy)
- Modify: `src/app/app.routes.spec.ts` (the old test looks for `header` and "Ciao, Ada": now `aside` / page title "Buongiorno|Buon pomeriggio|Buonasera, Ada")

**Interfaces:**
- Consumes: `Logo`, `GarminStatusStore` (Task 2), `PendingUsersStore` (Task 3), `SessionService.user()/isAdmin()`, `LogoutButton`.
- Produces: `Shell` (unchanged selector/route). Nav model in `shell.ts`: `const NAV: readonly { label: string; items: readonly { label: string; link: string; exact: boolean; adminOnly?: boolean }[] }[]` = Allenamento [Dashboard `/` exact, Attività `/activities`], Account [Garmin `/garmin`], Amministrazione [Utenti `/admin/users`, adminOnly] (group hidden when it has no visible item). `GarminStatusBox` (`app-garmin-status-box`): synced → ok dot + "Garmin sincronizzato" + "ultimo aggiornamento HH:mm" (or `d MMM HH:mm` when not today); error → coral dot + "Sincronizzazione non riuscita" + link `/garmin`; disconnected → muted dot + link "Collega Garmin" to `/garmin`; loading → nothing.

Layout: `<aside>` `hidden md:flex` 240 px navy, sticky full height; below md a navy top bar with `Logo` and a menu `<button aria-expanded aria-controls="mobile-nav">` toggling `menuOpen = signal(false)`; the drawer reuses the same nav template (`ng-template`). Active link: `routerLinkActive` with light background + coral dot. User block: coral circle with the initial, name (display name or email), `<app-logout-button tone="dark" />`. Shell calls `garminStatus.load()` and, for admins, `pending.refresh()` on creation.

- [ ] **Step 1: Failing tests** (`provideRouter([])`, `provideFakeSession`, fake stores)

```ts
it('shows the training and account groups to a user, without administration', ...)
  // links Dashboard '/', Attività '/activities', Garmin '/garmin'; no 'Utenti', no 'Amministrazione'
it('shows Utenti with the pending badge to an admin', ...) // count 2 → badge '2'; count 0 or null → no badge
it.each(['synced','error','disconnected'])('shows the Garmin box when %s', ...)
  // texts 'Garmin sincronizzato' / 'Sincronizzazione non riuscita' / 'Collega Garmin'
it('closes the drawer on navigation and Escape', ...)
  // click menu → #mobile-nav present, aria-expanded 'true'; router.navigateByUrl('/activities') → gone; open again, dispatch keydown Escape on document → gone
it('shows the user and the logout button', ...)
```

- [ ] **Step 2:** FAIL. **Step 3:** implement; update `app.routes.spec.ts` expectations. **Step 4:** PASS, lint, format. **Step 5:** commit `feat: navy sidebar frame with Garmin status and mobile drawer`

---

### Task 5: Page header on the existing pages

**Files:**
- Modify: `activities.html` (trail `['Allenamento','Attività']`, heading `Attività`; keep the Garmin link as projected action), `activity-detail.html` (trail `['Allenamento','Attività', name]`, heading = name or type label; while loading heading `Attività`; the not-found state heading `Attività non trovata`), `garmin-key.html` (`['Account','Garmin']`, `Garmin`), `admin-users.html` (`['Amministrazione','Utenti']`, `Utenti`), and their `.ts` imports. Remove the old `<h1>`s.
- Test: the existing specs of these four pages.

- [ ] **Step 1:** in each spec add `it('titles the page through the page header', …)` asserting `app-page-header h1` text (`Attività`, the activity name from the spec's fixture, `Garmin`, `Utenti`) and that there is exactly one `h1`.
- [ ] **Step 2:** FAIL. **Step 3:** edit templates. **Step 4:** PASS (fix any existing test that queried the old `h1`). **Step 5:** commit `feat: shared page header on activities, Garmin and users pages`

---

### Task 6: Daily data and the dashboard summary

**Files:**
- Modify: `src/app/features/garmin/garmin.service.ts` (+ `.spec.ts`)
- Create: `src/app/features/home/daily-summary.ts`, `daily-summary.spec.ts`

**Interfaces:**
- Produces in `garmin.service.ts`: `interface GarminDaily` with every field from the spec's Constraints (`date: string`, numbers `| null`, `hrv_status: HrvStatus | null`, `sleep_quality: SleepQuality | null`); `type HrvStatus = 'BALANCED' | 'UNBALANCED' | 'LOW' | 'POOR' | 'NONE'`; `type SleepQuality = 'EXCELLENT' | 'GOOD' | 'FAIR' | 'POOR'`; `GarminService.daily(from: string, to: string): Promise<GarminDaily[]>` → `GET /api/garmin/daily?from&to`.
- Produces in `daily-summary.ts`:
  - `type Period = 7 | 30 | 90`
  - `localDate(d: Date): string`
  - `periodRange(days: Period, today: Date): { from: string; to: string }` (from = today − (days − 1))
  - `dayLabel(date: string, today: string): string` → `oggi`, `ieri`, else `Intl` it-IT short weekday + day + short month (e.g. `mar 1 dic`)
  - `interface Dated { value: number; date: string }`
  - `interface DashboardSummary { hrv: { lastNight: Dated | null; status: HrvStatus | null; weeklyAvg: number | null; low: number | null; high: number | null }; sleep: { score: Dated | null; quality: SleepQuality | null; total_s: number | null; deep_s: number | null; light_s: number | null; rem_s: number | null; awake_s: number | null }; bodyBattery: { high: Dated | null; charged: number | null; low: Dated | null; drained: number | null }; restingHr: { value: Dated | null; periodAvg: number | null; delta: number | null }; stress: Dated | null; steps: Dated | null; vo2max: Dated | null }`
  - `summarize(days: readonly GarminDaily[], today: string): DashboardSummary` — overnight values (HRV, sleep, resting HR, Body Battery high/charged, VO2max) from the latest day that has them (today included); HRV status/weekly/low/high from the same day as `lastNight`; sleep quality and stages from the same day as `score`; totals (steps, stress, Body Battery low, drained) from the latest day **before** `today` that has them; resting HR `periodAvg` = rounded mean of the other days' `resting_hr`, `delta = value − periodAvg` (null without other days).
  - `seriesByDay(days: readonly GarminDaily[], key: keyof GarminDaily, from: string, to: string): (number | null)[]` — one entry per calendar day.

- [ ] **Step 1: Failing tests** (fixture builder `day(date, fields)` with every field null by default)

```ts
it('computes the range from the local date', ...)
  // today = new Date(2026, 11, 7, 0, 30) → periodRange(7, today) → { from: '2026-12-01', to: '2026-12-07' }
it('labels days', ...) // dayLabel('2026-12-07','2026-12-07') 'oggi'; '2026-12-06' 'ieri'; '2026-12-01' 'mar 1 dic'
it('takes overnight values from the latest day that has them', ...)
  // 12-06 hrv 58 BALANCED, 12-07 hrv 62 UNBALANCED → lastNight {62,'2026-12-07'}, status 'UNBALANCED'
it('takes daily totals from the latest complete day', ...)
  // steps 12-06 11482, 12-07 1200 → steps {11482,'2026-12-06'}
it('compares resting HR with the other days of the period', ...)
  // 48 on 12-07, 50 and 52 earlier → periodAvg 51, delta -3
it('returns nulls for an empty period', ...) // summarize([], ...) → every Dated null, delta null
it('fills missing days with null in a series', ...) // 3-day range with one row → [null, 62, null]
// service:
it('asks the backend for daily metrics in a range', ...) // expectOne('/api/garmin/daily?from=2026-12-01&to=2026-12-07')
```

- [ ] **Step 2:** FAIL. **Step 3:** implement. **Step 4:** PASS. **Step 5:** commit `feat: daily metrics and the dashboard summary`

---

### Task 7: Dashboard charts

**Files:**
- Create: `src/app/features/home/sparkline.ts`, `hrv-trend.ts`, `sleep-bars.ts`, `charts.spec.ts`

**Interfaces:**
- `Sparkline` (`app-sparkline`): inputs `values = input.required<readonly (number | null)[]>()`, `label = input.required<string>()`; SVG 120×30, navy line through present points (gaps where null), coral dot on the last present point, `role="img"` `aria-label` = label; renders nothing but an empty frame with fewer than 2 points.
- `HrvTrend` (`app-hrv-trend`): inputs `values`, `low = input<number | null>()`, `high`, `weeklyAvg`, `dates = input.required<readonly string[]>()`; coral line + light coral area, navy/5 band low–high, dashed weekly-average line; aria-label `HRV notturno: da {first} a {last} ms` (present values).
- `SleepBars` (`app-sleep-bars`): input `nights = input.required<readonly { date: string; deep_s: number | null; light_s: number | null; rem_s: number | null; awake_s: number | null }[]>()`; one stacked bar per night scaled to the longest night (deep navy, light navy/35, REM navy/70, awake coral; a night with all null leaves an empty slot); legend `profondo`, `leggero`, `REM`, `sveglio`; aria-label `Sonno per notte, {n} notti`.

- [ ] **Step 1: Failing tests:** `sparkline draws a line and marks the last point` (values `[1,null,3]` → one `path`/`polyline`, one `circle`); `sparkline stays empty with one value`; `hrv trend shows the band and an accessible summary` (low 52 high 68 → a `rect` band; aria-label contains `62`); `sleep bars draw one bar per night and a legend` (2 nights → 2 bar groups; legend 4 items; all-null night → no segments).
- [ ] **Step 2–4:** FAIL → implement → PASS. **Step 5:** commit `feat: sparkline, HRV trend and sleep bars charts`

---

### Task 8: Dashboard page

**Files:**
- Modify: `src/app/features/home/home.ts`, `home.html`
- Create: `src/app/features/home/home.spec.ts`

**Interfaces:**
- Consumes: Tasks 1, 2, 6, 7; `GarminService.activities(5)`, `daily()`; format helpers `formatDuration`, `formatDistance`, `SPORT_LABELS`, `activityTypeLabel`.
- Produces: `Home` with `period = signal<Period>(7)`, `greeting(hour: number): 'Buongiorno' | 'Buon pomeriggio' | 'Buonasera'` (exported function: 5–11 Buongiorno, 12–17 Buon pomeriggio, else Buonasera).

Page copy (exact):
- Header: trail `['Allenamento','Dashboard']`; heading `{greeting}, {first name}` or `{greeting}`; subtitle `Recupero e allenamento degli ultimi {N} giorni`; actions: switch buttons `7 giorni`, `30 giorni`, `90 giorni` (`aria-pressed`).
- Cards: `HRV notte` (`{value} ms`, badge Bilanciato/Sbilanciato/Basso/Scarso, detail `media 7g {weeklyAvg} · fascia {low}–{high}` + day label); `Sonno` (`{score}/100`, badge Ottimo/Buono/Discreto/Scarso, stage bar, detail total `Xh Ym · profondo … · REM …`); `Body Battery` (`{high} massimo`, badge `+{charged} notte`, detail `minimo {low} · consumata {drained}` + its day label); `FC a riposo` (`{value} bpm`, delta `↓ 3` in ok colour / `↑ 2` neutral, detail `media {N}g {avg}`). Secondary chips `Stress medio`, `Passi`, `VO2max`, each with its day label. Missing values `—`.
- Trends titles `HRV notturno`, `Sonno per notte`.
- Activities: title `Ultime attività`, link `Tutte le attività →` (`/activities`); columns `Attività`, `Data`, `Durata`, `Distanza`, `FC media`, `Dislivello`; row = `routerLink` to `/activities/{id}`; empty `Nessuna attività ancora`.
- States: store `loading` → skeleton cards; `disconnected` → card `Collega il tuo Garmin per vedere recupero e attività` with button `Collega Garmin` (`/garmin`) instead of cards, trends and activities; `error` → coral banner `Sincronizzazione Garmin non riuscita` with link `/garmin`, data still shown; daily request fails → `Non riesco a leggere i dati di salute. Riprova più tardi.` in the cards area; activities request fails → `Non riesco a leggere le attività.`; no rows in period → `Nessun dato nel periodo`. During a period refetch keep previous values with `opacity-60`; ignore any response that is not for the latest requested period.

- [ ] **Step 1: Failing tests** (fake `GarminService` with `daily`/`activities` as `vi.fn()` returning fixtures; fake `GarminStatusStore` with writable `state`; `vi.setSystemTime(new Date(2026, 11, 7, 9, 0))`)

```ts
it.each([[4,'Buonasera'],[5,'Buongiorno'],[11,'Buongiorno'],[12,'Buon pomeriggio'],[17,'Buon pomeriggio'],[18,'Buonasera']])('greets at %i as %s', ...) // greeting(hour)
it('greets the user by first name in the page header', ...) // h1 'Buongiorno, Ada'
it('asks for the chosen period', ...) // first call daily('2026-12-01','2026-12-07'); click '30 giorni' → daily('2026-11-08','2026-12-07')
it('ignores a stale period response', ...) // 7-day promise resolves after the 30-day one → 30-day values remain
it('shows the four cards with values and badges', ...) // '62', 'Bilanciato', '84', 'Buono', '88', '48'
it('shows dashes without data', ...) // daily resolves [] → '—' in each card, 'Nessun dato nel periodo'
it('lists the last five activities with links', ...) // activities called with 5; rows link '/activities/1'...; 'Dislivello' header
it('asks to connect Garmin when disconnected', ...) // 'Collega il tuo Garmin…'; daily not called
it('warns when the Garmin sync failed but still shows data', ...) // banner + '62'
it('shows skeletons while the Garmin status loads', ...) // no 'Collega il tuo Garmin'
```

- [ ] **Step 2:** FAIL. **Step 3:** implement. **Step 4:** PASS, lint, format. **Step 5:** commit `feat: recovery and training dashboard on the home page`

---

### Task 9: Verification, review, PR

- [ ] **Step 1:** `npm run lint && npm run format:check && npm test -- --watch=false && npm run build` → all pass.
- [ ] **Step 2:** browser check with `ng serve` and the backend running (`docker compose up -d web`) or, if no Garmin data is available locally, with a temporary in-memory fake of `/api` responses that is **not committed**. Check at 1280 and 360 px: sidebar and drawer, active entry, no horizontal scroll, period switch, focus visible, `/activities`, `/activities/:id`, `/garmin`, `/admin/users` inside the frame.
- [ ] **Step 3:** whole-branch review, fix Critical/Important with a failing test first.
- [ ] **Step 4:** push and open the PR to `staging` (English, how to test, one command per block).
