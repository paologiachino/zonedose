/** Choosing a stretch of a track by its two ends, kept pure for the tests. */

import type { TrackRange } from '../activities/elevation';
import { hasDistance, trackLength } from '../activities/format';
import type { GarminTrack } from '../garmin/garmin.service';

/** The distance from the start at each point, worked out from the positions when the watch did not measure it. */
export function distances(track: GarminTrack): number[] {
  if (hasDistance(track)) {
    return track.distance_m.map((d) => d ?? 0);
  }
  let total = 0;
  return track.coordinates.map((c, i) =>
    i === 0 ? 0 : (total += trackLength([track.coordinates[i - 1], c])),
  );
}

export function nearest(values: readonly number[], value: number): number {
  let best = 0;
  values.forEach((v, i) => {
    if (Math.abs(v - value) < Math.abs(values[best] - value)) {
      best = i;
    }
  });
  return best;
}

/** The stretch with one end moved by so many metres; as it was where there is no room. */
export function moveEnd(
  along: readonly number[],
  range: TrackRange,
  end: keyof TrackRange,
  by: number,
): TrackRange {
  const near = nearest(along, along[range[end]] + by);
  // Where the points are far apart the nearest may be the one it is on
  const beside = near === range[end] ? near + Math.sign(by) : near;
  const at = Math.min(Math.max(beside, 0), along.length - 1);
  const next = { ...range, [end]: at };
  return next.from < next.to ? next : range;
}

/** Nearer than this, in metres along the track, two touches are the same place. */
const APART_M = 50;
/** Up to this much longer than the shortest, it is the same stretch in another lap. */
const SAME_STRETCH = 1.2;

/**
 * The stretch between two places of a track that may pass them many times, on laps or going and
 * coming back: the shortest way from one to the other as it was travelled, the first time it was.
 * Touched in the other order, the ends are swapped. Null when the two are the same place.
 */
export function stretchBetween(
  along: readonly number[],
  starts: readonly number[],
  ends: readonly number[],
): TrackRange | null {
  // On laps it would be a whole one, from a touch too many
  if (starts.some((s) => ends.some((e) => Math.abs(along[e] - along[s]) < APART_M))) {
    return null;
  }
  const forward = (from: readonly number[], to: readonly number[]): TrackRange | null => {
    const length = (r: TrackRange) => along[r.to] - along[r.from];
    const all = to.flatMap((t) => {
      const last = from.filter((f) => f < t).at(-1);
      return last === undefined ? [] : [{ from: last, to: t }];
    });
    const shortest = Math.min(...all.map(length));
    return all.find((r) => length(r) <= SAME_STRETCH * shortest) ?? null;
  };
  return forward(starts, ends) ?? forward(ends, starts);
}
