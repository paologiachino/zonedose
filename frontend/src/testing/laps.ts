import type { GarminLap, GarminLaps } from '../app/features/garmin/garmin.service';

/** A synthetic lap: a minute, with nothing measured but what is told. */
export function lap(given: Partial<GarminLap> = {}): GarminLap {
  return {
    number: 1,
    start_s: 0,
    elapsed_s: 60,
    timer_s: null,
    distance_m: null,
    average_hr: null,
    max_hr: null,
    average_power_w: null,
    max_power_w: null,
    average_cadence_rpm: null,
    elevation_gain_m: null,
    elevation_loss_m: null,
    intensity: null,
    ...given,
  };
}

/** The laps of an activity, a hundred seconds each: none, unless told. */
export function laps(count = 0, given: Partial<GarminLaps> = {}): GarminLaps {
  return {
    activity_id: 5,
    pending: false,
    warmup_laps: 0,
    laps: Array.from({ length: count }, (_, i) =>
      lap({ number: i + 1, start_s: i * 100, elapsed_s: 100, average_hr: 110 + i * 10 }),
    ),
    ...given,
  };
}
