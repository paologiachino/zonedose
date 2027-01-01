# Daily detail pages: HRV, sleep, Body Battery, resting heart rate

Approved by the owner on 2026-12-13, with the activity type buttons (done
first, on their own). Two pull requests: the backend, then the pages.

## Intent

The dashboard shows one value per day. A person wants to open a day and see
how it got there: the HRV readings of the night, the composition of the
sleep, the Body Battery curve, the heart rate along the day.

## What the person gets

- Each of the four dashboard cards opens its page for a day. From there:
  another day, the same day's other three pages, the last 30 days.
- HRV: readings through the night, balanced range, average, highest 5
  minutes, status.
- Sleep: time in each phase, score and its components, bedtime and wake
  time, awakenings, respiration, heart rate, SpO2.
- Body Battery: curve of the day, charged and drained, effect of sleep and
  activities.
- Resting heart rate: heart rate along the day, lowest, highest, resting,
  average of 7 days.

## What Garmin's Personal API offers (OpenAPI description, 2026-12-13)

- HRV: `hrv-service/hrv/{date}`, readings with their local time.
- Body Battery: `wellness-service/wellness/bodyBattery/reports/daily`.
  Asked with `chunks=96`, which is documented as the lowest and highest
  reading of each of 96 intervals (a quarter of an hour); what comes without
  `chunks` is not described.
- Heart rate: `wellness-service/wellness/dailyHeartRate`.
- Sleep: totals of each phase only. The times of the single phases are not
  described, so there is no chart of the phases through the night. Everything
  else is in the summary each sync already stores.

None of the three requests has been tried with a real key yet: the format of
the times is read leniently for that reason.

## Approaches

- **Fetch a curve when its day is first opened, then keep it** (chosen): no
  backfill, and only the days a person looks at cost requests. The first
  opening waits for Garmin.
- Fetch with every sync: every page opens at once, but the first year would
  take about 800 requests, and Garmin answers 429 after about a hundred in an
  hour.
- Never store: simplest, but each opening spends two requests and nothing
  works while Garmin is down.

## Backend

- `GET /api/garmin/daily/{date}`: the day's stored figures, the list's and
  the ones only the pages show. Never calls Garmin. Null where there is
  nothing.
- `GET /api/garmin/daily/{date}/curves/{curve}`, `curve` being `hrv`,
  `body-battery` or `heart-rate`.
- Curves live in the daily metrics table as three more sources, Garmin's
  answer as it came: same key (user, day, source), same Row-Level Security,
  no migration. The list reads only the four synced sources.
- A curve is final when it was read at least two days after its day, as for
  the daily metrics; before, it is asked again when older than 10 minutes.
  "Garmin has nothing" is kept too, and asked again after a day, in case the
  watch was synced late.
- If Garmin fails and a curve is stored, the stored one is returned.
- Times are the watch's local wall clock, without an offset: a night spent in
  another time zone still reads 23:10.

## Not included

- Sharing: health data stay visible to their owner only.
- Curves in the sync or for more days at once.
