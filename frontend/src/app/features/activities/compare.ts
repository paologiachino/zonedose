/**
 * The figures of a comparison between two activities, kept pure for the tests.
 * `a` is the newer activity, `b` the older; every delta is a − b, so green
 * reads as "I improved".
 */

import type { GarminActivityDetail, GarminTrack } from '../garmin/garmin.service';
import {
  Axis,
  formatDistance,
  formatDuration,
  formatNumber,
  hasDistance,
  Series,
  trackCharts,
  usesPace,
} from './format';

export type Tone = 'better' | 'worse' | 'neutral';

/** One line of a table: both values and their difference, ready to show. */
export interface CompareRow {
  key: string;
  label: string;
  a: string;
  b: string;
  delta: string;
  tone: Tone;
}

/** One side of the comparison: the detail, and the track when there is one. */
export interface CompareSide {
  detail: GarminActivityDetail;
  track: GarminTrack | null;
}

/** What decides whether a delta can be coloured at all. */
export interface CompareContext {
  sameSport: boolean;
  /** Distances within 2 %: a shorter time is then a faster one. */
  similarDistance: boolean;
  /** `a`'s effort (average power, else speed) equal or better, within 2 %. */
  effortNotWorse: boolean;
}

/** Within this share, two values count as equal. */
const TOLERANCE = 0.02;

/** The newer activity first, whichever order they come in. */
export function orderPair<T extends { id: number; start_time: string }>(x: T, y: T): [T, T] {
  return Date.parse(x.start_time) >= Date.parse(y.start_time) ? [x, y] : [y, x];
}

/** The comparison page's query parameters: `a` the newer, `b` the older. */
export function compareQuery<T extends { id: number; start_time: string }>(
  x: T,
  y: T,
): { a: number; b: number } {
  const [a, b] = orderPair(x, y);
  return { a: a.id, b: b.id };
}

// Maximum speed and best pace stay grey: one descent or one sprint says little
const HIGHER_IS_BETTER = new Set(['speed_avg', 'power_avg', 'power_np', 'power_max', 'curve']);
const LOWER_IS_BETTER = new Set(['pace_avg']);
const TIMES = new Set(['duration', 'moving']);

/** Green, red or grey for one figure; grey whenever better or worse is not plain. */
export function tone(key: string, a: number | null, b: number | null, ctx: CompareContext): Tone {
  if (!ctx.sameSport || a === null || b === null || a === b) {
    return 'neutral';
  }
  const lower: Tone = a < b ? 'better' : 'worse';
  const higher: Tone = a > b ? 'better' : 'worse';
  if (HIGHER_IS_BETTER.has(key)) {
    return higher;
  }
  if (LOWER_IS_BETTER.has(key)) {
    return lower;
  }
  if (TIMES.has(key)) {
    return ctx.similarDistance ? lower : 'neutral';
  }
  if (key === 'hr_avg') {
    return a < b && ctx.effortNotWorse ? 'better' : 'neutral';
  }
  return 'neutral';
}

function notWorse(a: number | null, b: number | null): boolean {
  return a !== null && b !== null && a >= b * (1 - TOLERANCE);
}

export function compareContext(a: CompareSide, b: CompareSide): CompareContext {
  const da = a.detail;
  const db = b.detail;
  const distA = da.activity.distance_m;
  const distB = db.activity.distance_m;
  const bothPower = da.power.average_w !== null && db.power.average_w !== null;
  return {
    sameSport: da.activity.sport === db.activity.sport,
    similarDistance:
      distA !== null && distB !== null && distB > 0 && Math.abs(distA - distB) / distB <= TOLERANCE,
    effortNotWorse: bothPower
      ? notWorse(da.power.average_w, db.power.average_w)
      : notWorse(da.speed.average_mps, db.speed.average_mps),
  };
}

/** How a figure reads: its value, and the size of a difference (without sign). */
type Format = (value: number) => string;

function signed(diff: number, format: Format): string {
  const sign = diff > 0 ? '+' : diff < 0 ? '−' : '';
  return `${sign}${format(Math.abs(diff))}`;
}

function row(
  key: string,
  label: string,
  a: number | null,
  b: number | null,
  format: Format,
  ctx: CompareContext,
  formatB: Format = format,
): CompareRow | null {
  if (a === null && b === null) {
    return null;
  }
  const textA = a === null ? '—' : format(a);
  const textB = b === null ? '—' : formatB(b);
  if (a === null || b === null || formatB !== format) {
    // A missing side, or values in different units (two sports): no difference to show
    return { key, label, a: textA, b: textB, delta: '—', tone: 'neutral' };
  }
  if (textA === textB) {
    // A difference that rounds to nothing is no difference
    return { key, label, a: textA, b: textB, delta: format(0), tone: 'neutral' };
  }
  return {
    key,
    label,
    a: textA,
    b: textB,
    delta: signed(a - b, format),
    tone: tone(key, a, b, ctx),
  };
}

