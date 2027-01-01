# Drawing a route on the map: design

Date: 2026-12-27 · Status: approach and features approved by the owner on 2026-12-27

"My call" marks a choice the owner has not made: approving this document confirms it.

## Intent

The owner wants to plan an outing in Zonedose, seeing their own segments on the way, and not
only to import a GPX made elsewhere. This replaces the non-goal "planning stays on Komoot" of
the [design of planned routes](2026-12-24-planned-routes-design.md). Importing stays.

## Goals

- Draw a route by placing points on the map: it follows roads and paths between them.
- See distance, climb and elevation profile while drawing, and one's own segments on the map.
- Save it as a planned route like the others: same page, segments covered, weather.
- Open a drawn route again and change it.
- Download any route as GPX, to follow it on a watch.

## Non-goals, for now

Searching a place by name, suggested loops, turn-by-turn directions, sending a route to
Garmin, editing an imported GPX, drawing without connection.

## Anti-goals

- A person's points sent to anyone outside the home server, or written in a log.
- A route saved that is not the one seen on the screen.
- Losing a long drawing for a wrong touch.

## Approaches

| Approach | For | Against |
|---|---|---|
| **BRouter on the home server** (chosen) | MIT licence, made for bicycles, knows the elevation; the points stay at home | One more service and its data to keep up to date |
| OpenRouteService, hosted | Nothing to install | An account and a key, daily limits, it sees the points |
| Free lines without an engine | The simplest | Every bend by hand; segments badly recognised |

