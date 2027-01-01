import type {
  GarminActivityDetail,
  GarminLap,
  GarminTrack,
  MeasuresOverTime,
} from '../garmin/garmin.service';
import { smoothedClimb } from './elevation';
import { hasDistance } from './format';
import { lapTime } from './laps';
import { powerZoneStarts } from './power-curve';
import { zoneStarts } from './zone-figures';

/** The series of an activity, with the altitude where there is a track. */
export type Measured = MeasuresOverTime & Partial<Pick<GarminTrack, 'altitude_m'>>;

type Values = readonly (number | null)[];

/** An activity seen from the lap after the warm-up on. */
export interface WithoutWarmup {
  /**
   * The activity with the figures of that part alone, null where they cannot be known. What is of
   * the whole activity by its nature (calories, training, Body Battery) is as Garmin has it.
   */
  detail: GarminActivityDetail;
  /** The time left out. */
  warmup_s: number;
  /** The first point of that part, among those of the whole activity. */
  from: number;
  hrStarts: (number | null)[] | null;
  powerStarts: (number | null)[] | null;
}

/** A longer step between two points is a pause, not time spent at the value before it. */
const MAX_STEP_S = 10;
/** Normalized power averages over this long. */
const NORMALIZED_WINDOW_S = 30;
/** Of the time with a power, the share that must have a value of its own: the watch can save fewer. */
const DENSE = 0.5;

/** The time each value lasted, pauses left out. */
function lasting(values: Values, seconds: readonly number[]): { value: number; time: number }[] {
  const spans: { value: number; time: number }[] = [];
  for (let i = 0; i < seconds.length - 1; i++) {
    const value = values[i];
    if (value != null) {
      spans.push({ value, time: Math.min(seconds[i + 1] - seconds[i], MAX_STEP_S) });
    }
  }
  return spans;
}

function mean(spans: readonly { value: number; time: number }[]): number | null {
  const time = spans.reduce((sum, s) => sum + s.time, 0);
  return time > 0 ? spans.reduce((sum, s) => sum + s.value * s.time, 0) / time : null;
}

function highest(values: Values): number | null {
  return values.reduce<number | null>(
    (max, v) => (v !== null && (max === null || v > max) ? v : max),
    null,
  );
}

/** No part of an activity beats the whole: noise that Garmin left out does not count here either. */
function atMost(value: number | null, whole: number | null): number | null {
  return value !== null && whole !== null ? Math.min(value, whole) : value;
}

/** A figure of every lap, or null when one of them lacks it. */
function ofAll(
  laps: readonly GarminLap[],
  read: (lap: GarminLap) => number | null,
): number[] | null {
  const values = laps.map(read);
  return values.every((v): v is number => v !== null) ? values : null;
}

const total = (values: readonly number[]) => values.reduce((sum, v) => sum + v, 0);

/**
 * Seconds in each zone. Null when its limits are not known. Without a limit, a zone was never
 * reached in the whole activity.
 */
export function secondsInZones(
  values: Values,
  seconds: readonly number[],
  starts: Values,
): number[] {
  const zones = starts.map(() => 0);
  for (const { value, time } of lasting(values, seconds)) {
    let zone = -1;
    starts.forEach((start, i) => {
      if (start !== null && Math.round(value) >= start) {
        zone = i;
      }
    });
    // Below the first zone, as Garmin: in none
    if (zone >= 0) {
      zones[zone] += time;
    }
  }
  return zones;
}

/** The power second by second, pauses left out; null when too few values were saved to tell. */
export function powerBySecond(values: Values, seconds: readonly number[]): number[] | null {
  const spans = lasting(values, seconds);
  const time = total(spans.map((s) => s.time));
  if (time <= 0 || spans.length / time < DENSE) {
    return null;
  }
  const power: number[] = [];
  let end = 0;
  for (const span of spans) {
    end += span.time;
    while (power.length < Math.round(end)) {
      power.push(span.value);
    }
  }
  return power;
}

