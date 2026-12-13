# Frontend

Angular application with TypeScript and Tailwind CSS that talks to the Zonedose backend (Orchard Core, in `../src`) only through the API. It was built in the Sportlab repository and moved here, with its history, in phase 4 of the [migration plan](../docs/orchard-migration-plan.md); its first design is Sportlab's `docs/frontend-step-1.md`.

Status: sign-in with Google, waiting pages for pending and disabled accounts, user administration for administrators, silent session renewal; the Garmin connection (personal API key, sync now), the activity list and each activity's GPS track on a map; the comparison of two activities (`/activities/compare?a=&b=`, from "Confronta con…" on an activity page, or by ticking two activities in the list; `/activities?compare=<id>` fixes one and a tick picks the other), with deltas, zones, power curve and overlaid charts computed in the browser (`features/activities/compare.ts`). Activity visibility: the consent to share on the profile page (`features/garmin/garmin-sharing.ts`, the explanation is version 1 of what people consent to), a Pubblica/Privata switch on each activity page, and a lock on private activities in the list. Daily detail (`features/recovery/`): the recovery cards of the dashboard open `/recovery/{hrv|sleep|body-battery|heart-rate}/{date}`. Profile (`features/profile/`): `/profile` holds the Garmin connection (`/garmin` redirects there) and the profile photo, from a file or from Google, framed in the browser (`crop.ts` is the arithmetic, `photo-editor.ts` the mouse, touch and keyboard): only the framed square is sent, never the file.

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

## Planned pages

- Sign-in and onboarding (Google login, "pending approval" state).
- Private dashboard (HRV, training readiness, VO2max, training status, FTP, endurance score, sleep, heart rate).
- Activity list and search by sport type, with a detail view per sport.
- Map with contour lines and different styles per sport (MapLibre GL). The track map already uses MapLibre GL with OpenStreetMap raster tiles (`features/activities/track-map.ts`, and `features/segments/segments-map.ts` for all the segments at once; the shared part is in `shared/map/`), loaded only when a map is shown and behind a service so the provider can change in one place. The tile server sees which area is displayed.
- Awards, achievements, badges and goals.
- More on the profile page: Instagram and Komoot accounts, token for Claude.
- Administration: approval of registrations.

The interface text is in Italian for now; translations will use Angular's built-in i18n when the site becomes public.
