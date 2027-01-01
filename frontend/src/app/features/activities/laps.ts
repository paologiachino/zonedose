import type { GarminLap, Sport } from '../garmin/garmin.service';
import type { ProfileMark } from './elevation';
import {
  formatDistance,
  formatDuration,
  formatNumber,
  formatPace,
  formatSpeed,
  usesPace,
} from './format';

/** One figure of the laps: its name and how it reads for a lap. */
export interface LapColumn {
  label: string;
  value: (lap: GarminLap) => string;
}

/** The time of a lap: without the pauses, where the watch says it. */
export const lapTime = (lap: GarminLap) => lap.timer_s ?? lap.elapsed_s;

/** The figures at least one lap has, in the order they are read; the duration always. */
export function lapColumns(laps: readonly GarminLap[], sport: Sport | undefined): LapColumn[] {
  const steps = sport === 'running' || sport === 'walking';
  const distance = (lap: GarminLap) => lap.distance_m || null;
  const columns: LapColumn[] = [
    { label: 'Durata', value: (l) => formatDuration(lapTime(l)) },
    { label: 'Distanza', value: (l) => formatDistance(distance(l)) },
    usesPace(sport)
      ? { label: 'Passo', value: (l) => formatPace(lapTime(l), distance(l)) }
      : {
          label: 'Velocità',
          value: (l) =>
            formatSpeed(distance(l) && lapTime(l) > 0 ? distance(l)! / lapTime(l) : null),
        },
    { label: 'FC media', value: (l) => formatNumber(l.average_hr, 'bpm') },
    { label: 'FC massima', value: (l) => formatNumber(l.max_hr, 'bpm') },
    { label: 'Potenza media', value: (l) => formatNumber(l.average_power_w, 'W') },
    { label: 'Potenza massima', value: (l) => formatNumber(l.max_power_w, 'W') },
    {
      label: 'Cadenza',
      // The file counts the strides of one foot
      value: ({ average_cadence_rpm: c }) =>
        formatNumber(c === null ? null : steps ? c * 2 : c, steps ? 'passi/min' : 'rpm'),
    },
  ];
  return columns.filter((c) => laps.some((l) => c.value(l) !== '—'));
}

/** The first point at or after a moment, or null when there is none. */
function pointAt(seconds: readonly number[], at: number): number | null {
  const index = seconds.findIndex((s) => s >= at);
  return index === -1 ? null : index;
}

/** Where each lap after the first begins, by its number, among the points of the activity. */
export function lapMarks(laps: readonly GarminLap[], seconds: readonly number[]): ProfileMark[] {
  return laps.slice(1).flatMap((lap) => {
    const index = pointAt(seconds, lap.start_s);
    return index === null || index === 0 ? [] : [{ index, label: String(lap.number) }];
  });
}

/** The point where the warm-up ends, that is where the lap after it begins; null without one. */
export function warmupEnd(
  laps: readonly GarminLap[],
  warmup: number,
  seconds: readonly number[],
): number | null {
  const next = laps[warmup];
  return warmup > 0 && next ? pointAt(seconds, next.start_s) || null : null;
}
