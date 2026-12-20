/** The elevation profile of a track and the figures of a stretch of it, kept pure for the tests. */

import { CORAL, GRID, MUTED, NAVY, withAlpha } from '../../shared/charts/palette';
import type { ChartOption } from '../../shared/charts/chart-renderer';
import type { GarminTrack } from '../garmin/garmin.service';
import {
  Axis,
  formatDuration,
  formatNumber,
  hasDistance,
  sampleIndexes,
  trackLength,
} from './format';

/** The profile as drawn: sampled for the screen, each point tied to the full track. */
export interface ElevationProfile {
  /** Kilometres when the watch measured the distance, minutes otherwise. */
  axis: Axis;
  altitude: (number | null)[];
  /** Index in the full track of each sampled point. */
  indexes: number[];
  /** The axis value of every point of the full track: what a selection goes by. */
  recorded: number[];
}

/** A stretch of the track, as full-track indexes, from <= to. */
export interface TrackRange {
  from: number;
  to: number;
}

export interface SelectionStats {
  distance_m: number;
  seconds: number;
  /** Null when the stretch has fewer than two altitude values. */
  gain_m: number | null;
  loss_m: number | null;
}

/** Points in the moving average that smooths the altitude. */
export const ELEVATION_WINDOW = 7;
/** Altitude changes smaller than this are noise, not climbing. */
export const ELEVATION_THRESHOLD_M = 2;

/** The profile of a track; null when the watch recorded no altitude. */
export function elevationProfile(track: GarminTrack): ElevationProfile | null {
  if (!track.altitude_m.some((a) => a !== null)) {
    return null;
  }
  // The same points as the other charts: linked pointers match them by number
  const indexes = sampleIndexes(track.seconds.length);
  const byDistance = hasDistance(track);
  const recorded = byDistance
    ? track.distance_m.map((d) => (d ?? 0) / 1000)
    : track.seconds.map((s) => s / 60);
  const values = indexes.map((i) => recorded[i]);
  const axis: Axis = byDistance
    ? {
        values,
        label: 'km',
        format: (v) => formatNumber(v, 'km', 1),
      }
    : {
        values,
        label: 'min',
        format: (v) => formatDuration(v * 60),
      };
  return { axis, altitude: indexes.map((i) => track.altitude_m[i] ?? null), indexes, recorded };
}

/**
 * Elevation gain and loss as Garmin roughly counts them: the altitude is
 * smoothed with a centred moving average, then only changes of at least
 * ELEVATION_THRESHOLD_M from the last counted level add up, so the watch's
 * noise on a flat road does not. Null with fewer than two values.
 */
export function smoothedClimb(
  altitudes: readonly (number | null)[],
): { gain: number; loss: number } | null {
  const values = altitudes.filter((a): a is number => a !== null);
  if (values.length < 2) {
    return null;
  }
  const half = Math.floor(ELEVATION_WINDOW / 2);
  const smooth = values.map((_, i) => {
    // The window narrows evenly at the ends, so a steady slope keeps its real
    // altitudes and the first and last values stay as measured
    const reach = Math.min(half, i, values.length - 1 - i);
    const slice = values.slice(i - reach, i + reach + 1);
    return slice.reduce((a, b) => a + b, 0) / slice.length;
  });
  let level = smooth[0];
  let gain = 0;
  let loss = 0;
  for (const v of smooth) {
    const change = v - level;
    if (change >= ELEVATION_THRESHOLD_M) {
      gain += change;
      level = v;
    } else if (change <= -ELEVATION_THRESHOLD_M) {
      loss -= change;
      level = v;
    }
  }
  // What is left below the threshold at the end is not counted: at most one
  // threshold of real climbing, and never the watch's noise
  return { gain, loss };
}

/** Distance, time, gain and loss between two points of the track. */
export function selectionStats(track: GarminTrack, range: TrackRange): SelectionStats {
  const from = Math.min(range.from, range.to);
  const to = Math.max(range.from, range.to);
  const start = track.distance_m[from];
  const end = track.distance_m[to];
  const distance =
    start != null && end != null ? end - start : trackLength(track.coordinates.slice(from, to + 1));
  const climb = from === to ? null : smoothedClimb(track.altitude_m.slice(from, to + 1));
  return {
    distance_m: distance,
    seconds: track.seconds[to] - track.seconds[from],
    gain_m: climb?.gain ?? null,
    loss_m: climb?.loss ?? null,
  };
}

