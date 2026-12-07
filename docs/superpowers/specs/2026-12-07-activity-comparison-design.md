# Comparison of two activities — design

Date: 2026-12-07 · Status: approved (2026-12-07)

## Intent

Paolo wants to put two of his activities side by side to see overall
improvement and where they differ: time in each heart rate and power zone,
the change in duration and distance, and the minimum, maximum and average of
what the watch measured. The usual case starts from a ride or run just done:
"how did it go compared with the last time on this loop?". So the comparison
starts from an activity page and proposes the activities on the same route
first. Picking any two activities from the list is the second way in.

This is the first of four steps agreed on 2026-12-07, in this order:

1. comparison of two activities (this document);
2. activity visibility (private or public, public by default; later everyone,
   friends, a list of people, groups), with a decision record on privacy
   (GDPR article 9, health data) and Garmin's Personal API terms;
3. shared cycling segments with leaderboards between people;
4. personal segments.

## Goals

- A comparison page with the two activities' figures side by side and the
  difference for each.
- A "Confronta con…" action on the activity page, suggesting activities of the
  same sport, those on the same route first.
- Any two of the user's activities can be compared: a different route, no
  route at all (indoor, gym, pool) or a different sport never blocks a
  comparison. The same route only ranks the suggestions (owner, 2026-12-07).
- Ticking two activities in the list and opening their comparison.
- Overlaid charts of the two tracks.

## Non-goals

- Time spent climbing: dropped for now (owner, 2026-12-07).
- Segments, leaderboards, comparing more than two activities, comparing with
  other people's activities (they come with steps 2 to 4).
- New data from Garmin: everything needed is already stored.
- A server-side comparison endpoint (see Approaches).

## Anti-goals (a failure even if it works)

- Seeing any activity other than the signed-in user's own: suggestions and
  comparison go through the existing per-user queries under RLS.
- Extra requests to Garmin: the comparison reads only Zonedose's tables.
- Green and red that mislead: a delta is coloured only when better or worse is
  unambiguous (rules below).

## Approaches

1. **Figures computed in the frontend, one new endpoint for the suggestions**
   (chosen by the owner, 2026-12-07). The comparison page loads the detail
   (`GET /api/garmin/activities/{id}`) and the track (`.../track`) of both
   activities through the existing endpoints and computes deltas, minimums,
   maximums, averages and the overlaid charts in the browser, reusing
   `format.ts` (`zones`, `trackCharts`, formatters). The backend adds only
   `GET /api/garmin/activities/{id}/similar`. Little new code; minimums come
   from the sampled track, so they are slightly approximate; activities
   without a track get the summary figures only.
2. **A backend comparison endpoint** `GET /api/garmin/compare?a=&b=` returning
   both activities, computed deltas and both tracks resampled on one distance
   grid. Tested in C# and reusable, but it repeats most of the detail endpoint
   for no other consumer today. Segments (step 3) will need server-side track
   matching anyway, with different rules (partial stretches, split times), so
   building it now saves nothing. Not chosen.

## Backend: similar activities

