/** The average and the maximum of an activity with the zone each falls in, kept pure for the tests. */

/** "Media", "150 bpm" and its zone, from 1; null when it cannot be known. */
export interface ZoneFigure {
  label: string;
  text: string;
  zone: number | null;
}

/** A longer step between two points is a pause, not time spent at the value before it. */
const MAX_STEP_S = 10;
/** How far the track may be from the time in zones, as a share of it: GPS points can be missing. */
const TOLERANCE = 0.05;
/** The same, in seconds, for short activities. */
const TOLERANCE_S = 10;

/**
 * The value each zone starts from, Z1 (from 0) first; null for a zone never
 * reached, and null altogether when the track does not match the zones.
 *
 * Garmin gives the seconds in each zone but not its limits. The track has the
 * value at each point: going down from the highest, the time adds up to that
 * of the zones from the top, and where the two agree a zone starts. From the
 * top because the time below Z1 is counted in no zone.
 */
export function zoneStarts(
  values: readonly (number | null)[],
  seconds: readonly number[],
  inZone: readonly (number | null)[],
): (number | null)[] | null {
  const timeAt = new Map<number, number>();
  for (let i = 0; i < values.length - 1; i++) {
    const value = values[i];
    if (value !== null) {
      const at = Math.round(value);
      const step = Math.min(seconds[i + 1] - seconds[i], MAX_STEP_S);
      timeAt.set(at, (timeAt.get(at) ?? 0) + step);
    }
  }
  const highestFirst = [...timeAt].sort(([a], [b]) => b - a);
  const total = inZone.reduce<number>((sum, s) => sum + (s ?? 0), 0);
  const tolerance = Math.max(TOLERANCE_S, total * TOLERANCE);

  const starts: (number | null)[] = inZone.map(() => null);
  starts[0] = 0;
  let wanted = 0;
  for (let zone = inZone.length - 1; zone > 0; zone--) {
    wanted += inZone[zone] ?? 0;
    if (wanted <= 0) {
      continue;
    }
    let above = 0;
    let nearest = Infinity;
    for (const [value, time] of highestFirst) {
      above += time;
      const off = Math.abs(above - wanted);
      if (off < nearest) {
        nearest = off;
        starts[zone] = value;
      }
    }
    if (nearest > tolerance) {
      return null;
    }
  }
  return starts;
}

/**
 * The average and the maximum, those the watch recorded. The zone of the
 * maximum is known also without every limit: the highest with time in it.
 */
export function zoneFigures(
  average: number | null,
  max: number | null,
  unit: string,
  inZone: readonly (number | null)[],
  starts: readonly (number | null)[] | null,
): ZoneFigure[] {
  const zoneOf = (value: number) =>
    starts && starts.filter((start) => start !== null && Math.round(value) >= start).length;
  const highest = inZone.reduce<number | null>((last, s, i) => ((s ?? 0) > 0 ? i + 1 : last), null);
  const figures: ZoneFigure[] = [];
  if (average !== null) {
    figures.push({ label: 'Media', text: `${Math.round(average)} ${unit}`, zone: zoneOf(average) });
  }
  if (max !== null) {
    const zone = starts?.every((start) => start !== null) ? zoneOf(max) : highest;
    figures.push({ label: 'Massima', text: `${Math.round(max)} ${unit}`, zone });
  }
  return figures;
}