const present = (rows: (CompareRow | null)[]): CompareRow[] =>
  rows.filter((r): r is CompareRow => r !== null);

const duration: Format = (v) => formatDuration(v);
const distance: Format = (v) => formatDistance(v);
const metres: Format = (v) => formatNumber(v, 'm');
const plain =
  (digits: number): Format =>
  (v) =>
    formatNumber(v, '', digits);

const stepsFormat: Format = (v) => formatNumber(v, 'passi/min');
const rpmFormat: Format = (v) => formatNumber(v, 'rpm');

/** Durations, distance, elevation, calories, Training Effect and load. */
export function summaryRows(a: CompareSide, b: CompareSide): CompareRow[] {
  const ctx = compareContext(a, b);
  const da = a.detail;
  const db = b.detail;
  return present([
    row(
      'duration',
      'Durata',
      da.durations.elapsed_s ?? da.activity.duration_s,
      db.durations.elapsed_s ?? db.activity.duration_s,
      duration,
      ctx,
    ),
    row('moving', 'In movimento', da.durations.moving_s, db.durations.moving_s, duration, ctx),
    row('distance', 'Distanza', da.activity.distance_m, db.activity.distance_m, distance, ctx),
    row(
      'elevation_gain',
      'Dislivello +',
      da.activity.elevation_gain_m,
      db.activity.elevation_gain_m,
      metres,
      ctx,
    ),
    row('elevation_loss', 'Dislivello −', da.elevation.loss_m, db.elevation.loss_m, metres, ctx),
    row(
      'calories',
      'Calorie',
      da.activity.calories,
      db.activity.calories,
      (v) => formatNumber(v, 'kcal'),
      ctx,
    ),
    row(
      'aerobic_effect',
      'Training Effect aerobico',
      da.training.aerobic_effect,
      db.training.aerobic_effect,
      plain(1),
      ctx,
    ),
    row(
      'anaerobic_effect',
      'Training Effect anaerobico',
      da.training.anaerobic_effect,
      db.training.anaerobic_effect,
      plain(1),
      ctx,
    ),
    row('load', 'Carico', da.training.load, db.training.load, plain(0), ctx),
  ]);
}

/** Values the watch measured, without gaps; zeros dropped where they mean "not measuring". */
function measured(values: readonly (number | null)[] | undefined, dropZeros: boolean): number[] {
  return (values ?? []).filter(
    (v): v is number => v !== null && Number.isFinite(v) && (!dropZeros || v > 0),
  );
}

interface Stats {
  min: number | null;
  avg: number | null;
  max: number | null;
}

function stats(values: number[]): Stats {
  if (values.length === 0) {
    return { min: null, avg: null, max: null };
  }
  return {
    min: Math.min(...values),
    avg: values.reduce((s, v) => s + v, 0) / values.length,
    max: Math.max(...values),
  };
}

/** One measure of one side: Garmin's average and maximum where given, the rest from the track. */
function measure(
  track: GarminTrack | null,
  pick: (t: GarminTrack) => readonly (number | null)[] | undefined,
  dropZeros: boolean,
  garmin: { avg?: number | null; max?: number | null; min?: number | null } = {},
): Stats {
  const fromTrack = track ? stats(measured(pick(track), dropZeros)) : stats([]);
  return {
    min: garmin.min ?? fromTrack.min,
    avg: garmin.avg ?? fromTrack.avg,
    max: garmin.max ?? fromTrack.max,
  };
}

function rangeOf(
  key: string,
  label: string,
  a: Stats,
  b: Stats,
  format: Format,
  ctx: CompareContext,
  parts: ('min' | 'avg' | 'max')[],
  names: Record<'min' | 'avg' | 'max', string> = { min: 'minima', avg: 'media', max: 'massima' },
  formatB: Format = format,
): (CompareRow | null)[] {
  return parts.map((p) =>
    row(`${key}_${p}`, `${label} ${names[p]}`, a[p], b[p], format, ctx, formatB),
  );
}

/**
 * Minimum, average and maximum of heart rate, speed or pace, power, cadence
 * and altitude. Speed and pace have no minimum: standing still is 0.
 */
