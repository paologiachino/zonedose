import { describe, expect, it } from 'vitest';

import { curve } from '../../../testing/daily';
import { CORAL } from '../../shared/charts/palette';
import { curveOption } from './day-curve';
import { trendOption } from './day-trend';

const DAY = '2026-12-05';

interface Shape {
  useUTC?: boolean;
  xAxis: {
    min?: number;
    max?: number;
    data?: string[];
    axisLabel: { formatter: (v: number) => string };
  };
  yAxis: { min: number; max: number };
  tooltip: { formatter: (params: unknown) => string };
  series: {
    type: string;
    data: unknown[];
    connectNulls?: boolean;
    markArea?: { data: object[][] };
    markLine?: { data: object[] };
  }[];
}

describe('curveOption', () => {
  it("draws the watch's clock, whatever the browser's time zone, and keeps the gaps", () => {
    const option = curveOption(
      'heart-rate',
      curve(DAY, {
        times: [`${DAY}T00:00:00`, `${DAY}T00:02:00`, `${DAY}T12:30:00`],
        values: [50, null, 96],
      }),
      { low: null, high: null, resting: 48 },
    ) as unknown as Shape;

    const noon = Date.UTC(2026, 11, 5, 12, 30);
    expect(option.useUTC).toBe(true);
    expect(option.series[0].data.at(-1)).toEqual([noon, 96]);
    expect(option.series[0].data[1]).toEqual([Date.UTC(2026, 11, 5, 0, 2), null]);
    expect(option.series[0].connectNulls).toBe(false);
    expect(option.xAxis.axisLabel.formatter(noon)).toBe('12:30');
    expect(option.tooltip.formatter([{ value: [noon, 96] }])).toBe('12:30: 96 bpm');
    // The whole day, also when the readings stop before
    expect([option.xAxis.min, option.xAxis.max]).toEqual([
      Date.UTC(2026, 11, 5),
      Date.UTC(2026, 11, 6),
    ]);
    expect(option.series[0].markLine?.data).toEqual([{ yAxis: 48 }]);
  });

  it('shades the balanced range of the HRV and never cuts it', () => {
    const option = curveOption(
      'hrv',
      curve(DAY, { times: ['2026-12-04T23:30:00', `${DAY}T03:00:00`], values: [50, 52] }),
      { low: 44, high: 60, resting: null },
    ) as unknown as Shape;
    expect(option.series[0].markArea?.data).toEqual([[{ yAxis: 44 }, { yAxis: 60 }]]);
    expect(option.yAxis.min).toBeLessThanOrEqual(44);
    expect(option.yAxis.max).toBeGreaterThanOrEqual(60);
  });

  it('shades sleep and activities under the Body Battery, always from 0 to 100', () => {
    const option = curveOption(
      'body-battery',
      curve(DAY, {
        times: [`${DAY}T00:00:00`, `${DAY}T07:00:00`],
        values: [40, 88],
        events: [
          { type: 'ACTIVITY', start: `${DAY}T17:00:00`, duration_s: 3600, impact: -22 },
          { type: 'STRESS', start: `${DAY}T10:00:00`, duration_s: 3600, impact: -5 },
        ],
      }),
      { low: null, high: null, resting: null },
    ) as unknown as Shape;
    expect([option.yAxis.min, option.yAxis.max]).toEqual([0, 100]);
    expect(option.series[0].markArea?.data).toEqual([
      [{ xAxis: Date.UTC(2026, 11, 5, 17) }, { xAxis: Date.UTC(2026, 11, 5, 18) }],
    ]);
  });
});

describe('trendOption', () => {
  it('marks the open day, and gives every day a column to click', () => {
    const option = trendOption(
      ['2026-12-03', '2026-12-04', DAY],
      [50, null, 54],
      DAY,
      'ms',
    ) as unknown as Shape;
    const [line, columns] = option.series;
    expect(line.data[0]).toBe(50);
    expect(line.data[1]).toBeNull();
    expect(line.data[2]).toMatchObject({ value: 54, itemStyle: { color: CORAL } });
    expect(columns.type).toBe('bar');
    expect(columns.data).toEqual([option.yAxis.max, option.yAxis.max, option.yAxis.max]);
    expect(option.tooltip.formatter([{ dataIndex: 0 }])).toBe('gio 3 dic: 50 ms');
    expect(option.tooltip.formatter([{ dataIndex: 1 }])).toBe('ven 4 dic: —');
  });
});