/** The averages over a window of that many seconds, wherever it fits. */
function rolling(power: readonly number[], window: number): number[] {
  const averages: number[] = [];
  let sum = 0;
  for (let i = 0; i < power.length; i++) {
    sum += power[i] - (i >= window ? power[i - window] : 0);
    if (i >= window - 1) {
      averages.push(sum / window);
    }
  }
  return averages;
}

/** The fourth root of the mean fourth power of the averages over 30 seconds. */
export function normalizedPower(power: readonly number[]): number | null {
  const averages = rolling(power, NORMALIZED_WINDOW_S);
  return averages.length === 0
    ? null
    : (total(averages.map((w) => w ** 4)) / averages.length) ** 0.25;
}

/** The best average over each duration that fits. */
export function bestPower(
  power: readonly number[],
  durations: readonly number[],
): { seconds: number; watts: number }[] {
  return durations.flatMap((seconds) => {
    const averages = rolling(power, seconds);
    return averages.length === 0
      ? []
      : [{ seconds, watts: averages.reduce((max, w) => Math.max(max, w)) }];
  });
}

/** Where each zone starts, from the time Garmin counted in it, with where the first one does. */
function limits(values: Values, seconds: readonly number[], inZone: Values | null) {
  // A zone more, below the first and never counted, so that the first has a start as well
  return inZone && (zoneStarts(values, seconds, [0, ...inZone])?.slice(1) ?? null);
}

/**
 * The activity from the lap after its warm-up on; null when there is no warm-up, or when that part
 * is not in the series.
 *
 * What the watch counted for each lap comes first: it is what Garmin says, and it agrees with the
 * table of the laps. The series give the rest, and what a lap lacks.
 */
