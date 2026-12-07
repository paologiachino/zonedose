import { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { HrvTrend } from './hrv-trend';
import { SleepBars } from './sleep-bars';
import { Sparkline } from './sparkline';

function render<T>(component: Type<T>, inputs: Record<string, unknown>): HTMLElement {
  const fixture = TestBed.createComponent(component);
  for (const [name, value] of Object.entries(inputs)) {
    fixture.componentRef.setInput(name, value);
  }
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('charts', () => {
  it('sparkline draws a line and marks the last point', () => {
    const el = render(Sparkline, { values: [1, null, 3], label: 'HRV' });
    expect(el.querySelectorAll('path, polyline')).toHaveLength(1);
    expect(el.querySelectorAll('circle')).toHaveLength(1);
    expect(el.querySelector('svg')?.getAttribute('aria-label')).toBe('HRV');
  });

  it('sparkline stays empty with one value', () => {
    const el = render(Sparkline, { values: [null, 5, null], label: 'HRV' });
    expect(el.querySelector('svg')).not.toBeNull();
    expect(el.querySelectorAll('path, polyline, circle')).toHaveLength(0);
  });

  it('hrv trend shows the band and an accessible summary', () => {
    const el = render(HrvTrend, {
      values: [58, null, 62],
      low: 52,
      high: 68,
      weeklyAvg: 60,
    });
    expect(el.querySelectorAll('rect')).toHaveLength(1);
    expect(el.querySelector('svg')?.getAttribute('aria-label')).toBe('HRV notturno: da 58 a 62 ms');
  });

  it('hrv trend never draws a negative band height when low is above high', () => {
    const el = render(HrvTrend, { values: [58, 62], low: 68, high: 52 });
    const rect = el.querySelector('rect');
    expect(rect).not.toBeNull();
    expect(Number(rect?.getAttribute('height'))).toBeGreaterThan(0);
  });

  it('hrv trend has no band without a range and says so without data', () => {
    const el = render(HrvTrend, { values: [null, null] });
    expect(el.querySelectorAll('rect')).toHaveLength(0);
    expect(el.querySelector('svg')?.getAttribute('aria-label')).toBe('HRV notturno: nessun dato');
  });

  it('sleep bars draw one bar per night and a legend', () => {
    const el = render(SleepBars, {
      nights: [
        { date: '2026-12-01', deep_s: 3600, light_s: 14400, rem_s: 5400, awake_s: 600 },
        { date: '2026-12-02', deep_s: null, light_s: null, rem_s: null, awake_s: null },
      ],
    });
    expect(el.querySelectorAll('svg g')).toHaveLength(2);
    expect(el.querySelectorAll('svg g')[0].querySelectorAll('rect')).toHaveLength(4);
    expect(el.querySelectorAll('svg g')[1].querySelectorAll('rect')).toHaveLength(0);
    expect(el.querySelectorAll('li')).toHaveLength(4);
    expect(el.textContent).toContain('profondo');
    expect(el.querySelector('svg')?.getAttribute('aria-label')).toBe('Sonno per notte, 1 notte');
  });

  it('sleep bars count only the nights with data in the label', () => {
    const el = render(SleepBars, {
      nights: [
        { date: '2026-12-01', deep_s: 3600, light_s: null, rem_s: null, awake_s: null },
        { date: '2026-12-02', deep_s: null, light_s: null, rem_s: null, awake_s: null },
        { date: '2026-12-03', deep_s: null, light_s: 100, rem_s: null, awake_s: null },
      ],
    });
    expect(el.querySelector('svg')?.getAttribute('aria-label')).toBe('Sonno per notte, 2 notti');
  });

  it('sparkline keeps the last-point dot, with its radius, inside the viewBox', () => {
    const el = render(Sparkline, { values: [1, 5, 3, 9], label: 'x' });
    const dot = el.querySelector('circle');
    const cx = Number(dot?.getAttribute('cx'));
    const cy = Number(dot?.getAttribute('cy'));
    const r = Number(dot?.getAttribute('r'));
    expect(cx - r).toBeGreaterThanOrEqual(0);
    expect(cx + r).toBeLessThanOrEqual(120);
    expect(cy - r).toBeGreaterThanOrEqual(0);
    expect(cy + r).toBeLessThanOrEqual(30);
  });

  it('a null breaks the line into two segments', () => {
    const el = render(Sparkline, { values: [1, 2, null, 4, 5], label: 'x' });
    expect(el.querySelector('path')?.getAttribute('d')?.match(/M/g)).toHaveLength(2);
  });

  it('an isolated point is drawn as a zero-length segment', () => {
    const cases: [Type<unknown>, Record<string, unknown>][] = [
      [Sparkline, { values: [1, null, 3, null, 5], label: 'x' }],
      [HrvTrend, { values: [50, null, 60, null, 55] }],
    ];
    for (const [Chart, inputs] of cases) {
      const d = render(Chart, inputs).querySelector('path[fill="none"]')?.getAttribute('d') ?? '';
      expect(d.match(/M(\S+ \S+)L\1(?=M|$)/g)).toHaveLength(3);
    }
  });
});
