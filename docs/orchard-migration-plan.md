# Zonedose: Orchard Core + Angular platform, migration plan

Status: phases 0 to 6 and the cut-over from Sportlab done (2026-12-25); next, the new sites of phase 7. Phase 0 (2026-11-21), decision: go. Results in [spike/README.md](../spike/README.md), decisions in [docs/decisions](decisions/).

Naming: the sports site formerly called Sportlab is now **Zonedose** (name and available domain). In this plan "Zonedose" is the site and the platform.

**Zonedose replaces Sportlab entirely** (owner's decision, 2026-11-22): the Angular frontend moved into this repository in phase 4 with its git history, and the `sportlab` repository is archived (read-only) since the cut-over (2026-12-25). The infrastructure moved to the `homelab` repository in phase 6 (stack `zonedose`, own PostGIS); `sportlab-infra` is archived too, and the `sportlab-postgres` container is stopped.

## 1. Goal

One reusable platform (Orchard Core headless + Angular) that hosts several sites as tenants: Zonedose first, then a blog and a recipes site. Shared: authentication, users, roles, media, deploy pipeline. Zonedose-specific: the Garmin module.

Secondary goal: evaluate Orchard Core on a real project, with a view to using it at work.

## 2. What exists today (read from the repositories)

- `sportlab`: FastAPI + SQLAlchemy + Alembic backend, PostgreSQL/PostGIS, Angular frontend (standalone components, signals, zoneless, Tailwind, Vitest). Done: Google sign-in (Authlib), own rotating refresh tokens in HttpOnly cookies, CSRF header, user approval (`pending`/`active`/`disabled`), `ADMIN_EMAIL` rule, last-admin guard, admin page, 14+ backend test files, Bruno collection, CI.
- Not started: Garmin keys and sync (backend step 3), MCP server, Row-Level Security policies, the staging deploy.
- `sportlab-infra`: dedicated `sportlab-postgres` container (PostGIS 17), separate migrator and app roles per environment, staging/production compose files and deploy workflows (drafts, untested), homelab runner.

Consequence: no Garmin data and no production data exist yet, so there is nothing to migrate except synthetic staging users. This is the cheapest moment to change backend.

## 3. Feasibility assessment

Verdict: feasible, with three structural conflicts to resolve in the spike. It is a good fit for the multi-site platform goal, a weaker fit for Zonedose alone.

| Area | Assessment |
| --- | --- |
| Headless + Angular | Supported: Orchard Core 3.0 (June 2026, .NET 10) exposes GraphQL and can host custom controllers/endpoints. |
| Multi-tenancy | Native, the strongest reason to adopt it. Tenants are isolated (own users, DB or prefix, themes, content types). |
| Shared login across sites | Not automatic: tenants have separate users. Needs one identity tenant acting as OpenID Connect server, or an external IdP. Decision in phase 0. |
| Google sign-in + approval | Orchard has Google authentication and registration settings; whether "pending until an admin approves" can be reproduced as is must be verified. |
| Garmin module | Fine as a custom module (content parts, background task, endpoints). Garmin client libraries are mostly Python: keep the existing Python sync as a separate worker, or reimplement in .NET. Decision in phase 5. |
| Licence | Orchard Core is BSD-3-Clause, compatible with the project's AGPL-3.0. |

Conflicts to resolve:

1. **Database roles.** Today the app role cannot change the schema and does not own tables (so RLS applies), while the migrator role owns it. Orchard creates and migrates its tables at startup with the connection it is given. Options: run Orchard once with the migrator connection (a "migrate" step like today's job), then run it with the app role; or give up the split for Orchard's own tables only. Personal data tables stay under the stricter model.
2. **Row-Level Security.** Orchard stores content as JSON documents (YesSql) plus index tables. RLS on those is awkward. Personal data (activities, tracks, Garmin keys) should live in module-owned relational tables, with `user_id` and RLS as today, not in content items.
3. **Authentication model.** The current Angular session code assumes same-site HttpOnly cookies and `/api/auth/*` endpoints. Orchard's natural options are the ASP.NET Identity cookie, or tokens through its OpenID module. Same-site cookie keeps the frontend closest to today; tokens fit a shared IdP better. Decision in phase 0.

Other risks: one shared instance means shared downtime and shared upgrades (Orchard majors can break modules); a .NET stack is new on the homelab (images, runner, monitoring); the Orchard admin UI is a second attack surface to protect (separate hostname, strong auth).

## 4. Plan

Each phase ends with a pull request or a short decision record, in small steps, with tests, as in the existing repositories.

### Phase 0: decisions and spike (1 to 2 days, throwaway)

- Spike in a scratch branch: Orchard 3.0 on .NET 10 with PostgreSQL, a tenant with Google login, one secured custom endpoint, Angular calling it with the existing session service.
- Verify: approval flow, tenant isolation of users, behaviour with the migrator/app role split, PostGIS access from a module (Npgsql + NetTopologySuite), RLS on a module-owned table.
- Write three short decision records: auth model, database/role model, Garmin sync placement.
- **Go/no-go gate.** If conflicts 1 or 2 cannot be solved cleanly, stop: keep FastAPI for Zonedose and consider Orchard only for blog and recipes.

### Phase 1: `zonedose` repository skeleton

Status: done (2026-11-21). Not yet in place: branch protection on `main` (a manual GitHub setting).

- Orchard solution (.NET 10), Dockerfile, CI (build, tests, format, dependency and secret scan), `CLAUDE.md` with the same rules as the other repositories, AGPL-3.0.
- Orchard configuration as code (recipes), no manual setup steps.
- Content types: modelled in the admin of a local instance, exported with a deployment plan (definition steps only) and committed to the tenant recipe; staging and production get them only from the recipe (workflow verified in the spike).

### Phase 2: platform base

Status: done in this repository (2026-11-22): migrate step, app role, admin hostnames, hostnames per environment. Database creation and the backup are specified in [operations.md](operations.md) and were applied with the infrastructure in phase 6.

- Tenants: `zonedose` (one login per site, [decision 0001](decisions/0001-auth-model.md)); hostnames per environment.
- PostgreSQL with PostGIS (in phase 6: a dedicated container of the homelab stack) with the agreed role model ([decision 0002](decisions/0002-database-role-model.md): table prefixes, separate migrate step); backup procedure extended to the Orchard databases.
- Admin UI on a separate hostname.

### Phase 3: authentication parity

Status: done (2026-11-22). Details and the differences from Sportlab in [decision 0001](decisions/0001-auth-model.md#implementation-phase-3); API exploration with the [Bruno collection](../bruno/README.md).

Reproduce, with tests, what Sportlab has today (gaps listed in the spike findings 5 to 8): Google-only sign-in, pending/active/disabled, roles, `ADMIN_EMAIL` only at creation, last-admin guard, CSRF protection, session lifetimes, no personal data in logs.

### Phase 4: Angular adaptation

Status: done (2026-11-22). The API kept Sportlab's contract, so session service, interceptors, guards and admin page work unchanged. The frontend moved into `frontend/` with `git subtree` (history kept), renamed Zonedose; its development proxy points to Orchard on port 8080 keeping the browser's host (for the Google redirect), and the login page explains the new `disabled` error. CI builds, lints and tests it.

- Point the session service, interceptors and guards at the new endpoints; admin users page on the new API.
- Move the frontend into this repository (`frontend/`) with its history, renamed Zonedose; extract shared libraries (session, CSRF, API client) only when the second site needs them.

### Phase 5: Garmin module (the original backend step 3)

Status: done (2026-12-20), except the leaderboards between people (below). Access is the official Garmin Connect Personal API ([decision 0003](decisions/0003-garmin-sync-placement.md), update): a personal key per user, pull only. Step 1 (2026-12-05): the `Zonedose.Garmin` module stores each user's key encrypted, in a module table with RLS. Step 2 (2026-12-05): the key is checked with Garmin when saved, and `POST /api/garmin/sync` brings the activity summaries into a module table with RLS (`GET /api/garmin/activities`), tested against a fake Garmin. Step 3 (2026-12-05): an Orchard background task syncs every active user with a key each hour, and leaves alone a key Garmin refused until a new one is saved. Step 4 (2026-12-05): GPS tracks in PostGIS (`LineStringM`, SRID 4326) from each activity's original FIT file, read by a minimal FIT decoder of our own (Garmin's FIT SDK licence is not AGPL-compatible); a few per manual sync, up to 100 per user per hourly run, 50 since 2026-12-07 (`GET /api/garmin/activities/{id}/track`). Step 5 (2026-12-05): frontend pages for the Garmin connection (`/garmin`), the activity list (`/activities`) and each activity's track on a Leaflet map with OpenStreetMap tiles (`/activities/:id`). Step 6 (2026-12-07): daily health metrics (resting heart rate, stress, Body Battery, steps, HRV status, sleep score and phases, VO2 max) saved with each sync in a module table with RLS, one row per user, day and source with Garmin's answer as jsonb; the first sync reads the last year, then the last days again (`GET /api/garmin/daily`). Each source records how far it has been read (2026-12-07), so a sync cut short by Garmin resumes each source where it stopped, and a source with no data is not read for a year again. Training readiness, training status, endurance score and hill score are not offered by the Personal API, so they are not synced. Step 7 (2026-12-07): `GET /api/garmin/activities/{id}` returns the figures of Garmin's stored summary beyond the list's: heart rate and power zones, power and the best average power curve, Training Effect and training load, speed, cadence and running dynamics, read from the jsonb at request time (no new sync, no new columns). Step 8 (2026-12-07): the FIT decoder also reads distance, speed, power and cadence at each point; they are stored in arrays aligned with the track and returned with it. Tracks stored before are fetched again by the hourly sync to get them. Step 9 (2026-12-07): changes made on Garmin after the first sync reach Zonedose: a full sync (every manual sync, and the hourly run at 03:15 UTC) reads the whole list, refreshes the activities whose summary changed (fetching the track again if the recording was edited) and deletes those deleted on Garmin; the Personal API has no "changed since" query. The list can be filtered by name, sport, Garmin type and local start date, and activities are grouped in Zonedose's own sport categories (`GET /api/garmin/sports`). Step 10 (2026-12-07): in the frontend, the activity list shows each activity's sport and filters by sport, Garmin type, title and period (kept in the address); the detail page shows Garmin's figures (Training Effect, load, heart rate and power zones, power curve, cadence and running dynamics) and, under the map, charts of heart rate, pace or speed, power, cadence and altitude along the activity, in plain SVG. Garmin limits requests (it answered 429 after about a hundred in an hour), so each sync reads the daily metrics before the tracks, and the hourly sync downloads at most 50 tracks per user (2026-12-07). Step 11 (2026-12-07): comparison of two activities ([design](superpowers/specs/2026-12-07-activity-comparison-design.md)): `GET /api/garmin/activities/{id}/similar` suggests the user's other activities of the same sport, those on the same route first (PostGIS: starts and ends within 200 m, Hausdorff distance under 150 m), then the closest in distance; the frontend computes the comparison from the detail and track endpoints. Any two activities can be compared. The frontend (2026-12-07) has the comparison page (`/activities/compare`), "Confronta con…" on each activity page and the ticking of two activities in the list. Step 12 (2026-12-08): activity visibility ([design](superpowers/specs/2026-12-08-activity-visibility-design.md), [decision 0004](decisions/0004-activity-sharing-privacy.md)): each activity is private or public, visible to other approved accounts only after an explicit consent tied to the version of the explanation; after consent new activities are public by default (`GET/PUT /api/garmin/sharing`, `POST /api/garmin/sharing/publish-all`, `PATCH /api/garmin/activities/{id}`). What others would see is decided by one tested function: no heart rate or other health data, no first and last 200 m of the track. Nobody sees anyone else's activities yet. Garmin's Personal API terms are an open point of decision 0004, to settle before the leaderboards. Step 13 (2026-12-13): personal segments, backend ([design](superpowers/specs/2026-12-13-personal-segments-design.md)): a person makes a segment from a stretch of one of their rides, cross-country ski outings or hikes, and Zonedose keeps every pass on it, past and future, with a personal ranking (`/api/garmin/segments`, `GET /api/garmin/activities/{id}/segments`). A pass must follow the segment's line all the way in its direction (Fréchet distance within 25 m, 40 m on foot) with a length within 5%; it stores no heart rate. New tracks are compared during the sync, the history by an hourly task at 45 minutes past, which works without a Garmin key too. Step 14 (2026-12-13): personal segments, frontend: the list (`/segments`), the page of a segment with map, elevation profile, ranking and times by date (`/segments/:id`), and on the activity page the passes of that activity and "Crea segmento" for a stretch selected on the elevation profile. Step 15 (2026-12-13): Zonedose proposes segments: the hourly task looks at each activity once, newest first, for climbs covered in at least 2 activities and flat stretches covered in at least 3 in the same direction (thresholds by sport in `SegmentSports`, starting values to tune on real activities; raising `ProposalRulesVersion` replaces the proposals nobody answered). At most 5 are shown at a time on top of `/segments` (`GET /api/garmin/segments?status=proposed`), to make a segment or dismiss for good (`PATCH /api/garmin/segments/{id}`); a stretch nearly the same as an existing or dismissed segment is never proposed. On the activity page each pass has a badge with its place and the gap from the best time. Step 16 (2026-12-13): daily detail, backend ([design](superpowers/specs/2026-12-13-daily-detail-design.md)): `GET /api/garmin/daily/{date}` gives a day's stored figures (bedtime and wake time, awakenings, respiration, score components), and `GET /api/garmin/daily/{date}/curves/{curve}` the readings within it (HRV, Body Battery, heart rate), asked to Garmin when first opened and then kept as further sources of the daily metrics table. Cyclocross, enduro, virtual runs and inline skating moved to the right sport category. Step 17 (2026-12-13): daily detail, pages: each recovery card of the dashboard opens `/recovery/{metric}/{date}`, with the day's figures, its curve and the 30 days around it. Step 18 (2026-12-13): the segments page has a map of them all, coloured by sport and grouped in counted circles when zoomed out, filters by type (climb, descent, flat) and for the proposals (off by default), and sorting by passes or distance; the list API returns each line simplified. A search by name works together with the filters, for the list, the proposals and the map. Step 19 (2026-12-13): the ends of a segment can be moved on its page (`PUT /api/garmin/segments/{id}/line`), along the activity it was cut from; its passes are found again, so a start chosen a few metres too early no longer needs a new segment. The times by date on a segment's page are columns of the gap from the best time, one for each pass. The best average power of an activity is a bar chart with the power zone of each duration, worked out from that activity's FTP (normalized power divided by intensity factor) and Garmin's standard shares. The time in zones also gives the average and the maximum heart rate and power with their zone; Garmin does not give the limits of the heart rate zones, so they are found by matching the track with the seconds in each zone. Pointing at the track on an activity's map marks the same point on the elevation profile and on the charts; heart rate, speed, power and cadence can be seen together or one at a time. The sections of an activity's page open and close, and the browser keeps which are closed; a menu that stays at the top goes to each of them, and closes or opens them all; the time in zones and the power come after the route and its segments. Deferred, outside phase 5: leaderboards between people, once the owner has read Garmin's Personal API terms and recorded the outcome in decision 0004, and the privacy zone is settled.


- Module-owned tables with `user_id` and RLS; Garmin keys encrypted; activity summaries and tracks (PostGIS), comparison endpoints.
- Sync: a .NET background task in the module; a separate Python worker writing to the tables under RLS only if Garmin access needs a Python-only library ([decision 0003](decisions/0003-garmin-sync-placement.md)). Note: no Python sync exists yet.

### Added outside the phases: planned routes

Module `Zonedose.Routes` (2026-12-24): a person imports the GPX file of a planned outing, from Komoot or another planner, and sees which of their segments are on it ([design](superpowers/specs/2026-12-24-planned-routes-design.md)).

### Phase 6: infrastructure

Status: done (2026-12-24). Since 2026-12-05 Zonedose runs on the homelab at `https://zonedose.lacrete.casa`, LAN and VPN only, from the `homelab` repository (stack `stacks/zonedose`, its chapter 16) instead of `sportlab-infra`:

- a dedicated PostGIS container (`postgis/postgis:17-3.7`) with the database `zonedose_prod` and its migrator and app roles; the homelab's shared PostgreSQL has no PostGIS;
- every deploy runs db → migrate (one-shot, migrator role) → web (app role, healthy only with no pending migration) → frontend (the Angular build served by nginx; Traefik sends `/api` to Orchard);
- the server follows `main`: a merge reaches it within 5 minutes through the homelab's `deploy-on-main` timer, which goes back to the previous commit if the new one does not build, migrate or become healthy;
- the nightly backup dumps the database and copies App_Data (restic).

Done (2026-12-20): the Google OAuth client of this environment is in place, the nightly restic backup to the NAS runs (homelab chapter 6), and a restore drill on the live site rebuilt database and App_Data from restic alone: same row counts and RLS policies, sessions and the Garmin key still valid (homelab 16.4.1, [design](superpowers/specs/2026-12-20-phase-6-backup-restore-design.md)).

No separate staging environment (owner's decision, 2026-12-24): until the site is declared production-ready it holds test data only, so it plays that part itself. The question comes back when it is about to hold real data.

### Phase 7: cut-over and new sites

Cut-over: done (2026-12-25). Only the stopped `sportlab-postgres` container and its volume are still to be deleted.

- [Parity checklist](parity-checklist.md) signed off on `zonedose.lacrete.casa` (there is no separate staging environment, see phase 6), then retire the FastAPI backend and archive the `sportlab` repository (read-only, kept for its history); retire `sportlab-infra` and the `sportlab-postgres` container (empty Sportlab databases).
- Blog and recipes as new tenants.

## 5. Order relative to the current roadmap

The current roadmap is: staging deploy, then Garmin sync. Recommended: do phase 0 now (small, throwaway). Deploy the current stack to staging only if phase 0 is delayed; otherwise build the staging deploy once, for the stack that will remain.

## 6. Owner's answers (2026-11-21)

1. The current FastAPI stack can pause during the migration: no real users yet.
2. One login per site is acceptable: no shared login, no identity tenant for now.
3. The platform may become a public site in the future: keep standard, portable choices (ASP.NET Identity with Google; an OpenID server can be added later if needed).

## 7. Phase 0 outcome: go

Both blocking conflicts are solved cleanly in the spike:

- Conflict 1 (database roles): Orchard runs entirely with the data-only app role, provided tenants use table prefixes instead of schemas and migrations run in a separate step with the migrator role.
- Conflict 2 (RLS): personal data in module-owned tables with `user_id` and RLS works from Orchard with PostGIS; as the app role a user sees only their rows.
- Conflict 3 (authentication): per-site Identity cookie behind the existing `/api/auth/*` contract; the Angular app works unchanged.

Not verified in the spike: a real Google sign-in round trip (needs a person with a Google account; the redirect to Google works). Work moved to phase 3: cookie lifetimes and flags, ending sessions of disabled users, `email_verified`, Google errors to the Angular login page, the local super user created by setup. Phase 1 must also handle the vulnerable transitive packages of Orchard 3.0.1.
