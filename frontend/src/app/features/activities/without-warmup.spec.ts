import { lap } from '../../../testing/laps';
import type { GarminActivityDetail } from '../garmin/garmin.service';
import {
  bestPower,
  Measured,
  measuredFrom,
  normalizedPower,
  powerBySecond,
  secondsInZones,
  withoutWarmup,
} from './without-warmup';

/** A ride of 300 s: 100 easy, 200 hard. */
const seconds = Array.from({ length: 301 }, (_, i) => i);
const easy = (low: number, high: number) => seconds.map((s) => (s < 100 ? low : high));
const RIDE: Measured = {
  seconds,
  heart_rate: easy(100, 150),
  distance_m: seconds.map((s) => s * 10),
  speed_mps: easy(8, 11),
  power_w: easy(100, 200),
  cadence_rpm: easy(70, 90),
};

const LAPS = [
  lap({ number: 1, elapsed_s: 100 }),
  lap({ number: 2, start_s: 100, elapsed_s: 100 }),
  lap({ number: 3, start_s: 200, elapsed_s: 100 }),
];

const WHOLE: GarminActivityDetail = {
  activity: {
    id: 7,
    name: 'Synthetic ride',
    type: 'indoor_cycling',
    sport: 'cycling',
    start_time: '2026-11-01T06:30:00Z',
    duration_s: 300,
    distance_m: 3000,
    elevation_gain_m: null,
    average_hr: 133,
    max_hr: 150,
    calories: 300,
    start_lat: null,
    start_lon: null,
    has_track: false,
    visibility: 'private',
  },
  durations: { moving_s: 300, elapsed_s: 300 },
  elevation: { loss_m: null, min_m: null, max_m: null },
  speed: { average_mps: 10, max_mps: 11, grade_adjusted_mps: null },
  cadence: {
    run_average_spm: null,
    run_max_spm: null,
    bike_average_rpm: 83,
    bike_max_rpm: 90,
  },
  running_dynamics: {
    stride_length_cm: null,
    ground_contact_ms: null,
    vertical_oscillation_cm: null,
    vertical_ratio: null,
  },
  power: {
    average_w: 167,
    max_w: 200,
    normalized_w: 184,
    training_stress_score: 9,
    intensity_factor: 0.92,
    curve: [
      { seconds: 60, watts: 200 },
      { seconds: 300, watts: 167 },
    ],
  },
  training: {
    aerobic_effect: 3,
    anaerobic_effect: 1,
    effect_label: null,
    load: 50,
    vo2max: 50,
  },
  hr_zones_s: [100, 0, 200],
  power_zones_s: null,
  respiration_avg: 30,
  body_battery_change: -5,
};

