import { describe, expect, it } from 'vitest';

import { GarminTrack } from '../garmin/garmin.service';
import {
  ELEVATION_THRESHOLD_M,
  elevationOption,
  elevationProfile,
  dragBand,
  indexFromAxis,
  rangeFromAxis,
  selectionStats,
  smoothedClimb,
} from './elevation';
import { trackLength } from './format';
import { slopeColour } from './slope';
import { CORAL, GRID, MUTED, NAVY, withAlpha } from '../../shared/charts/palette';

/** A synthetic track: one point a second, 10 m apart, heading east. */
function track(options: {
  points: number;
  altitude: (i: number) => number | null;
  distance?: boolean;
}): GarminTrack {
  const n = options.points;
  const range = Array.from({ length: n }, (_, i) => i);
  return {
    activity_id: 1,
    started_at: '2026-11-01T06:30:00Z',
    // 10 m of longitude at 45° N is about 0.000127°
    coordinates: range.map((i) => [7.68 + i * 0.000127, 45.07]),
    seconds: range,
    altitude_m: range.map(options.altitude),
    heart_rate: range.map(() => null),
    distance_m: range.map((i) => (options.distance === false ? null : i * 10)),
    speed_mps: range.map(() => 10),
    power_w: range.map(() => null),
    cadence_rpm: range.map(() => null),
  };
}

/** n evenly spaced values from a to b, both included. */
function ramp(a: number, b: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));
}

describe('elevationProfile', () => {
  it('profiles altitude against km and keeps full-track indexes', () => {
    const p = elevationProfile(track({ points: 1000, altitude: (i) => i / 10 }))!;
    expect(p.axis.label).toBe('km');
    expect(p.indexes).toHaveLength(900);
    expect(p.indexes[0]).toBe(0);
    expect(p.indexes.at(-1)).toBe(999);
    expect(p.altitude[p.altitude.length - 1]).toBe(99.9);
    expect(p.axis.values.at(-1)).toBeCloseTo(9.99);
  });

  it('follows time when the watch measured no distance', () => {
    const p = elevationProfile(track({ points: 120, altitude: () => 5, distance: false }))!;
    expect(p.axis.label).toBe('min');
    expect(p.axis.values.at(-1)).toBeCloseTo(119 / 60);
  });

  it('has no profile when no altitude was recorded', () => {
    expect(elevationProfile(track({ points: 10, altitude: () => null }))).toBeNull();
  });
});

describe('smoothedClimb', () => {
  it('measures a noisy climb close to its true gain', () => {
    const alt = [...ramp(0, 100, 1000), ...ramp(100, 0, 1000)].map(
      (v, i) => v + (i % 2 ? 1.5 : -1.5),
    );
    const c = smoothedClimb(alt)!;
    expect(c.gain).toBeGreaterThan(95);
    expect(c.gain).toBeLessThan(105);
    expect(c.loss).toBeGreaterThan(95);
    expect(c.loss).toBeLessThan(105);
  });

  it('does not add up the noise of a flat road, however long', () => {
    // The ends keep their measured values: at most one threshold, never more
    const c = smoothedClimb(Array.from({ length: 5000 }, (_, i) => 50 + (i % 2 ? 1 : -1)))!;
    expect(c.gain).toBeLessThanOrEqual(ELEVATION_THRESHOLD_M);
    expect(c.loss).toBeLessThanOrEqual(ELEVATION_THRESHOLD_M);
  });

  it('skips missing values and needs two to measure anything', () => {
    expect(smoothedClimb([null, 10, null])).toBeNull();
    expect(smoothedClimb([0, null, 10, null, 20])!.gain).toBeGreaterThan(0);
  });
});

describe('selectionStats', () => {
  const climbing = track({ points: 1000, altitude: (i) => i * 0.5 });

  it('gives the figures of a stretch', () => {
    const s = selectionStats(climbing, { from: 100, to: 300 });
    expect(s.distance_m).toBe(2000);
    expect(s.seconds).toBe(200);
    expect(s.gain_m).toBeCloseTo(100, 0);
    expect(s.loss_m).toBe(0);
  });

  it('measures the distance on the coordinates when the watch did not', () => {
    const t = track({ points: 50, altitude: () => 0, distance: false });
    const s = selectionStats(t, { from: 10, to: 20 });
    expect(s.distance_m).toBeCloseTo(trackLength(t.coordinates.slice(10, 21)));
    expect(s.distance_m).toBeGreaterThan(90);
  });

  it('gives zero for a single point and the same for a reversed range', () => {
    expect(selectionStats(climbing, { from: 50, to: 50 })).toEqual({
      distance_m: 0,
      seconds: 0,
      gain_m: null,
      loss_m: null,
    });
    expect(selectionStats(climbing, { from: 300, to: 100 })).toEqual(
      selectionStats(climbing, { from: 100, to: 300 }),
    );
  });

  it('has no climb for a stretch without altitude', () => {
    const t = track({ points: 10, altitude: () => null });
    expect(selectionStats(t, { from: 0, to: 9 })).toMatchObject({
      distance_m: 90,
      seconds: 9,
      gain_m: null,
      loss_m: null,
    });
  });
});

