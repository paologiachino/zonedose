import { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';

import { ChartRenderer } from '../../shared/charts/chart-renderer';
import { FakeChartRenderer } from '../../shared/charts/fake-chart-renderer';
import {
  CORAL,
  CORAL_SOFT,
  MUTED_ON_NAVY,
  NAVY_TRACK,
  SLEEP_AWAKE,
  SLEEP_REM,
  withAlpha,
} from '../../shared/charts/palette';
import { HrvTrend, hrvOption } from './hrv-trend';
import { SleepBars, sleepOption } from './sleep-bars';
import { areaPath, Sparkline } from './sparkline';

function render<T>(component: Type<T>, inputs: Record<string, unknown>): HTMLElement {
  const fixture = TestBed.createComponent(component);
  for (const [name, value] of Object.entries(inputs)) {
    fixture.componentRef.setInput(name, value);
  }
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('charts', () => {
  it('sparkline draws a coral line over a coral area, without an end dot', () => {
    const el = render(Sparkline, { values: [1, 5, 3], label: 'HRV' });
    const line = el.querySelector('path[fill="none"]');
    const area = el.querySelector('path.fill-coral');
    expect(line?.classList).toContain('stroke-coral');
    expect(area?.getAttribute('fill-opacity')).toBe('0.16');
    expect(el.querySelectorAll('circle')).toHaveLength(0);
    expect(el.querySelector('svg')?.getAttribute('aria-label')).toBe('HRV');
  });

  it('sparkline draws a flat series across the middle, not on the bottom edge', () => {
    const el = render(Sparkline, { values: [50, 50, 50], label: 'FC' });
    const d = el.querySelector('path[fill="none"]')?.getAttribute('d') ?? '';
    const ys = [...d.matchAll(/[ML][\d.]+ ([\d.]+)/g)].map((m) => Number(m[1]));
    expect(ys).toHaveLength(3);
    expect(ys.every((y) => y === 18)).toBe(true);
  });

  it('sparkline stays empty with one value', () => {
    const el = render(Sparkline, { values: [null, 5, null], label: 'HRV' });
    expect(el.querySelector('svg')).not.toBeNull();
    expect(el.querySelectorAll('path, polyline, circle')).toHaveLength(0);
  });

  it('closes one area per run of days down to the baseline, none for a lone day', () => {
    const points = [
      { x: 0, y: 1 },
      { x: 1, y: 2 },
      null,
      { x: 3, y: 1 },
      { x: 4, y: 0 },
      null,
      { x: 6, y: 5 },
    ];
    expect(areaPath(points, 10)).toBe(
      'M0.0 10.0L0.0 1.0L1.0 2.0L1.0 10.0Z' + 'M3.0 10.0L3.0 1.0L4.0 0.0L4.0 10.0Z',
    );
    expect(areaPath([{ x: 2, y: 3 }], 10)).toBe('');
  });

  it('a null breaks the line into two segments', () => {
    const el = render(Sparkline, { values: [1, 2, null, 4, 5], label: 'x' });
    expect(el.querySelector('path')?.getAttribute('d')?.match(/M/g)).toHaveLength(2);
  });

  it('an isolated point is drawn as a zero-length segment', () => {
    const cases: [Type<unknown>, Record<string, unknown>][] = [
      [Sparkline, { values: [1, null, 3, null, 5], label: 'x' }],
    ];
    for (const [Chart, inputs] of cases) {
      const d = render(Chart, inputs).querySelector('path[fill="none"]')?.getAttribute('d') ?? '';
      expect(d.match(/M(\S+ \S+)L\1(?=M|$)/g)).toHaveLength(3);
    }
  });
});

/** The parts of an option these tests read. */
interface HrvShape {
  xAxis: { type: string; data: string[] };
  yAxis: { min: number; max: number };
  tooltip: { trigger: string; formatter: (params: unknown) => string };
  series: {
    type: string;
    data: (number | null)[];
    connectNulls: boolean;
    showSymbol?: boolean;
    showAllSymbol?: boolean;
    lineStyle: { color: string };
    areaStyle?: object;
    markArea?: { data: [{ yAxis: number }, { yAxis: number }][] };
    markLine?: { data: { yAxis: number }[]; lineStyle: { type: string } };
  }[];
}

interface SleepShape {
  xAxis: { type: string; data: string[] };
  yAxis: { interval: number; axisLabel: { formatter: (seconds: number) => string } };
  tooltip: { trigger: string; formatter: (params: unknown) => string };
  series: {
    type: string;
    name: string;
    stack: string;
    data: (number | null)[];
    itemStyle: { color: string };
  }[];
}

const DATES = ['2026-12-01', '2026-12-02', '2026-12-03'];

/** Axis label colours, shared by both charts. */
interface AxisShape {
  xAxis: { axisLabel: { color: string } };
  yAxis: { axisLabel: { color: string } };
}

/** The HRV series' colours on the band. */
interface NavyHrvSeries {
  areaStyle: { color: string };
  markArea: { itemStyle: { color: string } };
  markLine: { lineStyle: { color: string } };
}

describe('hrvOption', () => {
  const option = (
    values: (number | null)[],
    band: { low: number; high: number } | null,
    avg: number | null,
  ) => hrvOption(values, DATES, band, avg) as unknown as HrvShape;

  it('draws a coral line over an area, one point per day, gaps kept', () => {
    const o = option([58, null, 62], null, null);
    const line = o.series[0];
    expect(o.xAxis).toMatchObject({ type: 'category', data: DATES });
    expect(line.type).toBe('line');
    expect(line.data).toEqual([58, null, 62]);
    expect(line.connectNulls).toBe(false);
    expect(line.lineStyle.color).toBe(CORAL);
    expect(line.areaStyle).toBeDefined();
    // an isolated day is still visible as a dot, however many days are shown
    expect(line.showSymbol).not.toBe(false);
    expect(line.showAllSymbol).toBe(true);
  });

  it('draws on the navy band: coral area, range in navy-track, average in white', () => {
    const o = option([58, 62, 60], { low: 52, high: 68 }, 60);
    const line = o.series[0] as unknown as NavyHrvSeries;
    expect(line.areaStyle.color).toBe(withAlpha(CORAL, 0.14));
    expect(line.markArea.itemStyle.color).toBe(NAVY_TRACK);
    expect(line.markLine.lineStyle.color).toBe(withAlpha('#ffffff', 0.5));
    const axes = o as unknown as AxisShape;
    expect(axes.xAxis.axisLabel.color).toBe(MUTED_ON_NAVY);
    expect(axes.yAxis.axisLabel.color).toBe(MUTED_ON_NAVY);
  });

  it('shades the personal range as a band', () => {
    expect(option([58, 62, 60], { low: 52, high: 68 }, null).series[0].markArea?.data).toEqual([
      [{ yAxis: 52 }, { yAxis: 68 }],
    ]);
  });

  it('swaps a range given upside down', () => {
    expect(option([58, 62, 60], { low: 68, high: 52 }, null).series[0].markArea?.data).toEqual([
      [{ yAxis: 52 }, { yAxis: 68 }],
    ]);
  });

  it('has no band without a range and no average line without an average', () => {
    const line = option([58, 62, 60], null, null).series[0];
    expect(line.markArea).toBeUndefined();
    expect(line.markLine).toBeUndefined();
  });

  it('draws the weekly average dashed', () => {
    const markLine = option([58, 62, 60], null, 60).series[0].markLine;
    expect(markLine?.data).toEqual([{ yAxis: 60 }]);
    expect(markLine?.lineStyle.type).toBe('dashed');
  });

  it('labels only the round ticks, so the padded ends do not crowd them', () => {
    const y = option([58, 62, 60], { low: 44, high: 51 }, 50).yAxis as unknown as {
      axisLabel: { showMinLabel: boolean; showMaxLabel: boolean };
    };
    expect(y.axisLabel.showMinLabel).toBe(false);
    expect(y.axisLabel.showMaxLabel).toBe(false);
  });

  it('keeps the band and the average inside the y range', () => {
    const o = option([58, 62, 60], { low: 40, high: 70 }, 75);
    expect(o.yAxis.min).toBeLessThanOrEqual(40);
    expect(o.yAxis.max).toBeGreaterThanOrEqual(75);
  });

  it('names the day and the value in the tooltip, a dash when missing', () => {
    const o = option([58, null, 62], null, null);
    expect(o.tooltip.trigger).toBe('axis');
    const day = o.tooltip.formatter([{ dataIndex: 2, value: 62 }]);
    expect(day).toContain('3 dic');
    expect(day).toContain('62 ms');
    expect(o.tooltip.formatter([{ dataIndex: 1, value: null }])).toContain('—');
  });
});

describe('sleepOption', () => {
  const nights = [
    { date: '2026-12-01', deep_s: 3600, light_s: 14400, rem_s: 5400, awake_s: 600 },
    { date: '2026-12-02', deep_s: null, light_s: null, rem_s: null, awake_s: null },
  ];
  const option = () => sleepOption(nights) as unknown as SleepShape;

  it('stacks deep, light, REM and awake in the band colours', () => {
    const series = option().series;
    expect(series.map((s) => s.name)).toEqual(['profondo', 'leggero', 'REM', 'sveglio']);
    expect(series.every((s) => s.type === 'bar' && s.stack === series[0].stack)).toBe(true);
    expect(series.map((s) => s.itemStyle.color)).toEqual([
      CORAL,
      CORAL_SOFT,
      SLEEP_REM,
      SLEEP_AWAKE,
    ]);
  });

  it('writes the axis labels for the navy band', () => {
    const o = option() as unknown as AxisShape;
    expect(o.xAxis.axisLabel.color).toBe(MUTED_ON_NAVY);
    expect(o.yAxis.axisLabel.color).toBe(MUTED_ON_NAVY);
  });

  it('keeps one slot per night, empty nights included', () => {
    const o = option();
    expect(o.xAxis).toMatchObject({ type: 'category', data: ['2026-12-01', '2026-12-02'] });
    expect(o.series[0].data).toEqual([3600, null]);
    expect(o.series[3].data).toEqual([600, null]);
  });

  it('marks the y axis on whole hours only', () => {
    const y = option().yAxis;
    expect(y.interval % 3600).toBe(0);
    expect(y.axisLabel.formatter(2 * y.interval)).toBe(`${(2 * y.interval) / 3600} h`);
  });

  it('names the night and each stage in the tooltip', () => {
    const o = option();
    expect(o.tooltip.trigger).toBe('axis');
    const text = o.tooltip.formatter([{ dataIndex: 0 }]);
    expect(text).toContain('1 dic');
    expect(text).toContain('profondo 1h 0m');
    expect(text).toContain('leggero 4h 0m');
    expect(text).toContain('REM 1h 30m');
    expect(text).toContain('sveglio 10m');
    expect(o.tooltip.formatter([{ dataIndex: 1 }])).toContain('nessun dato');
  });
});

describe('home charts on ECharts', () => {
  let fake: FakeChartRenderer;

  beforeEach(() => {
    fake = new FakeChartRenderer();
    TestBed.configureTestingModule({ providers: [{ provide: ChartRenderer, useValue: fake }] });
  });

  const label = (el: HTMLElement) => el.querySelector('[role="img"]')?.getAttribute('aria-label');

  it('hrv trend keeps its accessible summary', () => {
    const el = render(HrvTrend, {
      values: [58, null, 62],
      dates: DATES,
      low: 52,
      high: 68,
      weeklyAvg: 60,
    });
    expect(label(el)).toBe('HRV notturno: da 58 a 62 ms');
  });

  it('hrv trend says when there is no data', () => {
    const el = render(HrvTrend, { values: [null, null], dates: DATES.slice(0, 2) });
    expect(label(el)).toBe('HRV notturno: nessun dato');
  });

  it('hrv trend draws its option', async () => {
    const fixture = TestBed.createComponent(HrvTrend);
    fixture.componentRef.setInput('values', [58, null, 62]);
    fixture.componentRef.setInput('dates', DATES);
    await fixture.whenStable();
    expect((fake.options.at(-1) as unknown as HrvShape).series[0].data).toEqual([58, null, 62]);
  });

  it('sleep bars keep the legend and count only nights with data', () => {
    const el = render(SleepBars, {
      nights: [
        { date: '2026-12-01', deep_s: 3600, light_s: null, rem_s: null, awake_s: null },
        { date: '2026-12-02', deep_s: null, light_s: null, rem_s: null, awake_s: null },
        { date: '2026-12-03', deep_s: null, light_s: 100, rem_s: null, awake_s: null },
      ],
    });
    expect(el.querySelectorAll('li')).toHaveLength(4);
    expect(el.textContent).toContain('profondo');
    expect(label(el)).toBe('Sonno per notte, 2 notti');
  });

  it('sleep bars put the legend above the chart', () => {
    const el = render(SleepBars, { nights: [] });
    const legend = el.querySelector('ul') as HTMLElement;
    const chart = el.querySelector('app-chart') as HTMLElement;
    expect(legend.compareDocumentPosition(chart) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(legend.classList).toContain('text-muted-on-navy');
  });

  it('sleep bars say one night in the singular', () => {
    const el = render(SleepBars, {
      nights: [{ date: '2026-12-01', deep_s: 3600, light_s: null, rem_s: null, awake_s: null }],
    });
    expect(label(el)).toBe('Sonno per notte, 1 notte');
  });
});