export function rangeRows(a: CompareSide, b: CompareSide): CompareRow[] {
  const ctx = compareContext(a, b);
  // Speed or pace follows the newer activity; cadence follows each side's own sport
  const pace = usesPace(a.detail.activity.sport);
  const side = (s: CompareSide) => {
    const d = s.detail;
    const runs = usesPace(d.activity.sport);
    const steps = runs ? 2 : 1;
    const speed = measure(s.track, (t) => t.speed_mps, true, {
      avg: d.speed.average_mps,
      max: d.speed.max_mps,
    });
    return {
      hr: measure(s.track, (t) => t.heart_rate, true, {
        avg: d.activity.average_hr,
        max: d.activity.max_hr,
      }),
      speed,
      pace: {
        min: null,
        avg: speed.avg ? 1000 / speed.avg : null,
        max: speed.max ? 1000 / speed.max : null,
      },
      power: measure(s.track, (t) => t.power_w, true, {
        avg: d.power.average_w,
        max: d.power.max_w,
      }),
      normalized: d.power.normalized_w,
      cadence: measure(
        s.track,
        (t) => t.cadence_rpm.map((v) => (v === null ? null : v * steps)),
        true,
        runs
          ? { avg: d.cadence.run_average_spm, max: d.cadence.run_max_spm }
          : { avg: d.cadence.bike_average_rpm, max: d.cadence.bike_max_rpm },
      ),
      cadenceFormat: runs ? stepsFormat : rpmFormat,
      altitude: measure(s.track, (t) => t.altitude_m, false, {
        min: d.elevation.min_m,
        max: d.elevation.max_m,
      }),
    };
  };
  const sa = side(a);
  const sb = side(b);
  const bpm: Format = (v) => formatNumber(v, 'bpm');
  const watts: Format = (v) => formatNumber(v, 'W');
  return present([
    ...rangeOf('hr', 'Frequenza cardiaca', sa.hr, sb.hr, bpm, ctx, ['min', 'avg', 'max']),
    ...(pace
      ? rangeOf(
          'pace',
          'Passo',
          sa.pace,
          sb.pace,
          (v) => `${formatDuration(v)} /km`,
          ctx,
          ['avg', 'max'],
          {
            min: 'minimo',
            avg: 'medio',
            max: 'migliore',
          },
        )
      : rangeOf(
          'speed',
          'Velocità',
          sa.speed,
          sb.speed,
          (v) => formatNumber(v * 3.6, 'km/h', 1),
          ctx,
          ['avg', 'max'],
        )),
    ...rangeOf('power', 'Potenza', sa.power, sb.power, watts, ctx, ['avg']),
    row('power_np', 'Potenza normalizzata', sa.normalized, sb.normalized, watts, ctx),
    ...rangeOf('power', 'Potenza', sa.power, sb.power, watts, ctx, ['max']),
    ...rangeOf(
      'cadence',
      'Cadenza',
      sa.cadence,
      sb.cadence,
      sa.cadenceFormat,
      ctx,
      ['min', 'avg', 'max'],
      undefined,
      sb.cadenceFormat,
    ),
    ...rangeOf('alt', 'Quota', sa.altitude, sb.altitude, metres, ctx, ['min', 'max']),
  ]);
}

/** Seconds in each zone for both, with a − b; a side without zones counts as no time. */
export function zoneRows(
  a: readonly (number | null)[] | null,
  b: readonly (number | null)[] | null,
): { zone: number; a: number; b: number; delta: number }[] | null {
  const total = [...(a ?? []), ...(b ?? [])].reduce<number>((sum, v) => sum + (v ?? 0), 0);
  if (total <= 0) {
    return null;
  }
  const length = Math.max(a?.length ?? 0, b?.length ?? 0);
  return Array.from({ length }, (_, i) => {
    const va = a?.[i] ?? 0;
    const vb = b?.[i] ?? 0;
    return { zone: i + 1, a: va, b: vb, delta: va - vb };
  });
}

/** Both power curves on the same durations, shortest first. */
export function curveRows(
  a: CompareSide,
  b: CompareSide,
): { seconds: number; a: number | null; b: number | null; delta: number | null; tone: Tone }[] {
  const ctx = compareContext(a, b);
  const ca = new Map((a.detail.power.curve ?? []).map((p) => [p.seconds, p.watts]));
  const cb = new Map((b.detail.power.curve ?? []).map((p) => [p.seconds, p.watts]));
  const seconds = [...new Set([...ca.keys(), ...cb.keys()])].sort((x, y) => x - y);
  return seconds.map((s) => {
    const va = ca.get(s) ?? null;
    const vb = cb.get(s) ?? null;
    return {
      seconds: s,
      a: va,
      b: vb,
      delta: va === null || vb === null ? null : va - vb,
      tone: tone('curve', va, vb, ctx),
    };
  });
}

/** One chart of the comparison: the newer activity's line, and the older's when it has one. */
export interface OverlayChart {
  key: Series['key'];
  a: { axis: Axis; series: Series };
  b: { axis: Axis; series: Series } | null;
}

/**
 * The detail page's charts with both activities: by distance when both tracks
 * have it, otherwise both by time. Empty when the newer activity has no track.
 */
export function overlayCharts(a: CompareSide, b: CompareSide): OverlayChart[] {
  if (!a.track) {
    return [];
  }
  const by = b.track && hasDistance(a.track) && hasDistance(b.track) ? 'distance' : 'time';
  const ca = trackCharts(a.track, a.detail.activity.sport, by);
  const cb = b.track ? trackCharts(b.track, b.detail.activity.sport, by) : null;
  return ca.series.map((series) => {
    const other = cb?.series.find((s) => s.key === series.key);
    return {
      key: series.key,
      a: { axis: ca.axis, series },
      b: cb && other ? { axis: cb.axis, series: other } : null,
    };
  });
}
