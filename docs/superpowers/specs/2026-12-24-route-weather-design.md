# Weather on a planned route — design

Date: 2026-12-24 · Status: approach approved by the owner on 2026-12-24

"My call" marks a detail decided while writing: approving the plan confirms it.

## Intent

Before going out, the owner opens a planned route and sees what it is like there
now: cold at the top, rain or snow in the last days. It is the step left open by
"Weather, later" in the [design of the routes](2026-12-24-planned-routes-design.md).

## Goals

- The conditions measured near three places of the route: start, highest point,
  finish.
- For every value, where and when it was measured.

## Non-goals

- Forecasts (owner, 2026-12-24), warnings of danger, advice.
- Weather at each segment. (On activities already done: added on 2026-12-25, see the end.)
- Keeping measurements in Zonedose: `meteo-vda` has the archive.

## Anti-goals (a failure even if it works)

- "No data" shown as 0, or an old value shown as today's.
- A page of the route that does not open, or waits, because the weather does.
- Positions in the logs, or sent with anything that says whose they are.

## Approaches

| Approach | For | Against |
|---|---|---|
| **1. Zonedose's backend asks `meteo-vda`** (chosen) | The browser talks to Zonedose only; the login protects the route; works outside the home network the day Zonedose does | One more call for the server |
| 2. The browser asks `meteo-vda` | No backend work | The service must accept calls from other sites, and must be reachable wherever Zonedose is |
| 3. Zonedose copies the measurements | No call at reading | Two archives, and old data |

## Which places

- Start, highest point (the first, if several are as high) and finish.
- Two of them within 1 km in a straight line and 100 m of height become one
  place with both names: "Partenza e arrivo" on a loop, "Arrivo e punto più alto"
  on a climb (my call, starting values).
- A shared place has the height of its top, or else the one that is known.
- Without altitudes there is no highest point, and the station is chosen by
  distance only: the page then gives the height of the station, not the difference.

## API

`GET /api/routes/{id}/conditions`, active users only, own routes only:

- `200`: `source`, and `points`, each with `roles` (`start`, `highest`,
  `finish`), `from_start_m`, `elevation_m`, and `current`, `last_24_hours`,
  `last_72_hours` as `meteo-vda` gives them.
- `204`: this installation has no weather service. The page shows nothing.
- `503`: the service does not answer, or not as expected.
- `404`: not the person's route.

It is a call of its own, made after the route is on the page. Its answer is not
stored nor cached: the service answers in milliseconds.

## The call to meteo-vda

- Address in `ZONEDOSE_WEATHER_URL`; in production, over the containers' internal
  network. Empty: no weather, everything else works.
- `POST /api/v1/conditions` with the places only: latitude, longitude, elevation.
  No name, no user, no number of the route.
- 8 seconds at most, no second try, an answer of 256 KB at most, no redirects
  (my call).
- A failure is logged with its kind, never with the places.

**Privacy.** The design of the routes forbade sending positions to a service that
did not receive them. The owner accepted this exception on 2026-12-24: at most
three places, to the owner's own service, which neither stores nor logs them.

## Page

A section after the map and the profile, before "I tuoi segmenti":

As cards, one for each place (the default), or as a table with the places side by
side; the choice is kept in the browser. Paolo asked for both, with a switch.

```
Condizioni misurate vicino al percorso            [Schede] [Tabella]

Partenza            Punto più alto        Arrivo
580 m               km 38,2 · 2469 m      1200 m
4,2 °C              -7,8 °C (2)           1,5 °C
Vento  6 km/h NO    Neve  84 cm (3)       ...
[Mostra di più]
(1) Stazione Aosta  (2) Stazione ...      (4) Stazione ...
    a 2,1 km ...
    Misurato alle 15:00
    [Aggiorna]
```

On the map of the route, a numbered button for each station the section takes its values
from, with the same number; the other stations are not shown. Pressed, it opens a popover
with what that station says, its hour and "Aggiorna". It closes with Esc, its button, or a
press on the map beside it. The first view takes in the stations too, unless the person has
already moved the map. `meteo-vda` gives the position of each station; where it does not (an
older version) there is only the section.