describe('withoutWarmup', () => {
  it('has the figures of the rest from the series, where the laps lack them', () => {
    const { detail, from, warmup_s } = withoutWarmup(WHOLE, LAPS, 1, RIDE)!;
    expect([from, warmup_s]).toEqual([100, 100]);
    expect(detail.activity).toMatchObject({
      duration_s: 200,
      distance_m: 2000,
      average_hr: 150,
      max_hr: 150,
      elevation_gain_m: null,
    });
    expect(detail.speed).toMatchObject({ average_mps: 10, max_mps: 11 });
    expect(detail.cadence).toMatchObject({ bike_average_rpm: 90, run_average_spm: null });
    expect(detail.power.average_w).toBe(200);
    expect(detail.power.normalized_w).toBeCloseTo(200);
    // Five minutes no longer fit
    expect(detail.power.curve).toEqual([{ seconds: 60, watts: 200 }]);
    expect(detail.hr_zones_s).toEqual([0, 0, 200]);
  });

  it('keeps what is of the whole activity, and drops what cannot be known of a part', () => {
    const { detail } = withoutWarmup(WHOLE, LAPS, 1, RIDE)!;
    expect(detail.activity.calories).toBe(300);
    expect(detail.training).toEqual(WHOLE.training);
    expect(detail.body_battery_change).toBe(-5);
    expect(detail.durations.moving_s).toBeNull();
    expect(detail.power.training_stress_score).toBeNull();
    expect(detail.respiration_avg).toBeNull();
  });

  it('prefers what the watch counted for the laps, each for how long it lasted', () => {
    const laps = [
      lap({ elapsed_s: 100 }),
      lap({
        start_s: 100,
        elapsed_s: 90,
        timer_s: 50,
        distance_m: 600,
        average_hr: 140,
        max_hr: 145,
      }),
      lap({ start_s: 200, elapsed_s: 150, distance_m: 1000, average_hr: 160, max_hr: 170 }),
    ];
    const { activity } = withoutWarmup(WHOLE, laps, 1, RIDE)!.detail;
    expect(activity.duration_s).toBe(200);
    expect(activity.distance_m).toBe(1600);
    expect(activity.average_hr).toBe(155);
    // Never more than the whole activity
    expect(activity.max_hr).toBe(150);
  });

  it('doubles the strides of a run, and counts its climb', () => {
    const run: GarminActivityDetail = {
      ...WHOLE,
      activity: { ...WHOLE.activity, sport: 'running', elevation_gain_m: 100 },
      cadence: { ...WHOLE.cadence, run_average_spm: 160, run_max_spm: 200, bike_average_rpm: null },
    };
    const track = { ...RIDE, altitude_m: seconds.map((s) => 500 + s) };
    const { detail } = withoutWarmup(run, LAPS, 1, track)!;
    expect(detail.cadence).toMatchObject({ run_average_spm: 180, run_max_spm: 180 });
    expect(detail.activity.elevation_gain_m).toBeGreaterThan(195);
    const counted = LAPS.map((l) => ({ ...l, elevation_gain_m: 30 }));
    expect(withoutWarmup(run, counted, 1, track)!.detail.activity.elevation_gain_m).toBe(60);
  });

  it('is nothing without a warm-up, or when the series end before the rest', () => {
    expect(withoutWarmup(WHOLE, LAPS, 0, RIDE)).toBeNull();
    expect(withoutWarmup(WHOLE, LAPS, 1, measuredTo(100))).toBeNull();
  });

  const measuredTo = (end: number): Measured => ({
    seconds: seconds.slice(0, end),
    heart_rate: RIDE.heart_rate.slice(0, end),
    distance_m: RIDE.distance_m.slice(0, end),
    speed_mps: RIDE.speed_mps.slice(0, end),
    power_w: RIDE.power_w.slice(0, end),
    cadence_rpm: RIDE.cadence_rpm.slice(0, end),
  });
});

describe('the time in zones', () => {
  it('leaves out a pause and what is below the first zone', () => {
    expect(secondsInZones([90, 110, 130, 130], [0, 5, 10, 500], [100, 120, null])).toEqual([
      5, 10, 0,
    ]);
  });
});

describe('the power second by second', () => {
  it('holds a value until the next one, without the pauses', () => {
    expect(powerBySecond([1, 2, 3, 4], [0, 1, 3, 4])).toEqual([1, 2, 2, 3]);
    expect(powerBySecond([1, 2, 3], [0, 1, 2])).toHaveLength(2);
  });

  it('is not known where the watch saved few values, or none', () => {
    expect(powerBySecond([1, 2, 3], [0, 8, 16])).toBeNull();
    expect(powerBySecond([null, null], [0, 1])).toBeNull();
  });

  it('gives the normalized power and the best averages', () => {
    const steady = Array.from({ length: 60 }, () => 150);
    expect(normalizedPower(steady)).toBeCloseTo(150);
    expect(normalizedPower(steady.slice(0, 20))).toBeNull();
    // Uneven work weighs more than its average
    const uneven = Array.from({ length: 600 }, (_, i) => (i % 200 < 100 ? 100 : 300));
    expect(normalizedPower(uneven)!).toBeGreaterThan(220);
    expect(bestPower([1, 5, 7, 1], [2, 4, 9])).toEqual([
      { seconds: 2, watts: 6 },
      { seconds: 4, watts: 3.5 },
    ]);
  });
});

describe('measuredFrom', () => {
  it('keeps the clock of the whole', () => {
    const rest = measuredFrom(RIDE, 100);
    expect(rest.seconds[0]).toBe(100);
    expect(rest.power_w).toHaveLength(201);
    expect(rest.altitude_m).toBeUndefined();
  });
});
