import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ChartRenderer } from '../../shared/charts/chart-renderer';
import { FakeChartRenderer } from '../../shared/charts/fake-chart-renderer';
import { GarminTrack } from '../garmin/garmin.service';
import {
  elevationOption,
  elevationProfile,
  rangeFromAxis,
  selectionStats,
  TrackRange,
} from './elevation';
import { formatDistance, formatDuration, formatNumber } from './format';
import { ElevationProfileView } from './elevation-profile';

/** 1000 points, one a second, 10 m apart, climbing half a metre each. */
const TRACK: GarminTrack = (() => {
  const range = Array.from({ length: 1000 }, (_, i) => i);
  return {
    activity_id: 1,
    started_at: '2026-11-01T06:30:00Z',
    coordinates: range.map((i) => [7.68 + i * 0.000127, 45.07] as [number, number]),
    seconds: range,
    altitude_m: range.map((i) => 200 + i * 0.5),
    heart_rate: range.map(() => null),
    distance_m: range.map((i) => i * 10),
    speed_mps: range.map(() => 10),
    power_w: range.map(() => null),
    cadence_rpm: range.map(() => null),
  };
})();

@Component({
  imports: [ElevationProfileView],
  template: `<app-elevation-profile
    [track]="track"
    [selectable]="selectable()"
    [selected]="selected()"
    [pointer]="pointer()"
    (selection)="selections.push($event)"
    (hover)="hovers.push($event)"
  />`,
})
class Host {
  readonly track = TRACK;
  readonly selectable = signal(true);
  readonly selected = signal<TrackRange | null | undefined>(undefined);
  readonly pointer = signal<number | null>(null);
  readonly selections: (TrackRange | null)[] = [];
  readonly hovers: (number | null)[] = [];
}

function stubPointer(coarse: boolean): void {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: coarse && query === '(pointer: coarse)',
  }));
}

function button(el: HTMLElement, text: string): HTMLButtonElement {
  const found = [...el.querySelectorAll('button')].find((b) => b.textContent?.includes(text));
  if (!found) {
    throw new Error(`no button "${text}"`);
  }
  return found;
}

