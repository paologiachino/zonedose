import { pass } from '../../../testing/segments';
import { timesOption } from './segment-times';

const BEST = pass({ start_time: '2026-09-12T08:00:00Z', seconds: 702 });
const LATER = pass({
  activity_id: 12,
  start_time: '2026-10-03T08:00:00Z',
  seconds: 718,
  rank: 2,
  behind_s: 16,
});
const FIRST = pass({
  activity_id: 13,
  start_time: '2026-05-01T08:00:00Z',
  seconds: 760,
  rank: 3,
  behind_s: 58,
});

interface Option {
  xAxis: { axisLabel: { formatter: (v: number) => string } };
  yAxis: { inverse: boolean; axisLabel: { formatter: (v: number) => string } };
  series: { data: { value: [number, number] }[] }[];
  tooltip: { formatter: (p: { value: [number, number] }[]) => string };
}

describe('timesOption', () => {
  const option = timesOption([BEST, LATER, FIRST]) as unknown as Option;

  it('draws the passes oldest first, faster higher', () => {
    expect(option.series).toHaveLength(1);
    expect(option.series[0].data.map((d) => d.value)).toEqual([
      [Date.parse('2026-05-01T08:00:00Z'), 760],
      [Date.parse('2026-09-12T08:00:00Z'), 702],
      [Date.parse('2026-10-03T08:00:00Z'), 718],
    ]);
    expect(option.yAxis.inverse).toBe(true);
  });

  it('names the months in Italian, and the days when the passes are close together', () => {
    const time = Date.parse('2026-09-12T08:00:00Z');
    expect(option.xAxis.axisLabel.formatter(time)).toBe('set 2026');
    const close = timesOption([BEST, LATER]) as unknown as Option;
    expect(close.xAxis.axisLabel.formatter(time)).toBe('12 set');
  });

  it('reads as dates and times', () => {
    expect(option.yAxis.axisLabel.formatter(702)).toBe('11:42');
    expect(option.tooltip.formatter([option.series[0].data[1]])).toBe('12 set 2026: 11:42');
  });
});
