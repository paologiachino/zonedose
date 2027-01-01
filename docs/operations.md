# Operations: database, release and backup

What an environment needs to run Zonedose, and the procedures the infrastructure implements. Development does the same through `docker-compose.yml`; production does it with a Compose stack of its own, kept in a private repository and deployed from `main`.

## Database

One PostgreSQL database per environment in a PostGIS 17 container (dedicated to Zonedose), with two roles (decision 0002). Every tenant lives in the same database, separated by table prefix (`host_...`, `zonedose_...`); there is nothing per tenant to create.

| Environment | Database | Migrator role (owner) | App role (data only) |
| --- | --- | --- | --- |
| Development | `zonedose_dev` | `zonedose_dev_migrator` | `zonedose_dev_app` |
| Any other (`<env>`) | `zonedose_<env>` | `zonedose_<env>_migrator` | `zonedose_<env>_app` |

The SQL is the one in `docker/dev/postgres-init/20_zonedose.sh` with the environment name in place of `dev`, run once as superuser: the migrator owns the database and the `public` schema, PostGIS is enabled by the superuser, the app role gets data rights on everything the migrator creates (default privileges) and nothing else. The migrator does not need `CREATEDB` outside development.

## Configuration

| Variable | Used by | Value |
| --- | --- | --- |
| `ZONEDOSE_DB_MIGRATION_CONNECTION` | migrate step | migrator role connection string |
| `ZONEDOSE_SETUP_ADMIN_PASSWORD` | migrate step | password of the local `setup-admin` created in each new tenant |
| `ZONEDOSE_DB_CONNECTION` | application | app role connection string |
| `ZONEDOSE_HOST_<TENANT>` | both | site hostname of a tenant (`DEFAULT`, `ZONEDOSE`) |
| `ZONEDOSE_ADMIN_HOST_<TENANT>` | both | admin hostname of a tenant |
| `ZONEDOSE_GOOGLE_CLIENT_ID`, `ZONEDOSE_GOOGLE_CLIENT_SECRET` | application | Google OAuth client of the environment ([google-oauth.md](google-oauth.md)) |
| `ZONEDOSE_ADMIN_EMAIL` | application | the Google account created with this verified email is an active administrator |
| `ZONEDOSE_ROUTING_URL` | application | the routing engine, to draw a route on the map; empty: routes can only be imported |
| `ZONEDOSE_PLACES_URL` | application | an Overpass server, for the places of OpenStreetMap; empty: only the places people save |

Both containers must get the same hostnames. The admin of a tenant answers only on its admin hostname (404 elsewhere); the `Default` tenant is the platform administration, so its site and admin host are the same. The admin hostnames should be routed only on a private network, never published on the Internet.

The App_Data volume (`/app-data` in the image) is mounted by both containers.

## Release procedure

1. Production only: back up (below) before anything else.
2. Run the new image once with `migrate` and the migrator connection. It sets up any new tenant, enables on existing tenants the features their setup recipe lists, applies every pending migration, writes the configured hostnames into App_Data, and exits with 0. Any other exit code stops the release: the running version is untouched.
3. Replace the application container with the new image, app role connection.
4. Check `GET /api/health` on every site host: `200 {"status":"ok"}`. A `503 migrations-pending` means step 2 did not run for this version; roll back.

Rollback: start the previous image tag. If its migrations are incompatible with the database left by the new version, restore the backup taken in step 1 (database and App_Data together).

`scripts/smoke-test-image.sh` runs exactly these steps against a throwaway database, in CI and locally.

## Backup

Two things, always taken and restored together:

- **The database** (`pg_dump` of `zonedose_<env>`): every tenant's content, users and settings, and the profile photos (one 512×512 JPEG per person, some tens of KB). Also the photos on activities and points of interest: about 0.4 MB each (an estimate), at most 300 per person. A photo a person removed stays in the older dumps until they expire. The same holds for the Garmin data of a deleted account.
- **The App_Data volume**: `tenants.json` (tenants and hostnames), per-tenant settings, **per-tenant data protection keys** and media files. Without the keys, sign-in cookies are invalidated and every secret Orchard stored encrypted (for example the Google client secret, phase 3) can no longer be read.

The production backup includes both, every night. A restore of both together from the backup alone was tested on 2026-12-20 ([drill on the live site](superpowers/specs/2026-12-20-phase-6-backup-restore-design.md): same row counts and RLS policies, sessions and Garmin key still valid); repeat it after changes to the backup or the database layout.

## Routing engine

[BRouter](https://github.com/abrensch/brouter) (MIT licence) finds the way between two points of a route drawn on the map. It is a container of its own, optional: without it everything else works. It receives the points and nothing about whose they are. It logs the address of each request, so the application sends the points in the body, which the engine must accept (`-DusePOSTRequests=true`), and its output is thrown away.

Its data are files of 5 by 5 degrees, made every week from OpenStreetMap: `E5_N45` (255 MB) has the Aosta Valley, Piedmont north of 45° and most of Switzerland; `E5_N40` (70 MB) what is south of it. Outside them the page says that the area is not covered.

In development, create the container with its volume, once:

```sh
docker compose --profile planner create brouter
```

Fetch the data into the volume:

```sh
docker run --rm --user root -v zonedose-dev_brouter:/data curlimages/curl:8.17.0 -fL -o /data/E5_N45.rd5 https://brouter.de/brouter/segments4/E5_N45.rd5
```

Start the engine:

```sh
docker compose --profile planner up -d brouter
```

Then set `ZONEDOSE_ROUTING_URL=http://brouter:17777` in `.env` and start `web` again.

## Places of OpenStreetMap

Huts, passes, peaks and lakes with a name, between 44.0 and 46.6 north and 6.6 and 9.3 east, are copied into the database from a public [Overpass](https://wiki.openstreetmap.org/wiki/Overpass_API) server once a month. A background task looks every hour whether it is time: so the first copy comes within an hour of the start. The question has only area and kinds, always the same, and nothing about the installation or its people.

`ZONEDOSE_PLACES_URL` is the server, with its path: `https://overpass-api.de/api/`. Empty, as in development and CI, nothing is copied and people see only the places they saved.

A failed answer, or one with fewer than half of the places there were, changes nothing: the log says it, and the next try is six hours later. To make a new copy sooner, delete the rows of the table `..._zonedose_places` and start the application again.

The data are © OpenStreetMap contributors, under the [ODbL](https://opendatacommons.org/licenses/odbl/): the maps show the credit.
