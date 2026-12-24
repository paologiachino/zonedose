# Measures of an activity in their own section (design)

Date: 2026-12-24. Status: approved.

## Intent

The charts of heart rate, speed or pace, power and cadence sit in the "Percorso" section, so an activity without a route (indoor cycling, padel) shows none. They move to a section of their own, "Andamento", which every activity with measures has.

Moving them is not enough. Today only activities with a start position have their FIT file downloaded, and `FitDecoder` drops the records without a position, so for the others there is nothing to draw.

## The page

- "Percorso" (activities with a GPS track only): map, elevation profile, form for a new segment.
- "Andamento", right after it: the charts, all at once or one at a time, as before. With a track they still follow the pointer of the map and of the profile and the stretch selected on the profile.
- Without a track the charts are drawn over time: the distance a watch estimates indoors is not reliable.
- Only charts with values are shown; a section with none is left out.
- Without measures, a line says whether the file is still to be downloaded or has none.

## The data

- A module-owned table, `zonedose_garmin_measures`, holds the points of the activities without a track: seconds from the start, heart rates, speeds, powers, cadences, distances, aligned. `user_id`, Row-Level Security, deleted with the activity, as the tracks.
- The sync also downloads the files of activities without a start position, within the same limits: newest first, 50 an hour for each user in the background, 10 for a sync the user asks for.
- `GET /api/garmin/activities/{id}/measures` returns them.

## Approaches

- **A table of its own (chosen).** Nothing that reads tracks changes.
- Tracks with an optional line. One table and one endpoint, but the map, the segments, the route index and the comparison all rely on every track having a line.

## Steps

1. The section, with the charts of the activities that have a track.
2. The data and the charts of the activities without one.

Not included: indoor activities in the comparison; activities entered by hand on Garmin, which have no file.