describe('axis to track', () => {
  const p = elevationProfile(track({ points: 1000, altitude: (i) => i }))!;

  it('maps an axis range back to full-track indexes, in order', () => {
    const r = rangeFromAxis(p, 1.0, 0.5);
    expect(r).toEqual({ from: 50, to: 100 });
  });

  it('selects between any two points recorded, also those not drawn', () => {
    const long = elevationProfile(track({ points: 10000, altitude: (i) => i }))!;
    expect(long.indexes).not.toContain(5003);
    expect(rangeFromAxis(long, 50.03, 50.4)).toEqual({ from: 5003, to: 5040 });
  });

  it('maps an axis value to the nearest point', () => {
    expect(indexFromAxis(p, 0)).toBe(0);
    expect(indexFromAxis(p, 100)).toBe(999);
    expect(indexFromAxis(p, -3)).toBe(0);
  });
});

describe('dragBand', () => {
  const limits = [0, 10] as const;

  it.each([
    ['move', 2, [5, 6]],
    ['move', -9, [0, 1]],
    ['move', 99, [9, 10]],
    ['start', -1, [2, 4]],
    ['end', 99, [3, 10]],
    // Past the other end: the two swap
    ['start', 2, [4, 5]],
  ] as const)('drags the %s by %s', (grip, by, expected) => {
    expect(dragBand([3, 4], grip, by, limits)).toEqual(expected);
  });
});

describe('elevationOption', () => {
  it('draws the profile as a filled line that can be selected along x', () => {
    const p = elevationProfile(track({ points: 20, altitude: (i) => i }))!;
    const o = elevationOption(p) as unknown as {
      xAxis: { type: string };
      series: { type: string; areaStyle: object; data: [number, number | null][] }[];
      brush: { brushType: string; xAxisIndex: number };
    };
    expect(o.xAxis.type).toBe('value');
    expect(o.series[0].type).toBe('line');
    expect(o.series[0].areaStyle).toBeDefined();
    expect(o.series[0].data.map(([x]) => x)).toEqual(p.axis.values);
    expect(o.series[0].data.map(([, y]) => y)).toEqual(p.altitude);
    expect(o.brush.brushType).toBe('lineX');
    expect(o.brush.xAxisIndex).toBe(0);
  });
});

interface Gradient {
  colorStops: { offset: number; color: string }[];
}

describe('elevationOption colours', () => {
  it('is of one colour where nothing says how long the track is', () => {
    const still = track({ points: 5, altitude: (i) => i });
    const o = elevationOption(
      elevationProfile({ ...still, distance_m: still.distance_m.map(() => 0) })!,
    );
    expect((o['series'] as { lineStyle: object }[])[0].lineStyle).toEqual({
      color: CORAL,
      width: 2,
    });
  });

  it('says the slope with the altitude under the pointer', () => {
    const o = elevationOption(elevationProfile(track({ points: 20, altitude: (i) => i }))!);
    const { formatter } = o['tooltip'] as { formatter: (p: object[]) => string };
    expect(formatter([{ value: [0.1, 10, 9.6] }])).toBe('0,1 km · 10 m · pendenza 10 %');
    expect(formatter([{ value: [0.1, 10, -0.3] }])).toBe('0,1 km · 10 m · pendenza 0 %');
    expect(formatter([{ value: [0.1, 10, null] }])).toBe('0,1 km · 10 m');
  });

  it('draws the profile in the colours of its slopes on light grid lines, the chosen stretch in navy', () => {
    const p = elevationProfile(track({ points: 20, altitude: (i) => i }))!;
    const o = elevationOption(p) as unknown as {
      xAxis: { axisLabel: { color: string } };
      yAxis: { axisLabel: { color: string }; splitLine: { lineStyle: { color: string } } };
      series: { lineStyle: { color: Gradient }; areaStyle: { color: Gradient } }[];
      brush: { brushStyle: object };
    };
    expect(o.xAxis.axisLabel.color).toBe(MUTED);
    expect(o.yAxis.axisLabel.color).toBe(MUTED);
    expect(o.yAxis.splitLine.lineStyle.color).toBe(GRID);
    // 1 m up every 10
    const { colorStops } = o.series[0].lineStyle.color;
    expect(colorStops).toHaveLength(20);
    expect([colorStops[0].offset, colorStops[19].offset]).toEqual([0, 1]);
    expect(colorStops[10].color).toBe(slopeColour(10));
    expect(o.series[0].areaStyle.color.colorStops[10].color).toBe(slopeColour(10, 0.25));
    expect(o.brush.brushStyle).toEqual({
      color: withAlpha(NAVY, 0.08),
      borderColor: NAVY,
      borderWidth: 1,
    });
  });
});