BRouter's public server was left out: no terms were found that let other applications use it, and
it [keeps the coordinates asked for about three weeks](https://brouter.de/privacypolicy.html).

## What the trial showed (2026-12-27)

BRouter 1.7.11, on a Mac, with the data of the Aosta Valley:

| Route | Profile | Length | Climb |
|---|---|---|---|
| Étroubles – Great St Bernard | `fastbike` | 18.0 km | 1,203 m |
| Aosta – Pila | `fastbike` | 19.3 km | 1,328 m |
| Aosta – Courmayeur | `fastbike` / `gravel` / `mtb` | 35.2 / 39.0 / 45.6 km | 717 / 1,118 / 2,910 m |
| Valnontey – Rifugio Sella | `hiking-mountain` | 6.1 km | 970 m |

- Each answer took under 0.5 s, 128 km included; about 140 MB of memory.
- **It logs the address of each request, coordinates included.** With the points in the body of
  a POST (off by default, `usePOSTRequests`) they are not logged. Its output is thrown away
  as well.
- **A straight line has no elevation.** Zonedose has to find it elsewhere (below).
- `mtb` looks for trails even far away: from Aosta to Courmayeur it climbs to 2,930 m. More points
  keep it where one wants.
- It crosses a glacier if that is the only way. The page says that the route must be checked.
- Outside its data it answers with an error that names the missing file.

## Drawing

Page `/routes/new`, from the button **"Disegna sulla mappa"** beside "Importa GPX". The button is
there only when the server has the engine.

- First the sport and its type, which decide the profile. Changing them works the route out again.
- A touch on the map adds a point at the end. A point can be moved, or removed from its
  own small menu. A touch on the line adds a point in the middle (my call).
- "Annulla" and "Ripeti" for every change. "Torna alla partenza" and "Andata e ritorno".
- "Linea dritta" joins the next points directly, for where the map has no path. A single leg
  can be switched from the menu of its end point.
- The person's confirmed segments of that sport are on the map, with their names at a touch
  when no point is being placed on them (my call: the name shows on hover or focus).
- Distance, climb and elevation profile stay up to date (below).
- Name and "Salva". Leaving with something not saved asks first (my call).
- The map has the styles and the zoom of the others. 3D is on the page of the route, not here
  (my call: placing points on a tilted map is imprecise).

```
Disegna un percorso
[Ciclismo] [Bici da strada]
┌ mappa ───────────────────────────────────────────┐
│  1 ───── 2 ──────── 3                            │
└──────────────────────────────────────────────────┘
[Annulla] [Ripeti] [Linea dritta] [Torna alla partenza] …
18,0 km · D+ 1.203 m · D- 7 m
┌ profilo altimetrico ─────────────────────────────┐
│ 1         2                ______________3       │
│ ____------------------------                     │
└──────────────────────────────────────────────────┘
Nome [                    ]                  [Salva]
```

### The elevation profile while drawing

Asked for by the owner on 2026-12-27. The chart of the activities and of the planned routes,
right under the map and the figures:

- It is there from the second point on, and changes at every point added, moved or removed.
  Before that, a line says that it comes with the second point.
- While a leg is being worked out the last profile stays, dimmed: it does not flicker.
- The pointer on the profile marks the place on the map, and the other way round. On a phone,
  a touch on the profile does the same.
- The points of the drawing are marked on it with their numbers (my call): one sees which leg
  has the climb.
- A straight leg without elevation leaves a gap, not a flat line.

Each leg between two points is asked for on its own and kept in the page: moving a point works out
two legs, not all of them.

| Sport, type | Profile |
|---|---|
| Cycling, no type or e-bike | `trekking` |
| Road | `fastbike` |
| Gravel | `gravel` |
| Mountain bike | `mtb` |
| Hiking, cross-country skiing, other | `hiking-mountain` |

For skiing there is no profile for groomed trails: the page suggests the straight line where the
path is not the right one.

## Elevation of a straight line

Read in the browser from the terrain tiles the 3D view already uses, every 25 m. Their server sees
which area is displayed, as today, not the points. Without them the leg has no elevation, and the
climb is that of the rest.

## Saving

What is saved is the line on the screen, not a new calculation: the page sends the line with its
altitudes, and the points. It is the person's own data, checked like that of a GPX.

- Table of the routes: a new nullable column `drawing` (`jsonb`), null for an imported route:
  `[{ "lon", "lat", "straight", "at" }]`, with `at` the position of the point in the line. It has the
  Row-Level Security of the table, and goes away with the route and the account.
- With it, opening a drawn route to change it asks nothing of the engine.
- Limits (my call): 2 to 100 points, 50,000 points in the line, 100 km between two points.

## API

Active users only, each with a Bruno request:

- `GET /api/routes/planner`: 200 when there is an engine, 204 when there is not.
- `POST /api/routes/legs`: `{ from: [lon, lat], to: [lon, lat], sport, type? }` →
  `{ coordinates, altitude_m }`. 422 with a `code`: `no_way` or `outside_area`, or wrong input;
  503 if the engine does not answer.
- `POST /api/routes/drawn`: `{ name, sport, type?, points, coordinates, altitude_m }` → 201 as the import.
- `PUT /api/routes/{id}/drawing`: the same body; 409 for an imported route.
- `GET /api/routes/{id}/gpx`: the file, with name, line and altitudes, without times.
- `GET /api/routes/{id}` gains `drawing`, null for an imported route.

## The engine on the server

- Official image `ghcr.io/abrensch/brouter`, version fixed, in the Zonedose stack: only on its
  internal network, no published port, read-only, memory limited, output thrown away.
- Data: `E5_N45` and `E5_N40`, 325 MB: all that is between 5° and 10° east and 40° and 50° north, so the
  Aosta Valley, Piedmont, Liguria, western Lombardy and the nearby France and Switzerland. A script
  fetches them once a month, checks them and restarts the engine; the old ones stay if it fails.
  The request says nothing about anyone. They are not in the backup: they can be fetched again.
- `ZONEDOSE_ROUTING_URL`, empty by default: no engine, no button.
- With the engine stopped, everything else in Zonedose works, saved routes included.

## Testing

Synthetic data only, and a fake engine: no test calls BRouter. Page tried at 375 px and on a
desktop width with the real engine on the developer's machine.

## Left to the builder

Names, composition of the page, how the history of changes is kept, wording of the messages.
