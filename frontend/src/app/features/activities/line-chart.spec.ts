import { TestBed } from '@angular/core/testing';
import { beforeEach } from 'vitest';

import { ChartRenderer } from '../../shared/charts/chart-renderer';
import { FakeChartRenderer } from '../../shared/charts/fake-chart-renderer';
import { CORAL, GRID, MUTED, NAVY, SERIES, withAlpha } from '../../shared/charts/palette';

import { Axis, Series } from './format';
import { LineChart, lineOption, selectionOnAxis } from './line-chart';

const axis = (values: number[]): Axis => ({ values, label: 'km', format: (v) => `${v} km` });
const series = (values: (number | null)[]): Series => ({
  key: 'heart_rate',
  label: 'Frequenza cardiaca',
  values,
  format: (v) => `${v} bpm`,
  inverted: false,
});

describe('LineChart', () => {
  let fake: FakeChartRenderer;

  beforeEach(() => {
    fake = new FakeChartRenderer();
    TestBed.configureTestingModule({ providers: [{ provide: ChartRenderer, useValue: fake }] });
  });

  async function render(inputs: Record<string, unknown>) {
    const fixture = TestBed.createComponent(LineChart);
    for (const [name, value] of Object.entries(inputs)) {
      fixture.componentRef.setInput(name, value);
    }
    const hovers: (number | null)[] = [];
    fixture.componentInstance.hover.subscribe((h) => hovers.push(h));
    await fixture.whenStable();
    return { fixture, hovers, el: fixture.nativeElement as HTMLElement };
  }

  it('keeps its title, range and label, without a legend', async () => {
    const { el } = await render({ axis: axis([0, 1]), series: series([120, 140]) });
    expect(el.querySelector('figcaption')?.textContent).toContain('Frequenza cardiaca');
    expect(el.textContent).toContain('120 bpm');
    expect(el.textContent).toContain('140 bpm');
    expect(el.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe(
      "Frequenza cardiaca lungo l'attività",
    );
    expect(shape(fake.options.at(-1)).legend).toBeUndefined();
  });

  it('draws a lone activity in coral', async () => {
    await render({ axis: axis([0, 1]), series: series([120, 140]) });
    expect(shape(fake.options.at(-1)).series[0].lineStyle.color).toBe(CORAL);
  });

  it('joins the group it is given', async () => {
    await render({ axis: axis([0, 1]), series: series([120, 140]), group: 'activity-1' });
    expect(fake.groups).toEqual(['activity-1']);
  });

  it('reports the hovered point once per point, and when the pointer leaves', async () => {
    const { hovers } = await render({
      axis: axis([0, 1, 2]),
      series: series([120, 140, 130]),
      indexes: [0, 5, 10],
    });
    fake.fire('updateAxisPointer', { axesInfo: [{ value: 0.9 }] });
    fake.fire('updateAxisPointer', { axesInfo: [{ value: 1.1 }] });
    fake.fire('updateAxisPointer', { axesInfo: [{ value: 2 }] });
    fake.fire('globalout', {});
    expect(hovers).toEqual([5, 10, null]);
  });

  it('shades the stretch selected on the profile', async () => {
    const { fixture } = await render({
      axis: axis([0, 1, 2]),
      series: series([120, 140, 130]),
      indexes: [0, 5, 10],
    });
    fixture.componentRef.setInput('selection', { from: 5, to: 10 });
    await fixture.whenStable();
    expect(shape(fake.options.at(-1)).series[0].markArea?.data).toEqual([
      [{ xAxis: 1 }, { xAxis: 2 }],
    ]);
  });

  it('overlays a second activity with its legend', async () => {
    await render({
      axis: axis([0, 1]),
      series: series([120, 140]),
      firstLabel: 'Giro di oggi',
      second: { axis: axis([0, 2]), series: series([100, 160]), label: 'Giro di ieri' },
    });
    const o = shape(fake.options.at(-1));
    expect(o.legend?.data).toEqual(['Giro di oggi', 'Giro di ieri']);
    expect(o.series.map((s) => s.lineStyle.color)).toEqual([SERIES.first, SERIES.second]);
  });

  it('sits in a white raised card with no old colours', async () => {
    const { el } = await render({ axis: axis([0, 1]), series: series([120, 140]) });
    const figure = el.querySelector('figure');
    for (const c of ['rounded-2xl', 'border-hairline', 'bg-white', 'shadow-raised']) {
      expect(figure?.classList).toContain(c);
    }
    expect(el.innerHTML).not.toMatch(/slate-|indigo-|gray-/);
  });
});

/** The parts of a line option the tests read. */
interface LineShape {
  xAxis: { type: string; min: number; max: number };
  yAxis: { inverse?: boolean };
  legend?: { data: string[] };
  brush?: unknown;
  tooltip: { trigger: string; formatter: (params: unknown) => string };
  series: {
    name?: string;
    connectNulls: boolean;
    data: [number, number | null][];
    markArea?: { data: [{ xAxis: number }, { xAxis: number }][] };
    lineStyle: { color: string };
  }[];
}

const HR: Series = {
  key: 'heart_rate',
  label: 'Frequenza cardiaca',
  values: [100, null, 120],
  format: (v) => `${Math.round(v)} bpm`,
  inverted: false,
};
const KM: Axis = { values: [0, 1, 2], label: 'km', format: (v) => `${v} km` };

function shape(o: unknown): LineShape {
  return o as LineShape;
}

describe('lineOption', () => {
  it('draws one measure on a value x axis, gaps kept, nothing to select', () => {
    const o = shape(lineOption(KM, HR, { colour: '#4f46e5' }));
    expect(o.xAxis.type).toBe('value');
    expect(o.xAxis.min).toBe(0);
    expect(o.xAxis.max).toBe(2);
    expect(o.series).toHaveLength(1);
    expect(o.series[0].data).toEqual([
      [0, 100],
      [1, null],
      [2, 120],
    ]);
    expect(o.series[0].connectNulls).toBe(false);
    expect(o.series[0].lineStyle.color).toBe('#4f46e5');
    expect(o.brush).toBeUndefined();
    expect(o.legend).toBeUndefined();
    expect(o.tooltip.trigger).toBe('axis');
  });

  it('uses the shared x scale it is given', () => {
    const o = shape(lineOption(KM, HR, { colour: '#4f46e5', xRange: { min: 0, max: 5 } }));
    expect(o.xAxis.max).toBe(5);
  });

  it('draws pace upside down', () => {
    const pace: Series = { ...HR, key: 'pace', inverted: true };
    expect(shape(lineOption(KM, pace, { colour: '#4f46e5' })).yAxis.inverse).toBe(true);
    expect(shape(lineOption(KM, HR, { colour: '#4f46e5' })).yAxis.inverse).toBeFalsy();
  });

  it('shades the selected stretch', () => {
    const o = shape(lineOption(KM, HR, { colour: '#4f46e5', selection: [1, 2] }));
    expect(o.series[0].markArea?.data).toEqual([[{ xAxis: 1 }, { xAxis: 2 }]]);
    expect(shape(lineOption(KM, HR, { colour: '#4f46e5' })).series[0].markArea).toBeUndefined();
  });

  it('fills the heart rate like the elevation profile, no other measure', () => {
    const fill = (series: Series, more = {}) =>
      (
        lineOption(KM, series, { colour: CORAL, ...more }) as unknown as {
          series: { areaStyle?: { color: string } }[];
        }
      ).series.map((s) => s.areaStyle?.color);
    expect(fill(HR)).toEqual([withAlpha(CORAL, 0.1)]);
    expect(fill({ ...HR, key: 'pace', inverted: true })).toEqual([undefined]);
    // Two activities: one fill over the other would hide which is which
    const second = { axis: KM, series: HR, label: 'Ieri', colour: NAVY };
    expect(fill(HR, { second })).toEqual([undefined, undefined]);
  });

  it('formats the tooltip with "—" for a missing value', () => {
    const o = shape(lineOption(KM, HR, { colour: '#4f46e5' }));
    const text = o.tooltip.formatter([{ axisValue: 1, seriesIndex: 0, value: [1, null] }]);
    expect(text).toContain('1 km');
    expect(text).toContain('—');
    expect(o.tooltip.formatter([{ axisValue: 2, seriesIndex: 0, value: [2, 120] }])).toContain(
      '120 bpm',
    );
  });

  it('overlays a second activity with a legend, nothing past its end', () => {
    const o = shape(
      lineOption(KM, HR, {
        colour: '#4f46e5',
        firstLabel: 'Giro di oggi',
        second: {
          axis: { ...KM, values: [0, 1] },
          series: { ...HR, values: [90, 95] },
          label: 'Giro di ieri',
          colour: '#f97316',
        },
      }),
    );
    expect(o.legend?.data).toEqual(['Giro di oggi', 'Giro di ieri']);
    expect(o.series.map((s) => s.name)).toEqual(['Giro di oggi', 'Giro di ieri']);
    const inside = o.tooltip.formatter([
      { axisValue: 1, seriesIndex: 0, value: [1, null] },
      { axisValue: 1, seriesIndex: 1, value: [1, 95] },
    ]);
    expect(inside).toContain('Giro di ieri');
    expect(inside).toContain('95 bpm');
    // ECharts gives the shorter line its last point: past its end it is left out
    const past = o.tooltip.formatter([
      { axisValue: 2, seriesIndex: 0, value: [2, 120] },
      { axisValue: 2, seriesIndex: 1, value: [1, 95] },
    ]);
    expect(past).toContain('120 bpm');
    expect(past).not.toContain('Giro di ieri');
  });
});

describe('lineOption average', () => {
  const HR = { ...series([120, 160]), average: 143 };
  interface MarkLine {
    label: { formatter: string };
    lineStyle: { type: string };
    data: { yAxis: number }[];
  }
  const markLines = (o: unknown) =>
    (o as { series: { markLine?: MarkLine }[] }).series.map((s) => s.markLine);

  it('draws the average as a dashed line with its value', () => {
    const [line] = markLines(lineOption(axis([0, 1]), HR, { colour: CORAL }));
    expect(line?.data).toEqual([{ yAxis: 143 }]);
    expect(line?.lineStyle.type).toBe('dashed');
    expect(line?.label.formatter).toBe('Media 143 bpm');
  });

  it('has none without an average, nor in a comparison', () => {
    const none = { ...HR, average: null };
    expect(markLines(lineOption(axis([0, 1]), none, { colour: CORAL }))).toEqual([undefined]);
    const second = { axis: axis([0, 1]), series: HR, label: 'B', colour: NAVY };
    expect(markLines(lineOption(axis([0, 1]), HR, { colour: CORAL, second }))).toEqual([
      undefined,
      undefined,
    ]);
  });
});

describe('lineOption comparison tooltip', () => {
  it('shows both activities even when ECharts offers only the nearer line', () => {
    const o = shape(
      lineOption(
        { ...KM, values: [0, 1, 2] },
        { ...HR, values: [100, 110, 120] },
        {
          colour: '#4f46e5',
          firstLabel: 'Giro di oggi',
          second: {
            axis: { ...KM, values: [0.05, 1.05, 1.95] },
            series: { ...HR, values: [90, 95, 99] },
            label: 'Giro di ieri',
            colour: '#f97316',
          },
        },
      ),
    );
    // The two lines are sampled apart: ECharts hands over just the closer one
    const text = o.tooltip.formatter([{ axisValue: 1.05, seriesIndex: 1, value: [1.05, 95] }]);
    expect(text).toContain('Giro di oggi: 110 bpm');
    expect(text).toContain('Giro di ieri: 95 bpm');
  });
});

describe('selectionOnAxis', () => {
  const axis: Axis = { values: [0, 0.2, 0.4], label: 'km', format: (v) => `${v} km` };

  it('maps a track range to the kept points inside it', () => {
    expect(selectionOnAxis([0, 2, 4], axis, { from: 1, to: 4 })).toEqual([0.2, 0.4]);
    expect(selectionOnAxis([0, 2, 4], axis, { from: 0, to: 4 })).toEqual([0, 0.4]);
  });

  it('has nothing to shade without a range or between two kept points', () => {
    expect(selectionOnAxis([0, 2, 4], axis, null)).toBeNull();
    expect(selectionOnAxis([0, 4], { ...axis, values: [0, 0.4] }, { from: 1, to: 3 })).toBeNull();
  });
});

describe('lineOption colours', () => {
  it('draws its lines 2 px on light grid lines, the selection in navy', () => {
    const o = lineOption(KM, HR, {
      colour: NAVY,
      selection: [1, 2],
      firstLabel: 'Oggi',
      second: { axis: KM, series: HR, label: 'Ieri', colour: CORAL },
    }) as unknown as {
      legend: { textStyle: { color: string } };
      xAxis: { axisLabel: { color: string } };
      yAxis: { axisLabel: { color: string }; splitLine: { lineStyle: { color: string } } };
      series: { lineStyle: { width: number }; markArea?: { itemStyle: { color: string } } }[];
    };
    expect(o.xAxis.axisLabel.color).toBe(MUTED);
    expect(o.yAxis.axisLabel.color).toBe(MUTED);
    expect(o.yAxis.splitLine.lineStyle.color).toBe(GRID);
    expect(o.legend.textStyle.color).toBe(NAVY);
    expect(o.series.map((s) => s.lineStyle.width)).toEqual([2, 2]);
    expect(o.series[0].markArea?.itemStyle.color).toBe(withAlpha(NAVY, 0.08));
  });

  it('marks where the laps begin, above the plot also upside down, beside the average', () => {
    const read = (inverted: boolean) =>
      (
        lineOption(
          KM,
          { ...HR, inverted, average: 110 },
          { colour: CORAL, marks: [{ x: 1, label: '2' }], warmup: [0, 1] },
        ) as unknown as {
          series: {
            markLine: { data: { xAxis?: number; yAxis?: number; label: { position: string } }[] };
            markArea: { data: { xAxis: number }[][] };
          }[];
        }
      ).series[0];
    const { markLine, markArea } = read(false);
    expect(markLine.data.map((m) => [m.xAxis, m.yAxis])).toEqual([
      [1, undefined],
      [undefined, 110],
    ]);
    expect(markArea.data[0].map((a) => a.xAxis)).toEqual([0, 1]);
    expect(markLine.data[0].label.position).toBe('end');
    expect(read(true).markLine.data[0].label.position).toBe('start');
  });
});
