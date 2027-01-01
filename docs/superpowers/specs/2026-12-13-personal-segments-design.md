# Personal segments — design

Date: 2026-12-13 · Status: approved by the owner on 2026-12-13

## Intent

A segment is a stretch of road, trail or ski track with a start, an end and a
direction. Each time a person covers it, Zonedose records the pass, so they can
see whether they are getting faster on the stretches that matter to them.

This brings forward step 4 of the order agreed on 2026-12-07 (personal
segments) and sets step 3 (leaderboards between people) aside: both need the
same segments and passes, and the personal part depends on nobody's consent nor
on Garmin's Personal API terms (owner, 2026-12-13).

## Goals

- Segments for **cycling, cross-country skiing and hiking** (owner, 2026-12-13).
- Zonedose **proposes** segments, the person confirms them (owner, option C).
- Proposals are climbs **and significant flat stretches** (owner).
- A person can also create one from any stretch selected on an activity's
  elevation profile.
- A personal ranking of the passes on each segment.

## Non-goals

- Leaderboards between people, sharing a segment, the hidden circle around home
  and a new consent version: a later step (owner). Decision 0004 stays open on
  Garmin's terms and on the privacy zone.
- Other sports: adding one is a row in the sport table below.
- Descents as proposals. They can be created by hand.
- Heart rate on passes. It stays on the activity page.
- Place names from an online service: it would send the person's positions out.
- Editing a segment's ends: delete it and create it again.

## Anti-goals (a failure even if it works)

- A list flooded with proposals nobody cares about.
- A pass counted on a parallel road, in the other direction or after a detour.
- Anyone seeing another person's segments or passes.
- A dismissed proposal coming back.
- A manual sync made slow by the calculations.

## Approaches

1. **Passes stored in their own table** (chosen by the owner, 2026-12-13): each
   is worked out once, when a track arrives or a segment is created. Pages open
   at once, and a later leaderboard can read passes without reading tracks. It
   has to be worked out again when a track or the thresholds change.
2. **Passes worked out when the page opens**: nothing to keep up to date, but
   slower with every activity, and a leaderboard would have to read other
   people's whole tracks. Not chosen.

Who creates segments: by hand only, automatic only, or proposals to confirm.
The owner chose the last.

## Sports and thresholds

All numbers are starting values (my call), kept together in one place in the
code, to be tuned on the owner's real activities. None has been tried on real
data yet.

| | Cycling | Cross-country skiing | Hiking |
|---|---|---|---|
| Garmin types | the cycling category, without e-bikes, virtual and indoor rides | types containing `cross_country` or `skate_ski` | types containing `hiking` |
| Distance allowed from the line | 25 m | 25 m | 40 m |
| Climb: length | 500 m or more | 300 m or more | 500 m or more |
| Climb: average grade | 3% or more | 3% or more | 8% or more |
| Climb: gain | 30 m or more | 20 m or more | 100 m or more |
| Flat: length | 2 to 10 km | 1 to 5 km | 1 to 5 km |
| Flat: average grade | within ±1% | within ±1.5% | within ±2% |
| Shortest segment by hand | 300 m | 300 m | 300 m |

- A segment belongs to one of these sports and only counts activities of that
  sport (my call): a trail ridden and walked gives two segments.
- Classic and skating share one ranking, with the technique shown (my call):
  Garmin users report skating arriving as classic, so separate rankings would
  be wrong silently.

## How a pass is recognised

1. Candidate activities: same person, same sport, track near the segment.
2. The track comes within the allowed distance of the start, and later of the
   end. Each crossing is the nearest approach to that point.
3. Between the two, every part of the track stays within the allowed distance
   of the segment, and every part of the segment is covered, in order.
4. The distance covered is within 5% of the segment's length.

The time is the difference between the two crossings, interpolated between GPS
points, stops included. The time moving is stored and shown beside it: on a hike
the two can be far apart. The ranking uses the time with stops (my call, the
usual rule for segments). Differences of one or two seconds are within GPS
error, and the segment page says so.

An activity can have several passes on one segment (laps); all are kept and may
not overlap. A segment that is a closed loop is allowed.

## How proposals are found

Looking at one activity with a track:

- **Climb**: a stretch that meets the thresholds on smoothed altitude. Short
  flat or descending parts do not end it, as long as they lose no more than 10 m
  and last no more than 200 m. It needs passes in **at least 2 activities**, this one included.
- **Flat**: a stretch that the person has covered in **at least 3 activities**
  in the same direction, that meets the thresholds, and that has no altitude swing of
  more than 10 m every kilometre. It begins and ends where the person's
  routes part, where a climb begins or ends, or where this activity stopped for
  more than 30 seconds. What is longer than the maximum is cut into equal parts;
  what is shorter than the minimum is dropped. Repetition is what makes a flat
  stretch "significant" (my call): the terrain alone cannot tell.

Laps within one activity count once towards these minimums (my call): one
session on a ski loop must not be enough for a proposal. All laps still count as
passes once the segment exists.

**Where routes part** (my call): walking along the stretch from its start, it
ends where fewer than 3 activities go on, or fewer than half of those that
covered it from its start. With 20 rides on the first 2 km and 3 of them going on
together for 2 more, the result is a 2 km flat with 20 rides, and the next 2 km
are looked at as a stretch of their own.

