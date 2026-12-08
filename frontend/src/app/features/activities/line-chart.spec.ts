import { TestBed } from '@angular/core/testing';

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
  it('draws one line without a legend', async () => {
    const fixture = TestBed.createComponent(LineChart);
    fixture.componentRef.setInput('axis', axis([0, 1]));
    fixture.componentRef.setInput('series', series([120, 140]));
    await fixture.whenStable();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelectorAll('path').length).toBe(1);
    expect(el.textContent).not.toContain('Giro');
  });

  it('draws a second line on a shared scale, with a legend', async () => {
    const fixture = TestBed.createComponent(LineChart);
    fixture.componentRef.setInput('axis', axis([0, 1]));
    fixture.componentRef.setInput('series', series([120, 140]));
    fixture.componentRef.setInput('firstLabel', 'Giro di oggi');
    fixture.componentRef.setInput('second', {
      axis: axis([0, 2]),
      series: series([100, 160]),
      label: 'Giro di ieri',
    });
    await fixture.whenStable();
    const el: HTMLElement = fixture.nativeElement;
    const paths = el.querySelectorAll('path');
    expect(paths.length).toBe(2);
    // The first line ends at x = 1 of 2: half the width
    expect(paths[0].getAttribute('d')).toContain('L300.0');
    expect(el.textContent).toContain('Giro di oggi');
    expect(el.textContent).toContain('Giro di ieri');
    expect(el.textContent).toContain('100 bpm');
    expect(el.textContent).toContain('2 km');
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
