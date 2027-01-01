/** The line of a drawn route, from its legs, and its figures. Kept pure for the tests. */

import { smoothedClimb } from '../../activities/elevation';
import { trackLength } from '../../activities/format';

/** The way between two points; altitudes aligned, null where not known. */
export interface Leg {
  coordinates: [number, number][];
  altitude_m: (number | null)[];
}

/** The legs one after the other. */
export interface DrawnLine extends Leg {
  /** Metres from the start. */
  distance_m: number[];
  /** Where each point of the drawing is in the coordinates. */
  at: number[];
}

/** Joins the legs; a place shared by two of them is there once. */
export function joinLegs(legs: readonly Leg[]): DrawnLine {
  const coordinates: [number, number][] = [];
  const altitude_m: (number | null)[] = [];
  const at = [0];
  for (const leg of legs) {
    const last = coordinates.at(-1);
    const [first] = leg.coordinates;
    const shared = last !== undefined && last[0] === first[0] && last[1] === first[1];
    if (shared) {
      altitude_m[altitude_m.length - 1] ??= leg.altitude_m[0];
    }
    const from = shared ? 1 : 0;
    // Not push(...): a long leg has more points than a call can have arguments
    for (let i = from; i < leg.coordinates.length; i++) {
      coordinates.push(leg.coordinates[i]);
      altitude_m.push(leg.altitude_m[i]);
    }
    at.push(coordinates.length - 1);
  }
  let total = 0;
  const distance_m = coordinates.map((c, i) =>
    i === 0 ? 0 : (total += trackLength([coordinates[i - 1], c])),
  );
  return { coordinates, altitude_m, distance_m, at };
}

const CLIMB_STEP_M = 10;
const MAX_CLIMB_STEPS = 100_000;

/**
 * Gain and loss as the server will save them (RouteClimb): the altitude is read at even steps
 * first, since the engine's points can be far apart. Null with fewer than two altitudes.
 */
export function drawnClimb(
  line: Pick<DrawnLine, 'altitude_m' | 'distance_m'>,
): { gain: number; loss: number } | null {
  const known = line.distance_m.flatMap((at, i) => {
    const altitude = line.altitude_m[i];
    return altitude === null ? [] : [{ at, altitude }];
  });
  if (known.length < 2) {
    return null;
  }
  const start = known[0].at;
  const length = known[known.length - 1].at - start;
  const steps = Math.max(1, Math.min(MAX_CLIMB_STEPS, Math.ceil(length / CLIMB_STEP_M)));
  let next = 1;
  return smoothedClimb(
    Array.from({ length: steps + 1 }, (_, i) => {
      const at = start + (length * i) / steps;
      while (next < known.length - 1 && known[next].at < at) {
        next++;
      }
      const [a, b] = [known[next - 1], known[next]];
      const fraction = b.at > a.at ? Math.min(1, Math.max(0, (at - a.at) / (b.at - a.at))) : 1;
      return a.altitude + fraction * (b.altitude - a.altitude);
    }),
  );
}

const STRAIGHT_STEP_M = 25;
/** Longer lines get longer steps. */
const MAX_STRAIGHT_STEPS = 1000;

/** The places along a straight line, close enough for its profile. */
export function straightPlaces(
  from: readonly [number, number],
  to: readonly [number, number],
): [number, number][] {
  const length = trackLength([[...from], [...to]]);
  const steps = Math.max(1, Math.min(MAX_STRAIGHT_STEPS, Math.ceil(length / STRAIGHT_STEP_M)));
  return Array.from({ length: steps + 1 }, (_, i) =>
    // The end as it is, not as the sum comes out
    i === steps
      ? [to[0], to[1]]
      : [from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps],
  );
}
