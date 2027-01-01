# Laps of an activity, and its figures without the warm-up

Approved by the owner on 2026-12-29. Three pull requests, one at a time.

## Intent

The watch splits an activity in laps, and Zonedose does not show them. Indoors, on the bike, the first
lap is often the warm-up: it lowers the averages of the work that follows. The owner wants to see the
laps, to say which are warm-up, and at times to see the activity without them.

## Goals

- A section "Lap" in the page of an activity with two laps or more: duration, distance, pace or speed,
  average and maximum heart rate, power and cadence, where they were measured. The laps are marked on
  the charts too.
- Warm-up: already marked when the file says so, otherwise marked by the person with a click, and
  remembered. It is one or more laps **from the start**, never one in the middle.
- A switch "Senza riscaldamento", there only when a lap is marked, and off when the page opens.

## Non-goals

- Guessing that the first lap is a warm-up because it is the first.
- Leaving out the cool-down, or any other lap.
- The list of activities, the comparisons and the statistics: they keep to the whole activity.

What would make it a failure even if it worked: figures without the warm-up taken for Garmin's, or an
activity losing its track or charts while its laps are being fetched.

## Approaches

Where the laps come from:

- **The FIT file** (chosen): the same file, reader and download as the track, with the start of each lap
  and its intensity. The file is not kept, so the activities already here need another download.
- Another endpoint of the Personal API: the same number of requests, and a second format to follow.
- Garmin's list of activities, already stored: it has only the number of laps.

The figures without the warm-up:

- **Computed in the page** from the series it already has (chosen): nothing to store or to keep in step.
- Computed by the server: useful the day lists or statistics need them, which is a non-goal here.

## Data

- Table `zonedose_garmin_laps`: one row for each lap, `user_id` and Row-Level Security, deleted with the
  activity. The start is in seconds from the first point of the track, or from the first measure of an
  activity without one: the same zero as the series, so a lap can be found in them. It is negative when
  the watch started before it had a position.
- `laps_read` on the activity: whether its file was read for laps. Apart from `track_status`, which would
  hide the track, and have its segments examined again, until the download.
- The synchronisation reads the files never read first, then those with laps to fetch: only activities
  whose summary counts two laps or more. They share the limit of files for each synchronisation.
- `warmup_laps` on the activity (second pull request): how many laps from the start are warm-up. Null
  when the person did not choose, and then the laps the file calls warm-up count.
  Chosen with `PUT /api/garmin/activities/{id}/laps/warmup`; one lap always remains out of it, also
  when the file changes afterwards. A file that calls every lap warm-up counts as none.

## Without the warm-up (third pull request)

| Figures | |
|---|---|
| Duration, distance, speed or pace, climb and descent, heart rate, power, cadence | Computed |
| Charts | Without the first part |
| Time in zones, normalized power, best power | Computed when the data are enough, otherwise not shown |
| Calories, load, training effect, VO2 max | Garmin's, marked as of the whole activity |
| Map and segments | As they are |

Where the laps have a figure of their own (duration, distance, climb, averages and maxima), it comes from
them: it is what the watch counted, without the pauses, and it agrees with the table of the laps. The series
give the rest, and what a lap lacks. What cannot be known of a part is not shown: moving time, pace
adjusted for the slope, technique, respiration, TSS and intensity factor. The elevation profile stays
whole, since a segment is chosen on it.

The page says that the figures are computed by Zonedose, and can differ a little from Garmin's.

## Pull requests

1. Laps read, stored, fetched for the activities already here, and served by
   `GET /api/garmin/activities/{id}/laps`.
2. The section "Lap", the marks on the charts and the warm-up mark.
3. The switch and the figures without the warm-up.