- A place can have values of more than one station: then each has its station's number.
- A station says the hour of its last value shown; an earlier value says its own. A day
  other than today is said: "ieri alle 23:00".
- A period whose last hour is more than 6 hours old says so: "fino alle 3:00". The
  stations are read every 4 hours, so 5 is normal.
- A period with more than 2 hours missing says so: "(misurate 14 ore su 24)". Those
  after its last value do not count: they are still to come.
- "Aggiorna", beside each station, has it read now: `POST /api/routes/stations/{id}/read`,
  then the page asks for the conditions again. Only the number of the station is sent.
  The limits are those of `meteo-vda`: once an hour for a station ("Già aggiornata"),
  10 an hour in all. Not shown where the service cannot do it (`can_read_stations`).
- No change in the snow is "invariata": "0 cm" would read as no snow.
- "Precipitazioni", not "pioggia": in winter the gauge melts snow (my call).
- "Mostra di più" opens humidity, one hour of precipitation and the last 72 hours.
- On a page left open the weather is asked again: when the person comes back, or every
  15 minutes. Old values never stay as if they were new.
- Wind in km/h, with the direction it comes from. The service gives m/s.
- `meteo-vda` does not say why a value is missing, so the page has one sentence
  for a place without any: "Nessun dato da stazioni vicine". It is what routes
  outside Valle d'Aosta will show.
- Service not answering: "Il meteo non è disponibile in questo momento."
- "Notte e corallo" rules, and no horizontal scroll at 375 px.

## Testing

A fake weather service, never the real one, and made-up values. The places
chosen; each answer of the API; what is sent; nothing in the logs; the page with
each case above.

## Delivery

1. Backend, to `staging`.
2. Page, to `staging`.
3. `staging` to `main`.
4. One line in the production stack.

Real values appear only once the collection of `meteo-vda` is switched on, which
is a separate decision of the owner.

## The same on activities (2026-12-25)

Approved by the owner on 2026-12-25: the conditions of **now**, on the map of an activity,
with a link to the website of `meteo-vda` for the details.

- `GET /api/garmin/activities/{id}/conditions`: as for a route, for the person's own
  activities with a track; `404` for the others. The same places, and nothing else sent.
- Only the numbered stations on the map and their popover, not the section with the
  cards. The page says that it is the weather of now, not that of the activity, and
  whose data they are.
- The popover, on routes too, has "Dettagli su Meteo VdA": the page of that station. The
  address comes from `ZONEDOSE_WEATHER_SITE_URL`, since the one Zonedose calls is internal
  and no browser can open it. Empty: no link.
- Considered and left for later: what was measured during the activity, from the
  archive; it needs a change in `meteo-vda`. No forecasts.

## One menu for what a map shows (2026-12-29)

Asked by the owner on 2026-12-28. This replaces the section above, apart from the link
to the details.

- The weather is no longer on the map of an activity, and
  `GET /api/garmin/activities/{id}/conditions` is gone.
- One menu on the maps of the planner, a route, a segment and an activity: a switch for
  each kind of point of interest, one for the person's segments of that sport, and one
  for the weather, except on activities. "Avvicinati per vedere i POI" is written in the
  menu only, no longer over the map.
- `POST /api/routes/conditions`: the conditions near a line that is not a saved route.
  The browser sends two or three places (start, highest, finish), never the line. They
  are neither stored nor logged; the answer is that of a route.
- Each page keeps its own choice in the browser. At first each shows what it showed
  before: segments on in the planner, weather on for a route, nothing on a segment or
  an activity.

Decided on 2026-12-29: the stations have no numbers any more. On every map they are the sun
behind a cloud, in a square; the cards and the table of a route write the name of the
station where the values of a place come from more than one.

Decided on 2026-12-29 too: while "Dati meteo" is on, a map has every station that measured
something in the last 24 hours, with or without a route; "Mappa dei POI" has the switch as well,
off at first. Activities stay without weather. `GET /api/routes/stations` joins `/stations` and
`/stations/latest` of meteo-vda: the question is the same for everyone and carries no place. The
stations near a route keep saying how far they are, and only they are in the first view of its map.
`/stations/latest` does not say whether stations can be read on request, so without a route the
button "Aggiorna" is not there.