export function withoutWarmup(
  detail: GarminActivityDetail,
  laps: readonly GarminLap[],
  warmup: number,
  measured: Measured,
): WithoutWarmup | null {
  const rest = laps.slice(warmup);
  const from = rest.length > 0 ? measured.seconds.findIndex((s) => s >= rest[0].start_s) : -1;
  // One point alone lasts no time
  if (warmup < 1 || from === -1 || from >= measured.seconds.length - 1) {
    return null;
  }
  const { activity, speed, cadence, power } = detail;
  const seconds = measured.seconds.slice(from);
  const part = (values: Values | undefined) => (values ?? []).slice(from);

  const times = rest.map(lapTime);
  const duration = total(times);
  /** The mean of the laps, each for how long it lasted, or that of the series. */
  const averageOf = (read: (lap: GarminLap) => number | null, values: Values) => {
    const known = duration > 0 ? ofAll(rest, read) : null;
    return known
      ? total(known.map((v, i) => v * times[i])) / duration
      : mean(lasting(values, seconds));
  };
  const maxOf = (read: (lap: GarminLap) => number | null, values: Values, whole: number | null) => {
    const known = ofAll(rest, read);
    return atMost(known ? Math.max(...known) : highest(values), whole);
  };
  /** Only a figure the whole activity has: a sensor that measured nothing says nothing here. */
  const where = (whole: number | null, value: () => number | null) =>
    whole === null ? null : value();

  const distances = ofAll(rest, (l) => l.distance_m);
  const measuredDistance = () => {
    if (!hasDistance(measured)) {
      return null;
    }
    const along = part(measured.distance_m) as number[];
    return along.at(-1)! - along[0];
  };
  const distance = where(activity.distance_m, () =>
    distances ? total(distances) : measuredDistance(),
  );

  const ascents = ofAll(rest, (l) => l.elevation_gain_m);
  const descents = ofAll(rest, (l) => l.elevation_loss_m);
  const climb = smoothedClimb(part(measured.altitude_m));

  const heartRates = part(measured.heart_rate);
  const powers = part(measured.power_w);
  const cadences = part(measured.cadence_rpm);
  const steps = cadence.run_average_spm !== null ? 2 : 1;
  const averageCadence = () => {
    const value = averageOf((l) => l.average_cadence_rpm, cadences);
    return value === null ? null : value * steps;
  };
  const maxCadence = (whole: number | null) => () => {
    const value = highest(cadences);
    return atMost(value === null ? null : value * steps, whole);
  };

  const hrStarts = limits(measured.heart_rate, measured.seconds, detail.hr_zones_s);
  const powerStarts =
    detail.power_zones_s &&
    (powerZoneStarts(activity.sport, power)?.starts ??
      limits(measured.power_w, measured.seconds, detail.power_zones_s));

  const bySecond = powerBySecond(powers, seconds);
  const curve = power.curve ?? [];

  return {
    from,
    warmup_s: total(laps.slice(0, warmup).map(lapTime)),
    hrStarts,
    powerStarts,
    detail: {
      ...detail,
      activity: {
        ...activity,
        duration_s: duration,
        distance_m: distance,
        elevation_gain_m: where(activity.elevation_gain_m, () =>
          ascents ? total(ascents) : (climb?.gain ?? null),
        ),
        average_hr: where(activity.average_hr, () => averageOf((l) => l.average_hr, heartRates)),
        max_hr: where(activity.max_hr, () => maxOf((l) => l.max_hr, heartRates, activity.max_hr)),
      },
      durations: { moving_s: null, elapsed_s: null },
      elevation: {
        ...detail.elevation,
        loss_m: where(detail.elevation.loss_m, () =>
          descents ? total(descents) : (climb?.loss ?? null),
        ),
      },
      speed: {
        average_mps: where(speed.average_mps, () =>
          distance !== null && duration > 0 ? distance / duration : null,
        ),
        max_mps: where(speed.max_mps, () =>
          atMost(highest(part(measured.speed_mps)), speed.max_mps),
        ),
        grade_adjusted_mps: null,
      },
      cadence: {
        run_average_spm: where(cadence.run_average_spm, averageCadence),
        run_max_spm: where(cadence.run_max_spm, maxCadence(cadence.run_max_spm)),
        bike_average_rpm: where(cadence.bike_average_rpm, averageCadence),
        bike_max_rpm: where(cadence.bike_max_rpm, maxCadence(cadence.bike_max_rpm)),
      },
      running_dynamics: {
        stride_length_cm: null,
        ground_contact_ms: null,
        vertical_oscillation_cm: null,
        vertical_ratio: null,
      },
      power: {
        average_w: where(power.average_w, () => averageOf((l) => l.average_power_w, powers)),
        max_w: where(power.max_w, () => maxOf((l) => l.max_power_w, powers, power.max_w)),
        normalized_w: where(power.normalized_w, () => bySecond && normalizedPower(bySecond)),
        training_stress_score: null,
        intensity_factor: null,
        curve:
          bySecond &&
          bestPower(
            bySecond,
            curve.map((p) => p.seconds),
          ).map((p) => ({
            ...p,
            watts: atMost(p.watts, curve.find((c) => c.seconds === p.seconds)!.watts)!,
          })),
      },
      hr_zones_s: hrStarts && secondsInZones(heartRates, seconds, hrStarts),
      power_zones_s: powerStarts && secondsInZones(powers, seconds, powerStarts),
      respiration_avg: null,
    },
  };
}

/** The series from a point on, on the same clock and distance as the whole. */
export function measuredFrom<T extends Measured>(measured: T, from: number): T {
  return {
    ...measured,
    seconds: measured.seconds.slice(from),
    heart_rate: measured.heart_rate.slice(from),
    distance_m: measured.distance_m?.slice(from),
    speed_mps: measured.speed_mps?.slice(from),
    power_w: measured.power_w?.slice(from),
    cadence_rpm: measured.cadence_rpm?.slice(from),
    ...(measured.altitude_m && { altitude_m: measured.altitude_m.slice(from) }),
  };
}
