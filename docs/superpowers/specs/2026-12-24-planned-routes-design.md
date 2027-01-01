# Planned routes — design

Date: 2026-12-24 · Status: approved by the owner on 2026-12-24

"My call" marks a choice the owner has not made: approving this document
confirms it.

## Intent

The owner plans outings on Komoot and wants to see them in Zonedose, above all
to know which of their existing segments lie on the way: where they can measure
themselves against their past times. Weather along the route comes in a later
step, from a separate service (see "Weather, later").

## Goals

- Bring a tour planned on Komoot into Zonedose.
- Show it on a map with its elevation profile and figures.
- List the person's own segments it covers, in the order they are met, with the
  best time and the number of passes.

## Non-goals

- Planning or editing a route in Zonedose: that stays on Komoot. (Changed on 2026-12-27:
  [drawing a route on the map](2026-12-27-route-planner-design.md).)
- Automatic synchronisation with Komoot (see "Getting the route").
- Weather forecasts (owner, 2026-12-24: only the Valle d'Aosta stations).
- A planned date (my call): its main use was the forecast.
- Linking a planned route to the activity that later covers it, sharing a
  route, exporting it.
- Showing segments covered only in part (my call): they would give no pass.

## Anti-goals (a failure even if it works)

- Asking for or storing a Komoot password, or using Komoot's private API.
- A segment listed that riding the route would not count as a pass: a parallel
  road, or the opposite direction.
- Anyone seeing another person's routes. A route usually starts at home.
- Positions or route names in the logs, or sent to a service that does not
  receive them today. The map tile servers already see the area displayed.

## Getting the route

What was found on 2026-12-24:

- Komoot's [OAuth API](https://static.komoot.de/doc/auth/oauth2.html) needs
  credentials given by a Komoot account manager. No access open to a personal
  project was found.
- Komoot's [terms](https://www.komoot.com/terms-of-service) (section 1.4) forbid
  exporting tours other than with the export function offered. They do not
  mention automated access, which is not a permission.
- A planned tour can be downloaded as GPX, one at a time, when the region where
  it starts is unlocked
  ([Komoot support](https://support.komoot.com/hc/articles/10115477099674), read
  through a search result: the page itself refuses automated reading).

| Approach | For | Against |
|---|---|---|
| **1. GPX file exported by the person** (recommended) | Uses the function Komoot offers; no credentials; works with any planner | A manual step for each route, and again when the tour changes |
| 2. Komoot's OAuth API | Automatic | Credentials not available today; Komoot decides |
| 3. Share link read by the server, or the private API | Convenient | Outside the offered functions; breaks without notice; the private API needs the password |

If Komoot ever grants credentials, approach 2 becomes another way to fill the
same table; nothing here prevents it.

## Finding the segments

The matcher (`SegmentMatcher`) already compares shapes: direction, distance from
the line all the way, length. Only its last step, measuring the pass, needs
times. That step is separated: one function finds where a path covers a segment,
and is used both by the passes of activities and by planned routes. The passes
found on activities must not change, so `RulesVersion` stays the same and the
existing matcher tests must pass untouched.

- Only **confirmed** segments of the route's sport are compared (the query the
  activity examiner uses also returns the proposals: they are left out).
- The distance allowed from the line is **35 m**, 40 m on foot. Activities keep
  25 m (40 m on foot). It was the same 25 m at first: on a real route of 11 km
  over a segment, the drawn line cut one bend by 28 m and the segment was
  missing. A road that runs within 35 m of the segment for its whole length is
  now taken for it.
- The length may differ by **10%**, not 5% (my call, a starting value): a
  segment's length comes from the watch, a planned one from the drawn line, and
  on hairpins they differ more than two recordings do. The distance from the
  line still refuses detours and short cuts.
- A segment covered twice (laps) is listed twice.
- The result is worked out when the route is opened and not stored (my call):
  segments are created, moved and deleted, and a stored list would go stale.

| Approach | For | Against |
|---|---|---|
| **1. Reuse the matcher, at read time** (recommended) | One rule for "covers a segment"; never stale | Work at each opening |
| 2. PostGIS distance only | Little code | Ignores order and direction along the way |
| 3. Store the matches | Fast reads | Must be redone at every change of a segment |

## Reading the GPX

- Points of the track (`trk`), all its parts joined in order; without a track,
  those of the route (`rte`). Latitude, longitude, elevation if present.
- Times and everything else in the file are ignored, and the file is not kept.
- Distance is computed between points; gain and loss with the method used for
  segments, so they can differ from Komoot's figures.
- Limits (my call): 5 MB and 50,000 points; at least 2 distinct points; valid
  coordinates.
- The XML reader refuses DTDs and external references: the file is untrusted.
- No new dependency: .NET's own XML reader is enough.

## Data

A new module, `Zonedose.Routes` (my call): routes are not Garmin data, and they
exist without a Garmin key. It depends on `Zonedose.Garmin` for the segments.
It is enabled by the site's recipe, so the migrate step creates its table.

One table: id, `user_id`, name, sport, type, line (PostGIS, WGS 84), altitudes and
distances aligned with its points, length, gain, loss, when it was imported.

- Row-Level Security on `user_id`, like every personal table (decision 0002).
- Inserts take the `AccountLock`; an account cleanup empties the table when the
  account is deleted, in the same transaction.
- Sport: cycling, cross-country skiing, hiking, or other. "Other" has no
  segments. The person chooses it: the file is not a reliable source (my call).
- Type, optional: a kind of the sport, with Garmin's names, so that routes and
  activities can be compared. Road, gravel, mountain and e-bike; classic and
  skating; for "other" road running, trail, walking, snowshoes and ski touring;
  none for hiking. It is shown instead of the sport, and does not change the
  segments, except on an e-bike: it has none, as its rides do not count for them.

## API

Active users only, each endpoint with a Bruno request:

- `GET /api/routes`: the person's routes, latest imported first, with figures
  and without lines.
- `POST /api/routes`: `{ gpx, sport, type?, name? }`, with the text of the file. Without
  a name, the one in the file is used, or a generic one. 413 over the size
  limit, 422 for a file that is not a usable GPX, a wrong sport or type, or a bad name.
- `GET /api/routes/{id}`: the route with its line, distances, altitudes, and
  the segments covered: id, name, kind, length, average grade, start and end
  along the route (metres, and positions in the line to highlight it), passes,
  best time.
- `PATCH /api/routes/{id}`: `{ name?, sport?, type? }`. An empty type takes it away, and
  so does another sport.
- `DELETE /api/routes/{id}`.

A route of someone else answers 404, like one that does not exist. Names have 1
to 100 characters, as for segments.

## Frontend

**"Percorsi"** in the menu, under "Segmenti". Page `/routes`:

```
Percorsi                               [Importa GPX]
┌──────────────────────────────────────────────────┐
│ Giro del Gran San Bernardo                       │
│ Ciclismo · 84,2 km · D+ 1.920 m                  │
└──────────────────────────────────────────────────┘
```

Above the list, as in "Attività": the sports of the person's routes, then the types of
the chosen one, with how many each has, and a search in the name. The page has every
route already, so it filters them itself. The filters stay in the address.

Import: choose the file, the sport and its type, and change the name if wanted. The empty
page explains how to export the GPX from Komoot. Errors say what is wrong with
the file.

Page `/routes/:id`:

```
Giro del Gran San Bernardo        [Rinomina] [Elimina]
84,2 km · D+ 1.920 m · D- 1.915 m
┌ mappa ───────────────────────────────────────────┐
└──────────────────────────────────────────────────┘
┌ profilo altimetrico ─────────────────────────────┐
└──────────────────────────────────────────────────┘
Segmenti sul percorso (2)
 km 12,4  Salita di Etroubles   3,2 km · 6,1%
          migliore 11:42 · 7 passaggi
 km 31,0  Salita al colle       9,8 km · 7,4%
          migliore 48:10 · 2 passaggi
```

- Selecting a segment highlights it on the map and on the profile; its name
  opens the segment's page.
- With no segments, the page says so. For sport "other" it says that this sport
  has none.
- Map, profile and formats are those of the activity and segment pages, in the
  "Notte e corallo" style: no white text on coral, no colours by sport, no text
  cut with an ellipsis, no horizontal scroll at 375 px.

## Testing

Synthetic data only: no real GPX file enters the repository.

- GPX reader: track, several parts, route only, no elevation, not XML, a DTD,
  too large, too many points, bad coordinates.
- Matching: covered, opposite direction, parallel road, covered in part, laps,
  few points far apart, a drawn line shorter than the recorded one. The existing
  matcher tests stay as they are.
- API and database: each answer above, RLS, one person never reaching another's
  route, deletion with the account.
- Frontend: unit tests with the backend faked; pages checked at 375 px.

## Delivery

One pull request at a time, to `staging` and then from `staging` to `main` (owner,
2026-12-24; the first two went to `main` directly):

1. The matcher split in two, with no change in behaviour.
2. `Zonedose.Routes`: table, GPX reader, API without segments, cleanup.
3. Segments covered, in the route's answer.
4. `/routes`: list and import.
5. `/routes/:id`: map, profile, segments.

After step 5 the owner tries it with real Komoot files on their own segments,
and the 10% is confirmed or changed.

## Weather, later

Decided by the owner on 2026-12-24: only measurements from the Valle d'Aosta
stations, no forecasts; the weather service lives in its own repository
(`meteo-vda`), with the same technologies, and is queried through its API; its
website comes later. It gets its own design there. The route page will then get
a section with the conditions measured near the route, in its own design step.

## Left to the builder

- Names, table layout details, page composition from the shared pieces, whether
  a bounding-box check goes before the matcher, wording of the messages.
