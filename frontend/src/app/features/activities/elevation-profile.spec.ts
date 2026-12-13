import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ChartRenderer } from '../../shared/charts/chart-renderer';
import { FakeChartRenderer } from '../../shared/charts/fake-chart-renderer';
import { GarminTrack } from '../garmin/garmin.service';
import { elevationProfile, rangeFromAxis, selectionStats, TrackRange } from './elevation';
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
    (selection)="selections.push($event)"
    (hover)="hovers.push($event)"
  />`,
})
class Host {
  readonly track = TRACK;
  readonly selectable = signal(true);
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
    expect(text).toMatch(new RegExp(`D\\+\\s+${formatNumber(stats.gain_m, 'm')}`));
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
});
