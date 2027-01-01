import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';

import { pass } from '../../../testing/segments';
import { settle } from '../../../testing/settle';
import { ChartRenderer } from '../../shared/charts/chart-renderer';
import { FakeChartRenderer } from '../../shared/charts/fake-chart-renderer';
import { CORAL } from '../../shared/charts/palette';
import { gapsOption, SegmentTimes } from './segment-times';
import type { SegmentPass } from './segments.service';

const BEST = pass({ start_time: '2026-09-12T08:00:00Z', seconds: 702 });
const LATER = pass({
  activity_id: 12,
  start_time: '2026-10-03T08:00:00Z',
  seconds: 718,
  moving_s: 711,
  rank: 2,
  behind_s: 16,
});
const FIRST = pass({
  activity_id: 13,
  start_time: '2025-05-01T08:00:00Z',
  seconds: 760,
  moving_s: 760,
  rank: 3,
  behind_s: 58,
});

interface Option {
  xAxis: {
    data: string[];
    axisLabel: { interval: number | string; formatter: (v: string, i: number) => string };
  };
  yAxis: {
    position: string;
    interval: number;
    max: number;
    axisLabel: { formatter: (v: number) => string };
  };
  series: {
    data: { value: number; itemStyle: { color: string } }[];
    barMinHeight: number;
    label: { formatter: (p: { dataIndex: number }) => string };
  }[];
  tooltip: { formatter: (p: { dataIndex: number }[]) => string };
}

/** As the component gives them: oldest first. */
const draw = (...passes: SegmentPass[]) => gapsOption(passes) as unknown as Option;

describe('gapsOption', () => {
  const option = draw(FIRST, BEST, LATER);

  it('draws a column for each pass, as high as its gap from the best', () => {
    expect(option.series).toHaveLength(1);
    expect(option.series[0].data.map((d) => d.value)).toEqual([58, 0, 16]);
    // The best has no gap: without a least height it would not be seen
    expect(option.series[0].barMinHeight).toBeGreaterThan(0);
  });

  it('colours the best alone, all of them when they share the place', () => {
    const best = (o: Option) => o.series[0].data.map((d) => d.itemStyle.color === CORAL);
    expect(best(option)).toEqual([false, true, false]);
    expect(best(draw(BEST, { ...BEST, activity_id: 14 }, LATER))).toEqual([true, true, false]);
  });

  it('writes the date under each column and the time over it', () => {
    expect(option.xAxis.data).toHaveLength(3);
    expect(option.xAxis.axisLabel.formatter('', 0)).toBe('1 mag\n2025');
    expect(option.series[0].label.formatter({ dataIndex: 0 })).toBe('12:40');
  });

  it('leaves no date out, unless the columns are closer than their dates', () => {
    expect(option.xAxis.axisLabel.interval).toBe(0);
    const many = draw(...Array.from({ length: 300 }, (_, i) => pass({ activity_id: i })));
    expect(many.xAxis.axisLabel.interval).toBe('auto');
  });

  it('has its scale beside the latest passes, which come first into view', () => {
    expect(option.yAxis.position).toBe('right');
  });

  it('marks the gaps at round times', () => {
    expect([option.yAxis.interval, option.yAxis.max]).toEqual([15, 60]);
    expect([0, 15, 60].map(option.yAxis.axisLabel.formatter)).toEqual(['0', '+0:15', '+1:00']);
    const scale = (behind_s: number) => {
      const { interval, max } = draw(BEST, { ...LATER, behind_s }).yAxis;
      return [interval, max];
    };
    expect(scale(0)).toEqual([1, 1]);
    expect(scale(364)).toEqual([120, 480]);
    expect(scale(30_000)).toEqual([10_800, 32_400]);
  });

  it('tells the figures of a pass', () => {
    expect(option.tooltip.formatter([{ dataIndex: 2 }])).toBe(
      '3 ott 2026<br>Tempo 11:58 (+0:16)<br>In movimento 11:51',
    );
    expect(option.tooltip.formatter([{ dataIndex: 1 }])).toBe(
      '12 set 2026<br>Tempo 11:42 (il migliore)<br>In movimento 11:42',
    );
  });

  it('tells the laps of one activity apart', () => {
    const laps = draw(BEST, { ...LATER, activity_id: BEST.activity_id, number: 2 });
    expect(laps.tooltip.formatter([{ dataIndex: 1 }])).toContain('3 ott 2026 · giro 2<br>');
  });
});

describe('SegmentTimes', () => {
  let charts: FakeChartRenderer;
  let fixture: ComponentFixture<SegmentTimes>;

  beforeEach(async () => {
    charts = new FakeChartRenderer();
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: ChartRenderer, useValue: charts }],
    });
    fixture = TestBed.createComponent(SegmentTimes);
    // Fastest first, as the backend sends them
    fixture.componentRef.setInput('ranking', [BEST, LATER, FIRST]);
    await settle(fixture);
  });

  const wide = () =>
    parseInt(
      (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('app-chart')!.style
        .minWidth,
    );

  it('draws the passes oldest first', () => {
    const option = charts.options.at(-1) as unknown as Option;
    expect(option.series[0].data.map((d) => d.value)).toEqual([58, 0, 16]);
  });

  it('opens the activity of the column clicked', () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    charts.fire('click', { dataIndex: 2 });
    expect(navigate).toHaveBeenCalledWith(['/activities', 12]);
  });

  it('is wider than the page when there are many passes, up to what a canvas can hold', async () => {
    expect(wide()).toBeLessThan(300);
    const many = (n: number) => Array.from({ length: n }, (_, i) => pass({ activity_id: i }));
    fixture.componentRef.setInput('ranking', many(40));
    await settle(fixture);
    expect(wide()).toBeGreaterThan(40 * 44);
    fixture.componentRef.setInput('ranking', many(1000));
    await settle(fixture);
    expect(wide()).toBe(5000);
  });
});
