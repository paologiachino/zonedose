/** How steep a track is, point by point, and the colours that say it. */

import type { GarminTrack } from '../garmin/garmin.service';
import { trackLength } from './format';

/** Metres each slope is the average of: less would show the noise of the altitudes. */
export const SLOPE_WINDOW_M = 100;

/** From green, up to 2 % and all the way down, to deep red, from 12 %. */
export const SLOPES: readonly { percent: number; colour: string; label: string }[] = [
  { percent: 2, colour: '#2f9e44', label: '≤ 2 %' },
  { percent: 4, colour: '#a3b818', label: '4 %' },
  { percent: 6, colour: '#f2b705', label: '6 %' },
  { percent: 9, colour: '#f0801a', label: '9 %' },
  { percent: 12, colour: '#c9151b', label: '≥ 12 %' },
];

/**
 * The slope at each point asked for, in per cent, negative going down: from
 * the altitudes SLOPE_WINDOW_M apart around it. Null where there is no length
 * to measure it on.
 */
export function slopes(track: GarminTrack, indexes: readonly number[]): (number | null)[] {
  const metres = lengths(track);
  // What was measured, always further on: standing still has no slope
  const xs: number[] = [];
  const ys: number[] = [];
  track.altitude_m.forEach((altitude, i) => {
    if (altitude !== null && metres[i] > (xs.at(-1) ?? -1)) {
      xs.push(metres[i]);
      ys.push(altitude);
    }
  });
  const start = xs[0] ?? 0;
  const length = (xs.at(-1) ?? 0) - start;
  if (length <= 0) {
    return indexes.map(() => null);
  }
  const window = Math.min(SLOPE_WINDOW_M, length);
  // Both only move forward, as the points asked for do
  const from = follow(xs, ys);
  const to = follow(xs, ys);
  return indexes.map((index) => {
    // Whole also at the ends of the track
    const x = Math.min(Math.max(metres[index] - window / 2, start), start + length - window);
    return ((to(x + window) - from(x)) / window) * 100;
  });
}

/** Metres from the start of each point; on the coordinates where the watch measured none. */
export function lengths(track: GarminTrack): number[] {
  const measured = track.distance_m;
  if (measured.every((d) => d !== null)) {
    return measured;
  }
  let total = 0;
  return track.coordinates.map((place, i) => {
    total += i === 0 ? 0 : trackLength([track.coordinates[i - 1], place]);
    return total;
  });
}

/** The altitude at a length, between the two points around it; asked for in increasing order. */
function follow(xs: readonly number[], ys: readonly number[]): (x: number) => number {
  let i = 1;
  return (x) => {
    while (i < xs.length - 1 && xs[i] < x) {
      i++;
    }
    const part = Math.min(Math.max((x - xs[i - 1]) / (xs[i] - xs[i - 1]), 0), 1);
    return ys[i - 1] + part * (ys[i] - ys[i - 1]);
  };
}

/** The colour of a slope, shaded between those of the legend. */
export function slopeColour(percent: number, alpha = 1): string {
  const next = SLOPES.findIndex((s) => percent <= s.percent);
  const above = SLOPES.at(next)!;
  const below = SLOPES[Math.max(next, 1) - 1];
  const part = next <= 0 ? 1 : (percent - below.percent) / (above.percent - below.percent);
  const [a, b] = [rgb(below.colour), rgb(above.colour)];
  const mixed = next === 0 ? rgb(above.colour) : a.map((v, i) => Math.round(v + part * (b[i] - v)));
  return `rgba(${mixed.join(', ')}, ${alpha})`;
}

function rgb(hex: string): number[] {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}