/**
 * The stretch between two axis values (in either order), as full-track indexes.
 * From every point recorded, not only those drawn, which on a long ride are
 * far apart.
 */
export function rangeFromAxis(profile: ElevationProfile, x0: number, x1: number): TrackRange {
  const a = nearest(profile.recorded, x0);
  const b = nearest(profile.recorded, x1);
  return { from: Math.min(a, b), to: Math.max(a, b) };
}

/** The full-track index of the profile point nearest to an axis value. */
export function indexFromAxis(
  profile: Pick<ElevationProfile, 'axis' | 'indexes'>,
  x: number,
): number {
  return profile.indexes[nearest(profile.axis.values, x)] ?? 0;
}

function nearest(xs: readonly number[], x: number): number {
  let best = 0;
  for (let i = 1; i < xs.length; i++) {
    if (Math.abs(xs[i] - x) < Math.abs(xs[best] - x)) {
      best = i;
    }
  }
  return best;
}

/** Where a selected stretch is taken to drag it: one end, or the whole. */
export type Grip = 'start' | 'end' | 'move';
/** A stretch as axis values, from <= to. */
export type Band = readonly [number, number];

/** The stretch after dragging it by so much, kept within the limits; an end dragged past the other takes its place. */
export function dragBand(band: Band, grip: Grip, by: number, limits: Band): Band {
  const [from, to] = band;
  const [min, max] = limits;
  if (grip === 'move') {
    const step = Math.min(Math.max(by, min - from), max - to);
    return [from + step, to + step];
  }
  const fixed = grip === 'start' ? to : from;
  const dragged = Math.min(Math.max((grip === 'start' ? from : to) + by, min), max);
  return [Math.min(fixed, dragged), Math.max(fixed, dragged)];
}

/** Pixels around the plot, for what is laid over it. */
export const PROFILE_GRID = { left: 56, right: 28, top: 12, bottom: 28 };

/**
 * The profile as a filled line on a value x axis (so a selection reads back
 * as axis values), with a tooltip that follows the pointer and a brush that
 * selects along x only.
 */
export function elevationOption(profile: ElevationProfile): ChartOption {
  const { axis } = profile;
  return {
    animation: false,
    // Exactly these margins: the grips of the selection are placed by them
    grid: { ...PROFILE_GRID, outerBoundsMode: 'none' },
    xAxis: {
      type: 'value',
      min: axis.values[0] ?? 0,
      max: axis.values.at(-1) ?? 0,
      axisLabel: { formatter: (v: number) => axis.format(v), color: MUTED },
      splitLine: { show: false },
    },
    yAxis: {
      type: 'value',
      scale: true,
      axisLabel: { formatter: '{value} m', color: MUTED },
      splitLine: { lineStyle: { color: GRID } },
    },
    tooltip: {
      trigger: 'axis',
      formatter: (params: { value: [number, number | null] }[]) => {
        const [x, y] = params[0]?.value ?? [0, null];
        return `${axis.format(x)} · ${formatNumber(y, 'm')}`;
      },
    },
    brush: {
      xAxisIndex: 0,
      brushType: 'lineX',
      brushMode: 'single',
      throttleType: 'debounce',
      // ECharts' own grips are 6 px, inside the band: ElevationProfileView has wider ones
      transformable: false,
      // Only the band: ECharts' own toolbox buttons stay hidden
      toolbox: [],
      brushStyle: { color: withAlpha(NAVY, 0.08), borderColor: NAVY, borderWidth: 1 },
    },
    series: [
      {
        type: 'line',
        showSymbol: false,
        smooth: false,
        lineStyle: { color: CORAL, width: 2 },
        areaStyle: { color: withAlpha(CORAL, 0.1) },
        data: axis.values.map((x, i) => [x, profile.altitude[i]]),
      },
    ],
  };
}
