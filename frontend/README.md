# Frontend

Angular application with TypeScript and Tailwind CSS that talks to the Zonedose backend (Orchard Core, in `../src`) only through the API. It was built for Sportlab, the application before Zonedose, and moved here in phase 4 of the [migration plan](../docs/orchard-migration-plan.md).

Status: sign-in with Google, waiting pages for pending and disabled accounts, user administration for administrators, silent session renewal; the Garmin connection (personal API key, sync now), the activity list and each activity's GPS track on a map; the comparison of two activities (`/activities/compare?a=&b=`, from "Confronta con…" on an activity page, or by ticking two activities in the list; `/activities?compare=<id>` fixes one and a tick picks the other), with deltas, zones, power curve and overlaid charts computed in the browser (`features/activities/compare.ts`). Activity visibility: the consent to share on the profile page (`features/garmin/garmin-sharing.ts`, the explanation is version 1 of what people consent to), a Pubblica/Privata switch on each activity page, and a lock on private activities in the list. Daily detail (`features/recovery/`): the recovery cards of the dashboard open `/recovery/{hrv|sleep|body-battery|heart-rate}/{date}`. Profile (`features/profile/`): `/profile` holds the Garmin connection (`/garmin` redirects there) and the profile photo, from a file or from Google, framed in the browser (`crop.ts` is the arithmetic, `photo-editor.ts` the mouse, touch and keyboard): only the framed square is sent, never the file. Photos and posts (`features/attachments/`): the "Foto e post" section of an activity, also without a track; photos are made smaller in the browser (at most 1600 px a side, no metadata) before they are sent, posts are links that open Instagram, and on the full screen map they are only to look at. The card of one's own point of interest has them too, and deleting the point says how many go with it.

## Requirements

- Node.js 26 (the version is in `.nvmrc`; with nvm, `nvm use` in this folder).
- For pages that call the API: the backend running on `http://localhost:8080` (`docker compose up -d web` at the repository root, see the main README).

## Commands

Run from this folder.

```sh
npm ci                  # dependencies, exactly as in package-lock.json
npm start               # development server on http://localhost:4200
npm test                # unit tests (Vitest), in watch mode in a terminal
npm test -- --watch=false   # unit tests once, as CI runs them
npm run lint            # ESLint, required before a pull request
npm run format:check    # Prettier check; npm run format fixes the files
npm run build           # production build in dist/zonedose
```

## How it is built

- **Angular 22**, created with the Angular CLI: standalone components (no `NgModule`), signals for state, zoneless change detection, strict TypeScript and strict templates.
- **Tailwind CSS 4** through PostCSS (`.postcssrc.json`, `src/styles.css`).
- **Unit tests** with Vitest through `ng test`; `*.spec.ts` files sit next to the code they test.
- **ESLint** with `angular-eslint` (`eslint.config.js`) and **Prettier** (`.prettierrc`).

## Same address as the API

`npm start` forwards every `/api/...` request to the Zonedose backend on `http://localhost:8080` (`proxy.conf.json`). The browser sees one site, `http://localhost:4200`, so the backend's `SameSite=Strict` session cookie works without CORS. In staging and production the reverse proxy does the same job.

The proxy keeps the browser's `Host` header (`changeOrigin: false`): the backend builds the Google redirect URI from it, so Google sends the browser back to `http://localhost:4200/api/auth/google/callback`, which the proxy forwards to the backend. Register that URI in the development Google client and set the client in the repository's `.env` (see [docs/google-oauth.md](../docs/google-oauth.md)).

## Structure

```
src/app/
  app.ts, app.routes.ts, app.config.ts   root component, routes, application providers
  core/       session, interceptors (CSRF header, silent refresh), route guards, confirmation
  features/   one folder per area (auth, home, shell, admin, garmin, profile, activities, segments, recovery), each loaded only when its route opens
  shared/     small reusable components (logout button, the person's photo)
src/testing/  test helpers: synthetic users and a fake session
```