describe('ElevationProfileView', () => {
  let fake: FakeChartRenderer;

  beforeEach(() => {
    fake = new FakeChartRenderer();
    TestBed.configureTestingModule({ providers: [{ provide: ChartRenderer, useValue: fake }] });
  });

  afterEach(() => vi.unstubAllGlobals());

  async function render() {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    await fixture.whenStable();
    return { fixture, host: fixture.componentInstance, el: fixture.nativeElement as HTMLElement };
  }

  it('sits in a white raised card with no old colours', async () => {
    const { el } = await render();
    const figure = el.querySelector('figure');
    for (const c of ['rounded-2xl', 'border-hairline', 'bg-white', 'shadow-raised']) {
      expect(figure?.classList).toContain(c);
    }
    expect(el.innerHTML).not.toMatch(/slate-|indigo-|gray-/);
  });

  it('points at a point of the track chosen elsewhere', async () => {
    stubPointer(false);
    const { fixture, host } = await render();
    expect(fake.pointers).toEqual([]);
    host.pointer.set(250);
    await fixture.whenStable();
    expect(fake.pointers).toEqual([2.5]);
    host.pointer.set(null);
    await fixture.whenStable();
    expect(fake.pointers).toEqual([2.5, null]);
  });

  it('tells apart the places it is given, and changes nothing without them', () => {
    const profile = elevationProfile(TRACK)!;
    const lines = (count: number) => {
      const marks = Array.from({ length: count }, (_, i) => ({ index: i * 10, label: `${i + 1}` }));
      const [series] = elevationOption(profile, marks)['series'] as {
        markLine?: { data: { xAxis: number; label: { show: boolean; formatter: string } }[] };
      }[];
      return series.markLine?.data;
    };
    expect(lines(0)).toBeUndefined();
    expect(lines(3)?.map((l) => [l.xAxis, l.label.formatter, l.label.show])).toEqual([
      [0, '1', true],
      [0.1, '2', true],
      [0.2, '3', true],
    ]);
    // All the lines, but not a wall of numbers
    expect(lines(100)).toHaveLength(100);
    expect(lines(100)!.filter((l) => l.label.show).length).toBeLessThanOrEqual(16);
  });

  it('keeps the mark of the end inside the chart, which draws only some points', () => {
    const n = 2000;
    const none = Array.from({ length: n }, () => null);
    const long: GarminTrack = {
      ...TRACK,
      coordinates: Array.from({ length: n }, (_, i) => [7 + i / 1e4, 45]),
      seconds: Array.from({ length: n }, () => 0),
      altitude_m: Array.from({ length: n }, () => 600),
      distance_m: Array.from({ length: n }, (_, i) => i * 8),
      heart_rate: none,
      speed_mps: none,
      power_w: none,
      cadence_rpm: none,
    };
    const option = elevationOption(elevationProfile(long)!, [{ index: n - 1, label: '2' }]);
    const [{ markLine }] = option['series'] as { markLine: { data: { xAxis: number }[] } }[];
    expect(markLine.data[0].xAxis).toBe((option['xAxis'] as { max: number }).max);
  });

  it('has the marks placed exactly: rounded, that of the end would fall out of the chart', () => {
    const marks = [{ index: 1, label: '1' }];
    const [{ markLine }] = elevationOption(elevationProfile(TRACK)!, marks)['series'] as {
      markLine: { precision: number };
    }[];
    // What ECharts does with the value of a mark
    const value = 107.078912345678;
    expect(Number(value.toFixed(markLine.precision))).toBe(value);
  });

  it('says what the colours are, where the slope is known', async () => {
    stubPointer(false);
    const { el } = await render();
    const legend = el.querySelector('[aria-label="Colori della pendenza"]');
    expect(legend?.textContent).toContain('≤ 2 %');
    expect(legend?.textContent).toContain('≥ 12 %');
  });

  it('describes the profile for screen readers', async () => {
    stubPointer(false);
    const { el } = await render();
    expect(el.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe(
      'Profilo altimetrico, quota da 200 a 700 m',
    );
  });

  it('selects a stretch by dragging and shows its figures', async () => {
    stubPointer(false);
    const { fixture, host, el } = await render();
    fake.fire('brushEnd', { areas: [{ coordRange: [0.5, 1.0] }] });
    await fixture.whenStable();
    const range = rangeFromAxis(elevationProfile(TRACK)!, 0.5, 1.0);
    expect(host.selections.at(-1)).toEqual(range);
    const stats = selectionStats(TRACK, range);
    const text = el.textContent ?? '';
    expect(text).toContain(formatDistance(stats.distance_m));
    expect(text).toContain(formatDuration(stats.seconds));
    expect(text.replace(/\s+/g, ' ')).toContain(`${formatNumber(stats.gain_m, 'm')} D+`);
    expect(stats.gain_m).toBeGreaterThan(20);
  });

  it('clears the selection with the button and with an empty brush', async () => {
    stubPointer(false);
    const { fixture, host, el } = await render();
    fake.fire('brushEnd', { areas: [{ coordRange: [0.5, 1.0] }] });
    await fixture.whenStable();
    button(el, 'Cancella selezione').click();
    await fixture.whenStable();
    expect(host.selections.at(-1)).toBeNull();
    expect(fake.actions).toContainEqual({ type: 'brush', areas: [] });
    expect(el.textContent).not.toContain('D+');

    fake.fire('brushEnd', { areas: [{ coordRange: [0.2, 0.3] }] });
    fake.fire('brushEnd', { areas: [] });
    await fixture.whenStable();
    expect(host.selections.at(-1)).toBeNull();
  });

  it('reports the hovered point and when the pointer leaves', async () => {
    stubPointer(false);
    const { host } = await render();
    fake.fire('updateAxisPointer', { axesInfo: [{ value: 0 }] });
    expect(host.hovers.at(-1)).toBe(0);
    fake.fire('globalout', {});
    expect(host.hovers.at(-1)).toBeNull();
  });

  it('lets a mouse select right away', async () => {
    stubPointer(false);
    const { el } = await render();
    expect(fake.actions).toContainEqual(
      expect.objectContaining({ type: 'takeGlobalCursor', key: 'brush' }),
    );
    expect([...el.querySelectorAll('button')].map((b) => b.textContent)).not.toContain(
      'Seleziona tratto',
    );
  });

  it.each([false, true])(
    'only shows the profile when nothing is to select (touch: %s)',
    async (touch) => {
      stubPointer(touch);
      const fixture = TestBed.createComponent(Host);
      fixture.componentInstance.selectable.set(false);
      await fixture.whenStable();
      await fixture.whenStable();
      const el = fixture.nativeElement as HTMLElement;
      expect(fake.options).toHaveLength(1);
      expect(fake.actions).toEqual([]);
      expect(el.textContent).not.toContain('Trascina');
      expect(el.querySelector('button')).toBeNull();
    },
  );

  it('turns selection on with a button on touch screens', async () => {
    stubPointer(true);
    const { el } = await render();
    expect(fake.actions).not.toContainEqual(expect.objectContaining({ type: 'takeGlobalCursor' }));
    button(el, 'Seleziona tratto').click();
    expect(fake.actions).toContainEqual(
      expect.objectContaining({ type: 'takeGlobalCursor', key: 'brush' }),
    );
  });

  it('turns selection off again with a second tap, so the page scrolls', async () => {
    stubPointer(true);
    const { fixture, el } = await render();
    button(el, 'Seleziona tratto').click();
    await fixture.whenStable();
    expect(button(el, 'Seleziona tratto').getAttribute('aria-pressed')).toBe('true');
    button(el, 'Seleziona tratto').click();
    await fixture.whenStable();
    expect(fake.actions.at(-1)).toEqual({
      type: 'takeGlobalCursor',
      key: 'brush',
      brushOption: { brushType: false },
    });
    expect(button(el, 'Seleziona tratto').getAttribute('aria-pressed')).toBe('false');
  });

  it('reports each hovered point once, however often the pointer moves on it', async () => {
    stubPointer(false);
    const { host } = await render();
    fake.fire('updateAxisPointer', { axesInfo: [{ value: 0 }] });
    fake.fire('updateAxisPointer', { axesInfo: [{ value: 0.001 }] });
    fake.fire('updateAxisPointer', { axesInfo: [{ value: 5 }] });
    expect(host.hovers).toEqual([0, 500]);
  });

  it('shows the stretch it is given, without reporting it back', async () => {
    stubPointer(false);
    const fixture = TestBed.createComponent(Host);
    const host = fixture.componentInstance;
    const el = fixture.nativeElement as HTMLElement;
    const drawn = () => fake.actions.filter((a) => a['type'] === 'brush').at(-1);
    const area = (from: number, to: number) => ({
      type: 'brush',
      areas: [{ brushType: 'lineX', xAxisIndex: 0, coordRange: [from, to] }],
    });
    host.selected.set({ from: 100, to: 200 });
    await fixture.whenStable();
    await fixture.whenStable();
    expect(drawn()).toEqual(area(1, 2));
    expect(el.textContent).toContain(formatDistance(1000));

    host.selected.set({ from: 150, to: 200 });
    await fixture.whenStable();
    expect(drawn()).toEqual(area(1.5, 2));
    expect(el.textContent).toContain(formatDistance(500));
    expect(host.selections).toEqual([]);
  });

  describe('moving the selected stretch', () => {
    /** The chart is 1084 px wide, 1000 of them for the 9.99 km of the track. */
    async function selected() {
      stubPointer(false);
      const rendered = await render();
      fake.fire('brushEnd', { areas: [{ coordRange: [1, 2] }] });
      await rendered.fixture.whenStable();
      const area = rendered.el.querySelector<HTMLElement>('[data-chart-area]')!;
      area.getBoundingClientRect = () => new DOMRect(100, 0, 1084, 192);
      return rendered;
    }

    function drag(el: HTMLElement, grip: string, by: number): void {
      const target = el.querySelector<HTMLElement>(`[data-grip="${grip}"]`)!;
      target.setPointerCapture = vi.fn();
      const fire = (type: string, clientX: number) =>
        target.dispatchEvent(new PointerEvent(type, { clientX, button: 0, pointerId: 1 }));
      fire('pointerdown', 300);
      fire('pointermove', 300 + by);
      fire('pointerup', 300 + by);
    }

    it.each([
      ['move', 100, { from: 200, to: 300 }],
      ['start', -50, { from: 50, to: 200 }],
      ['end', 50, { from: 100, to: 250 }],
    ])('drags the %s', async (grip, by, expected) => {
      const { fixture, host, el } = await selected();
      const before = host.selections.length;
      drag(el, grip, by);
      await fixture.whenStable();
      expect(host.selections.slice(before)).toEqual([expected]);
      expect(fake.actions).toContainEqual({
        type: 'brush',
        areas: [expect.objectContaining({ brushType: 'lineX', xAxisIndex: 0 })],
      });
    });

    it('keeps the stretch on a click that does not move', async () => {
      const { fixture, host, el } = await selected();
      const before = host.selections.length;
      drag(el, 'move', 0);
      await fixture.whenStable();
      expect(host.selections).toHaveLength(before);
    });

    it('still follows the pointer along the profile', async () => {
      const { host, el } = await selected();
      const grip = el.querySelector<HTMLElement>('[data-grip="move"]')!;
      grip.dispatchEvent(new PointerEvent('pointermove', { clientX: 300, clientY: 50 }));
      expect(fake.actions.at(-1)).toEqual({
        type: 'updateAxisPointer',
        currTrigger: 'mousemove',
        x: 200,
        y: 50,
      });
      grip.dispatchEvent(new PointerEvent('pointerleave'));
      expect(fake.actions.at(-1)).toEqual({ type: 'updateAxisPointer', currTrigger: 'leave' });
      expect(host.hovers.at(-1) ?? null).toBeNull();
    });

    it('has nothing to grab without a stretch', async () => {
      const { fixture, el } = await selected();
      button(el, 'Cancella selezione').click();
      await fixture.whenStable();
      expect(el.querySelector('[data-grip]')).toBeNull();
    });
  });
});