`GET /api/garmin/activities/{id}/similar?limit=` (default 20, at most 50).
404 when the activity is not the user's. Answer: a list of
`GarminActivityOut` (the list's shape, with `sport`), each with
`same_route: bool`, ordered:

1. same Zonedose sport category (`GarminSports`) as the reference only;
   the reference itself excluded;
2. `same_route` first, then by closeness of distance
   (`abs(distance - ref.distance) / ref.distance`), then most recent first.

**Same route.** Both activities have a stored track, and the two tracks follow
the same path: start points within 200 m, end points within 200 m, and the
(discrete) Hausdorff distance between the two tracks, simplified, under 150 m.
Candidates are filtered first by bounding-box overlap (`&&`, which uses the
existing GiST index on `track`), so only a few tracks are compared in full.
Distances are in metres (geography, or a projection good enough for ranking:
builder's call). The thresholds are constants in one place, to be tuned on real
rides. A loop ridden in the opposite direction counts as the same route
(Hausdorff ignores direction) — acceptable for a comparison.

When the reference has no track, `same_route` is false for every result and
the order is by distance closeness only.

The endpoint only suggests: it never limits what can be compared. Activities
of other sports are reachable through the panel's search and the list.

Tests (against the database, with `FakeGarmin` tracks): same route found,
different route with similar distance not marked, other sports excluded,
another user's activities never returned, reference without track, 404.
A Bruno request `bruno/garmin/list-similar.yml`.

## Frontend

### Ways in

- **Activity page:** a "Confronta con…" button opens a panel listing the
  suggestions (name, date, distance, duration, a "stesso percorso" badge).
  Choosing one opens the comparison page. The panel also has a search box and
  a sport filter (the list's existing `q` and `sport` filters on
  `GET /api/garmin/activities`), so any activity can be picked from there,
  whatever its route or sport. In pull request 3 the panel gains a
  link "Scegli un'altra attività" to the list in compare mode,
  `/activities?compare=<id>`: the starting activity is fixed at the top, and
  one tick opens the comparison (builder check, my call).
- **Activity list:** a checkbox on each row; with exactly two ticked, a
  "Confronta" button opens the comparison. Ticks are not kept in the address,
  but they survive filter changes and "carica altri" while the page stays open
  (builder check, my call).

### Comparison page: `/activities/compare?a=<id>&b=<id>`

`a` is always the more recent of the two (by start time), whichever way the
page was reached, and `b` the older; deltas are `a − b`, so "+2 min" means the
newer activity took two minutes more, and green reads as "I improved". The
links from the activity page and the list put the ids in that order. A
"scambia" link swaps them in the address on purpose, and the page then follows
the address as given (builder check, my call). If either id does not exist: "Attività non
trovata". Any two activities are allowed: when one or both have no track, the page
shows the summary figures, zones and power curve, and leaves out what only a
track gives (minimums, charts). Two activities of different sports are
allowed; the page shows a note and colours nothing.

Sections, each shown only when at least one activity has the data:

```
             Giro del lago (7 dic)   Giro del lago (30 nov)   Δ
Durata              1:42:10               1:48:30           −6:20   (green)
In movimento        1:38:05               1:41:12           −3:07   (green)
Distanza            42,1 km               42,3 km           −0,2 km
Dislivello +          512 m                 508 m            +4 m
Velocità media      25,7 km/h             25,1 km/h         +0,6     (green)
...
```

1. **Riepilogo:** total and moving duration, distance, elevation gain and
   loss, calories if present, Training Effect (aerobic, anaerobic), training
   load.
2. **Valori minimi, medi, massimi** for heart rate, speed or pace, power,
   cadence, altitude. Average and maximum from Garmin's summary where it has
   them, otherwise from the track; minimum from the track. Speed and pace
   have no minimum (it is 0 when standing still); average speed is Garmin's
   moving average. Power also shows normalized power.
3. **Tempo nelle zone:** heart rate zones 1–5 and power zones 1–7, two bars
   per zone with the time and the delta per zone. No colour on zone deltas.
4. **Curva di potenza:** both curves in one table, with the delta per
   duration.
5. **Grafici:** each chart of the detail page with both lines, `a` in the
   current colour, `b` in a second colour, with a legend. The x axis is
   distance when both tracks have it, otherwise elapsed time.
   `LineChart` takes one or more series (the current single-series use keeps
   working).

### When a delta is green or red

- Green when `a` is better, red when worse, grey otherwise:
  - less time over the same distance (distances within 2 %): better;
  - higher average speed or faster pace, higher average, normalized or
    maximum power, higher power-curve values: better;
  - lower average heart rate: better only if `a`'s effort is equal or
    better, otherwise grey. The effort is the average power when both
    activities have power, otherwise the average speed (or pace). "Equal"
    means within 2 % (builder check, my call).
- Everything else (distance, elevation, cadence, altitude, zones, Training
  Effect, load) is grey: more or less is not an improvement in itself.
- Activities of different sports: everything grey.

Pure functions for the deltas and the colour rules, unit-tested with Vitest
(no backend calls), next to `format.ts`.

## Delivery

Three pull requests to `staging`, each with tests:

1. Backend `similar` endpoint, its tests and Bruno request; this design
   document; the migration plan updated with the agreed order of the next
   steps.
2. Frontend comparison page and the "Confronta con…" panel on the activity
   page.
3. Frontend selection of two activities in the list, and the list's compare
   mode linked from the "Confronta con…" panel.

## Left to the builder

- The exact PostGIS functions for the same-route check (geography versus a
  projection, simplification tolerance), as long as the thresholds above hold
  and the query uses the bounding-box index.
- The second chart colour and the layout of the bars, within the existing
  Tailwind style.
- Names of new components and helpers.