A candidate is discarded when it is nearly the same stretch as a segment of that
person and sport, whether proposed, confirmed or dismissed: same direction, and
the part in common is 70% or more of **both** (my call). So a dismissed 500 m
ramp does not block the 10 km climb that contains it, and one segment can lie
inside another.

Activities without altitude give no proposals. At most 5 proposals are shown at
a time, most passes first (my call).

## Data

Two tables in the Garmin module, with `user_id` and Row-Level Security like the
others, created by the migrate step:

- **Segments**: id, user, sport, kind (`climb`, `flat`, `custom`), name, status
  (`proposed`, `confirmed`, `dismissed`), the line (PostGIS, WGS 84), length,
  gain, loss, average grade, altitudes along the line, when it was created.
- **Passes**: segment, user, activity, pass number within the activity, start
  time, seconds with stops, seconds moving, distance, average speed, average
  power (null without a power meter). Deleted with their segment or activity.

Each activity also records which version of its track and of the rules it was
last examined with. A new or re-fetched track, or a new version of the rules, is
examined again: its passes are replaced, confirmed and dismissed segments are
never touched. A change of rules also works out every segment's passes again, and
replaces the proposals not yet answered. An activity whose Garmin type changes
is examined again too, even if its track is not fetched again.

## When it runs

- **A new track**: passes on existing segments, then proposals.
- **A segment created by hand**: past activities are examined at once, and the
  answer already has the passes.
- **The history**: in the hourly task, newest first, a limited number of
  activities per person and run. It is separate from the Garmin sync, which skips
  people whose key was refused: their history is examined all the same.
- A failure on one activity is logged without positions and never fails a sync.
- The manual sync examines only the tracks it has just stored (at most 10).

## API

Under `/api/garmin/segments`, active users only, each with a Bruno request:

- `GET /segments?status=&sport=`: segments with the number of passes, the best
  time and the last pass.
- `POST /segments`: `{ activity_id, from, to, name }`, where `from` and `to` are
  positions in that activity's track; 422 if too short, for a sport without
  segments, or for a bad range; 404 if the activity or its track is not theirs.
- `GET /segments/{id}`: the segment, its line and altitudes, and all its passes.
- `PATCH /segments/{id}`: `{ name?, status? }`; confirm or dismiss a proposal,
  rename.
- `DELETE /segments/{id}`: deletes it and its passes. A confirmed segment that
  came from a proposal becomes `dismissed` instead, so it is not proposed again.
- `GET /activities/{id}/segments`: the passes of one activity, each with its
  position in the ranking and the difference from the best.

## Frontend

- **"Segmenti"** in the menu, page `/segments`: proposals on top, then the
  confirmed segments with a sport filter.

  ```
  Proposti
  ┌──────────────────────────────────────────────┐
  │ Ciclismo · Salita di 3,2 km · 6,1% · D+ 195 m│
  │ Percorsa 7 volte · migliore 11:42            │
  │ Nome [ Salita di 3,2 km al 6%   ]            │
  │ [Crea segmento]   [Non mi interessa]         │
  └──────────────────────────────────────────────┘
  ```

- **Segment page** `/segments/:id`: map, elevation profile, the ranking, and a
  chart of the times by date.

  ```
  #  Data         Tempo   In movimento  Velocità  Potenza  Dal migliore
  1  12 set 2026  11:42   11:42         16,4 km/h  268 W    —
  2   3 ott 2026  11:58   11:51         16,0 km/h  261 W    +0:16
  ```

  Each row opens its activity. Pace instead of speed for hiking.
- **Activity page**: a "Segmenti" section with the passes of that activity, its
  position and the gap from the best; and, with a stretch selected on the
  elevation profile, a "Crea segmento" button asking for the name.
- A proposal's name is made from its figures and can be changed.
- Empty page: says that proposals come after covering a stretch more than once,
  and how to create a segment by hand.

## Testing

- Pure tests on synthetic tracks: a good pass, the other direction, a parallel
  road, a detour, laps, a stop, sparse GPS points, a track starting mid-segment.
- Pure tests for climbs (with a short dip) and flats (repeated, not repeated,
  routes parting, longer than the maximum).
- Database tests: RLS on both tables, a re-fetched track, a deleted activity, a
  dismissed proposal not returning, one user never touching another's.

## Delivery

Three pull requests to `staging`, each usable on its own:

1. Backend: segments by hand, passes, API.
2. Frontend: segments page, segment page, activity page.
3. Proposals: climbs and flats, backend and frontend.

After the first release the thresholds are tuned with the owner on real rides.

## Left to the builder

- What runs in PostGIS and what in C#, names, table layout details, how the
  altitude is smoothed (the elevation profile already has a method), the number
  of activities examined per run.

## Addendum, 2026-12-29: choosing the stretch on the map

Approved by the owner. On a ski loop the elevation profile does not say which bend a point is, and
"Crea segmento" appeared only after dragging on it. So:

- "Crea segmento" is always under the map of an activity, and an icon among the buttons of the map,
  also on the full screen map. It asks to touch the start and the end on the track.
- Its direction is always the one travelled. On laps it is of the first lap that has it, and the
  order of the two touches says which part of the loop; without laps the order does not matter.
- The ends can be moved by 50 m before saving. Dragging on the profile works as before, now also on
  the full screen map.
