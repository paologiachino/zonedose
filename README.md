# Zonedose

Zonedose is a multi-user web site for sports activities and health data. Each person connects their Garmin account; activities, tracks and health metrics are downloaded into a private database and shown with dashboards, maps and goals. The same data is available to Claude through an MCP server, for questions, suggestions and training planning.

It is built for personal and family use, self-hosted, and designed so that it can become a public site later.

> Status: phase 5 of the [migration plan](docs/orchard-migration-plan.md) in progress: on top of Google sign-in, account approval, server-side sessions and user administration, each person connects Garmin with a personal API key; activities, GPS tracks (PostGIS) and daily health metrics (HRV, sleep, Body Battery, stress, VO2 max) sync every hour; activities are shown in a list, on a map and with their full figures. Two activities can be compared, and each can be kept private or shared. On personal segments of a ride, ski outing or hike, every pass is ranked by time, and the climbs and flat stretches a person repeats are proposed as segments.

## What it does

The goal of the project; most of it is still to build (see the roadmap below).

- **Activities and health data from Garmin**: runs, rides, hikes and their tracks, plus health metrics, synchronised per person (from phase 5).
- **Maps**: tracks on MapLibre GL maps with contour lines from elevation data, stored and queried with PostGIS.
- **Dashboards and goals**: trends over time, comparisons between activities, personal goals.
- **Access for Claude**: a read-only MCP server on top of the same API, so a person can ask an assistant about their own data.
- **Private by design**: sign-in with Google only, and every new account stays pending until an administrator approves it. Each person sees only their own data, enforced twice: by the application and by Row-Level Security in PostgreSQL. Garmin keys are stored encrypted, and development and staging use synthetic data only.

## One platform, several sites