## Maps

MapLibre GL, loaded only when a map is shown and behind a service: `features/activities/track-map.ts` for one track, `features/segments/segments-map.ts` for all the segments at once, `features/routes/planner/planner-map.ts` to draw a route on. The map under them is chosen from a menu, once for all of them, and kept in the browser (`shared/map/map-styles.ts`): OpenStreetMap at first, three styles by Maptoolkit, OpenTopoMap. The provider of the chosen one sees which area is displayed, never the track. Licences and their conditions: [design](../docs/superpowers/specs/2026-12-27-map-styles-design.md).

The laps of an activity (`features/activities/lap-table.ts`, from two on) have a section of their own, and their beginnings are marked on every chart of the page (`laps.ts`). The warm-up is a number of laps from the start: chosen by the person and kept by the backend, otherwise what the watch's file says. With "Senza riscaldamento" the page shows the activity without it: `without-warmup.ts` gives the same figures as the backend's detail, null where they cannot be known of a part.

Every map has a button to the person's home (`features/poi/home-button.ts`), for who has a point of interest of that kind; its page provides a `PoiStore`, whose list of one's own is then asked for also with no point of interest switched on. Only the planner has the button to where the person is (`features/routes/planner/locate-button.ts`): the browser reads the position once at each press, on `localhost` or HTTPS only, and no request has it. A server that sends `Permissions-Policy: geolocation=()` forbids it.

What is shown over the map is chosen in one menu, `features/layers/layers-panel.ts`: points of interest, the person's segments of that sport (`map-layers.ts`, one instance and one remembered choice per page), the weather stations, which activities do not have, and the webcams. The stations and the webcams are on the map from the same zoom as the points of interest (`POI_ZOOM`). The webcams are on at first: the browser keeps what was switched on and off, so a layer added later starts as its page wants (`LAYERS_CHOICE`). Their list comes from `GET /api/routes/webcams`; the picture of one (`features/webcams/webcam-view.ts`) is loaded from its source only when it is opened. A point of interest is added from the map of an activity too (`features/poi/add-poi.ts`): with the right button, a long press or the button of the map, since a plain touch there reads the charts. While the weather is on, a map has every station, also without a route: the list comes from `GET /api/routes/stations` and sends no place. Of a route or a segment, at most three places are asked about, so that the stations near it say how far they are.

The map of an activity or of a segment can be as large as the window, from a button under its zoom: `?view=map` on the same page (`shared/map/full-map-view.ts`), so Back closes it and nothing is loaded again. `shared/map/full-map.ts` is the frame, with the boxes over the map, or one panel under it on a phone, and tells the map what they cover. A segment can be created on both: its stretch is chosen by touching the two ends on the map or by dragging on the elevation profile (`features/segments/segment-picker.ts`, shared by the two views). What else changes something (moving or renaming a segment, comparing, visibility) is only on the page.

A route is drawn in `features/routes/planner/`: `drawing.ts` has the points and every change to them, `legs.store.ts` the way between each two of them, asked of the backend (`/api/routes/legs`) and kept by its ends, `drawn-line.ts` the whole line and its figures. A drawn route opened again (`/routes/:id/edit`) has its legs from its saved line, so nothing is asked until something changes. Straight lines have their altitudes from the terrain tiles of the 3D view (`terrain.ts`), whose server sees the area. The page is there only where the backend has a routing engine: see "Routing engine" in [operations](../docs/operations.md).

## Planned pages

- Sign-in and onboarding (Google login, "pending approval" state).
- Private dashboard (HRV, training readiness, VO2max, training status, FTP, endurance score, sleep, heart rate).
- Activity list and search by sport type, with a detail view per sport.
- Awards, achievements, badges and goals.
- More on the profile page: Instagram and Komoot accounts, token for Claude.
- Administration: approval of registrations.

The interface text is in Italian for now; translations will use Angular's built-in i18n when the site becomes public.
