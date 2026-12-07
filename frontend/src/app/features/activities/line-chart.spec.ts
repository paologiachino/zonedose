import { TestBed } from '@angular/core/testing';

import { Axis, Series } from './format';
import { LineChart } from './line-chart';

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