Zonedose runs on [Orchard Core](https://orchardcore.net/) (headless, .NET 10) with PostgreSQL/PostGIS. Each site is an Orchard tenant with its own users, content and administration, sharing one deployment, one database and the same release procedure:

| Site | Tenant | Status |
| --- | --- | --- |
| Zonedose, the sports site | `zonedose` | in progress |
| Platform administration | `Default` | in place |
| Blog | to come | phase 7 |
| Recipes | to come | phase 7 |

The project was born as Sportlab (FastAPI and Angular), now retired. Zonedose replaced it entirely: the Angular frontend comes from it and the backend was rebuilt on Orchard Core. The steps follow the [migration plan](docs/orchard-migration-plan.md) and the [decision records](docs/decisions/).

## Stack

| Layer | Technology |
| --- | --- |
| Platform and API | Orchard Core 3.0 on .NET 10, custom modules |
| Database | PostgreSQL with PostGIS (one database, tenants by table prefix) |
| Frontend | Angular, TypeScript, Tailwind CSS, in `frontend/` |
| Maps | MapLibre GL |
| Access for Claude | MCP server (read-only at first) |
| Containers and CI | Docker, GitHub Actions |

## Roadmap

| Phase | What | Status |
| --- | --- | --- |
| 0 | Orchard spike and decisions | done |
| 1 | Repository skeleton, CI, production image | done |
| 2 | Platform base: migrate step, roles, admin hostnames | done |
| 3 | Authentication: Google, approval, roles, sessions | done |
| 4 | Angular frontend on the new API, moved into this repository | done |
| 5 | Garmin module: keys, sync, tracks, comparisons | done |
| 6 | Deploy on the production server (private network only, follows `main`) | done |
| 7 | Cut-over from Sportlab; then blog and recipes | cut-over done |

## Layout

| Path | What |
| --- | --- |
| `frontend/` | The Angular application (session, sign-in, user administration), [its README](frontend/README.md). |
| `src/Zonedose.Web` | Orchard host. Tenant layout in `appsettings.json`; secrets and hostnames from `ZONEDOSE_*` variables. |
| `src/Modules/Zonedose.Platform` | Shared module: `/api/health`, CSRF check, API-only site hosts, and the setup recipes (`zonedose-host`, `zonedose`). |
| `src/Modules/Zonedose.Accounts` | Google sign-in, account approval, server-side sessions, `/api/auth/*` and `/api/admin/users`. |
| `src/Modules/Zonedose.Garmin` | Garmin Connect Personal API: each user's key, encrypted and checked with Garmin (`/api/garmin/key`); activity sync every hour and on request into a table under RLS, picking up edits and deletions made on Garmin (`/api/garmin/sync`), activities by sport with search and period filters (`/api/garmin/activities`, `/api/garmin/sports`), each activity's zones, power, Training Effect and load (`/api/garmin/activities/{id}`), similar activities to compare one with, same route first (`/api/garmin/activities/{id}/similar`), each activity's visibility and the consent to share (`PATCH /api/garmin/activities/{id}`, `/api/garmin/sharing`), GPS tracks in PostGIS from the original FIT files, with heart rate, power, cadence and speed at each point (`/api/garmin/activities/{id}/track`), daily health metrics (`/api/garmin/daily`), one day in detail (`/api/garmin/daily/{date}`) and its HRV, Body Battery and heart rate curves, asked to Garmin when first opened (`/api/garmin/daily/{date}/curves/{curve}`). |
| `src/Modules/Zonedose.Routes` | Planned routes: each user's own, imported from a GPX file or drawn on the map, in a table under RLS, with the user's segments that each route covers (`/api/routes`). |
| `src/Modules/Zonedose.Places` | Points of interest: each user's own, in a table under RLS, private or shared with the other users without their notes (`/api/poi`). |
| `src/Modules/Zonedose.Attachments` | Photos and addresses of Instagram posts on one's own activities and points of interest, seen by their owner only, in tables under RLS (`/api/attachments`). |
| `bruno/` | API requests for [Bruno](https://www.usebruno.com/), kept in sync with the code by a test. |
| `tests/Zonedose.Web.Tests` | Integration tests: the real application set up against PostgreSQL. |
| `docker/dev/postgres-init` | Development database and its migrator/app roles. |
| `Dockerfile`, `scripts/smoke-test-image.sh` | Production image (non-root) and its smoke test. |
| `docs/` | Migration plan and decision records. |
| `spike/` | Phase 0 spike, kept for reference. |

## Tenants

| Tenant | Recipe | Site host (dev) | Admin host (dev) |
| --- | --- | --- | --- |
| `Default` | `ZonedoseHost`: hosts and administers the other tenants | `platform.localhost` | `platform.localhost` |
| `zonedose` | `Zonedose`: the sports site | `localhost` | `admin.localhost` |

Hostnames per environment come from `ZONEDOSE_HOST_<TENANT>` and `ZONEDOSE_ADMIN_HOST_<TENANT>`. A tenant's admin answers only on its admin host; a host that matches no tenant gets 404.

## Sign-in and API

People sign in with Google only ([setup](docs/google-oauth.md)). A new account is pending until an administrator approves it; the account with the verified email `ZONEDOSE_ADMIN_EMAIL` is created as an active administrator. The API keeps Sportlab's contract, so the Angular frontend works unchanged:

| Endpoint | What |
| --- | --- |
| `GET /api/auth/google/login` | start the Google sign-in (browser) |
| `GET /api/auth/me` | the signed-in user |
| `POST /api/auth/refresh`, `POST /api/auth/logout` | session |
| `GET /api/admin/users`, `POST /api/admin/users/{id}/approve`, `/disable`, `/role` | user administration |

Sessions live on the server (30 days sliding, 90 at most); the cookie is HttpOnly and `SameSite=Strict`, and state-changing requests need `X-Requested-With`. The site host answers only under `/api`. Every endpoint has a request in the [Bruno collection](bruno/README.md).

## Migrate step and roles

The application never changes the database schema. Before each release, `Zonedose.Web migrate` runs once with the migrator role: it sets up new tenants, enables on existing tenants any feature their setup recipe lists (a recipe otherwise runs only when the tenant is created), applies pending migrations, writes the configured hostnames, and exits with an error if anything is left pending. The application then runs with the data-only app role, and `/api/health` answers `503 migrations-pending` if a migration was skipped. Database, release and backup requirements for each environment are in [docs/operations.md](docs/operations.md).

## Development

Requirements: Docker. The .NET SDK is not needed on the host.

```sh
cp .env.example .env
```

Replace every `CHANGE_ME` in `.env` with throwaway values, then:

```sh
docker compose up -d --wait db
```

```sh
docker compose up -d web
```

Compose runs the `migrate` service first (setup and migrations with the migrator role), then `web` with the app role. The first start restores packages and compiles (a few minutes). Then `http://platform.localhost:8080/api/health` and `http://localhost:8080/api/health` answer `{"status":"ok",...}`. The admin of the sports site is at `http://admin.localhost:8080/Admin`, the platform's at `http://platform.localhost:8080/Admin`, with the user `setup-admin` and `ZONEDOSE_SETUP_ADMIN_PASSWORD`. After pulling changes that add migrations or features, run `docker compose up -d --force-recreate migrate web`.

### With the frontend

Requirements: Node.js (the version in `frontend/.nvmrc`). With Orchard running as above:

```sh
cd frontend && npm ci && npm start
```

Open `http://localhost:4200`. The Angular development server forwards `/api` to Orchard on port 8080 and keeps the browser's host, so the session cookie and the Google redirect work as in production. Google sign-in needs `ZONEDOSE_GOOGLE_CLIENT_ID`, `ZONEDOSE_GOOGLE_CLIENT_SECRET` and `ZONEDOSE_ADMIN_EMAIL` in `.env` ([setup](docs/google-oauth.md)).

Tests, style checks and the image build are described in [CLAUDE.md](CLAUDE.md#commands).

## Continuous integration

Every pull request runs: structure check, NuGet and npm dependency audits, `dotnet format`, ESLint and Prettier, build with warnings as errors, frontend unit tests (Vitest) and build, integration tests against PostGIS (migrate step with the migrator role, then the application with the app role), the Docker image build with a smoke test of the whole release procedure, and a gitleaks secret scan. The same checks run weekly to catch newly published vulnerabilities.

## Branches

Work happens on `feature/...`, `fix/...` or `chore/...` branches and reaches `staging` through a pull request; `staging` reaches `main` through another pull request. Both are protected by GitHub rulesets: the CI checks must pass, `main` also needs an approval, and force pushes and deletion are blocked. A merge to `main` is deployed to the production server by itself, within minutes; `staging` is not deployed.

## Licence

[AGPL-3.0](LICENSE).
