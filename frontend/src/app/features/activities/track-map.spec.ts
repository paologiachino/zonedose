import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { poi } from '../../../testing/poi';
import { PoiService } from '../poi/poi.service';
import { PoiStore } from '../poi/poi.store';
import { TrackRange } from './elevation';
import { CORAL, NAVY, WHITE } from '../../shared/charts/palette';
import { MapStyleChoice } from '../../shared/map/map-styles';
import {
  around,
  nearestOnTrack,
  TRACK_COLOURS,
  TrackMap,
  TrackMapHandle,
  TrackMapRenderer,
  trackView,
} from './track-map';

const COORDINATES: [number, number][] = [
  [7.68, 45.07],
  [7.69, 45.08],
];

/** A renderer whose result the test decides, and when. */
function fakeRenderer() {
  let resolve!: (handle: TrackMapHandle | null) => void;
  let reject!: (error: Error) => void;
  const result = new Promise<TrackMapHandle | null>((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  const handle = {
    setStyle: vi.fn<TrackMapHandle['setStyle']>(async () => true),
    highlight: vi.fn(),
    position: vi.fn(),
    setMode: vi.fn(),
    segments: vi.fn(),
    places: vi.fn(),
    pois: vi.fn(),
    newPlace: vi.fn(),
    touchTrack: vi.fn(),
    centre: vi.fn(),
    remove: vi.fn(),
  };
  const render = vi.fn<TrackMapRenderer['render']>(() => result);
  return {
    render,
    handle,
    resolve: (value: TrackMapHandle | null) => resolve(value),
    reject: (error: Error) => reject(error),
  };
}

/** Lets the component receive the renderer's result, then render. */
async function settle(fixture: { whenStable(): Promise<unknown> }) {
  await new Promise((r) => setTimeout(r));
  await fixture.whenStable();
}

describe('TrackMap', () => {
  let renderer: ReturnType<typeof fakeRenderer>;

  beforeEach(() => {
    localStorage.clear();
    renderer = fakeRenderer();
    TestBed.configureTestingModule({
      providers: [{ provide: TrackMapRenderer, useValue: { render: renderer.render } }],
    });
  });

  async function create() {
    const fixture = TestBed.createComponent(TrackMap);
    fixture.componentRef.setInput('coordinates', COORDINATES);
    await fixture.whenStable();
    return fixture;
  }

  /** The 3D toggle, if shown. */
  const toggle = (fixture: { nativeElement: HTMLElement }) =>
    fixture.nativeElement.querySelector<HTMLButtonElement>('button[aria-label="Vista 3D"]');

  it('has points of interest only where the page gives them', async () => {
    const fixture = await create();
    renderer.resolve(renderer.handle);
    await settle(fixture);
    expect(fixture.nativeElement.querySelector('app-layers-panel')).toBeNull();
    expect(renderer.handle.pois).not.toHaveBeenCalled();
  });

  it('has no button to add a point of interest where the page does not offer it', async () => {
    const fixture = await create();
    renderer.resolve(renderer.handle);
    await settle(fixture);
    expect(fixture.nativeElement.querySelector('[aria-label="Aggiungi POI"]')).toBeNull();
    expect(renderer.handle.newPlace).not.toHaveBeenCalled();
  });

  it('has one style for every map, and says when it cannot be loaded', async () => {
    localStorage.setItem('zonedose.map-style', 'hiking');
    renderer.handle.setStyle.mockImplementation(async (id) => id !== 'winter');
    const fixture = TestBed.createComponent(TrackMap);
    fixture.componentRef.setInput('coordinates', COORDINATES);
    await fixture.whenStable();
    expect(renderer.render.mock.calls[0][3]).toBe('hiking');
    renderer.resolve(renderer.handle);
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    const button = el.querySelector<HTMLButtonElement>('[aria-label="Stile della mappa"]')!;
    const open = async () => {
      button.click();
      await settle(fixture);
      return [...el.querySelectorAll<HTMLButtonElement>('#map-styles button')];
    };
    const pressed = (await open()).filter((b) => b.getAttribute('aria-pressed') === 'true');
    expect(pressed.map((b) => b.textContent!.trim())).toEqual(['Escursioni']);
    button.click();
    await settle(fixture);

    const choose = async (label: string) => {
      (await open()).find((b) => b.textContent!.trim() === label)!.click();
      await settle(fixture);
      await settle(fixture);
    };
    await choose('Inverno');
    expect(renderer.handle.setStyle).toHaveBeenLastCalledWith('winter');
    expect(el.textContent).toContain('Stile non disponibile');
    // Closed by the choice
    expect(el.querySelector('#map-styles')).toBeNull();

    await choose('Topografica');
    expect(fixture.nativeElement.textContent).not.toContain('Stile non disponibile');
    expect(localStorage.getItem('zonedose.map-style')).toBe('topo');
    expect(TestBed.inject(MapStyleChoice).chosen()).toBe('topo');
  });

  it('frames the map with a hairline border and muted messages', async () => {
    const fixture = await create();
    renderer.resolve(null);
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    const frame = el.firstElementChild;
    expect(frame?.classList).toContain('rounded-2xl');
    expect(frame?.classList).toContain('border-hairline');
    expect(el.querySelector('p')?.classList).toContain('text-muted');
    expect(el.innerHTML).not.toMatch(/slate-|indigo-|gray-/);
  });

  it('shows the toggle only once the map is ready', async () => {
    const fixture = await create();
    expect(toggle(fixture)).toBeNull();
    renderer.resolve(renderer.handle);
    await settle(fixture);
    expect(toggle(fixture)?.textContent?.trim()).toBe('3D');
    expect(toggle(fixture)?.getAttribute('aria-pressed')).toBe('false');
  });

  it('switches between 2D and 3D', async () => {
    const fixture = await create();
    renderer.resolve(renderer.handle);
    await settle(fixture);
    toggle(fixture)!.click();
    await fixture.whenStable();
    expect(renderer.handle.setMode).toHaveBeenLastCalledWith('3d');
    expect(toggle(fixture)?.getAttribute('aria-pressed')).toBe('true');
    toggle(fixture)!.click();
    await fixture.whenStable();
    expect(renderer.handle.setMode).toHaveBeenLastCalledWith('2d');
    expect(renderer.handle.setMode).toHaveBeenCalledTimes(2);
    expect(toggle(fixture)?.getAttribute('aria-pressed')).toBe('false');
  });

  it('hides the toggle without a map', async () => {
    const fixture = await create();
    renderer.resolve(null);
    await settle(fixture);
    expect(toggle(fixture)).toBeNull();
  });

  it('draws the coordinates it is given', async () => {
    const fixture = await create();
    expect(renderer.render).toHaveBeenCalledTimes(1);
    const [element, coordinates] = renderer.render.mock.calls[0];
    expect(element).toBe(fixture.nativeElement.querySelector('[role="img"]'));
    expect(coordinates).toEqual(COORDINATES);
  });

  it('says which point of the track is under the pointer', async () => {
    const fixture = await create();
    const hovers: (number | null)[] = [];
    fixture.componentInstance.hover.subscribe((index) => hovers.push(index));
    const onHover = renderer.render.mock.calls[0][2]!;
    onHover(1);
    onHover(null);
    expect(hovers).toEqual([1, null]);
  });

  it('says when the map cannot be shown', async () => {
    const fixture = await create();
    renderer.resolve(null);
    await settle(fixture);
    expect(fixture.nativeElement.textContent).toContain(
      'Il browser non riesce a mostrare la mappa (WebGL non disponibile).',
    );
  });

  it('says when the map could not be loaded', async () => {
    const fixture = await create();
    renderer.reject(new Error('chunk failed'));
    await settle(fixture);
    const text = fixture.nativeElement.textContent;
    expect(text).toContain('Non è stato possibile caricare la mappa.');
    expect(text).not.toContain('WebGL');
  });

  it('hands the segments over, and takes them away', async () => {
    const fixture = await create();
    renderer.resolve(renderer.handle);
    await settle(fixture);
    expect(renderer.handle.segments).not.toHaveBeenCalled();
    const climb = { name: 'Climb', coordinates: [] };
    fixture.componentRef.setInput('segments', [climb]);
    await settle(fixture);
    expect(renderer.handle.segments).toHaveBeenLastCalledWith([climb]);
    fixture.componentRef.setInput('segments', []);
    await settle(fixture);
    expect(renderer.handle.segments).toHaveBeenLastCalledWith([]);
  });

  it('hands the places over, and closes the open one with Esc', async () => {
    const fixture = await create();
    const map = () => fixture.nativeElement.querySelector('[aria-label="Mappa del percorso"]');
    renderer.resolve(renderer.handle);
    await settle(fixture);
    expect(renderer.handle.places).not.toHaveBeenCalled();
    expect(map().getAttribute('role')).toBe('img');

    const place = { id: 9, label: 'Synthetic place', at: [7.7, 45.1] as const };
    fixture.componentRef.setInput('places', [place]);
    await settle(fixture);
    expect(map().getAttribute('role')).toBe('region');
    renderer.handle.places.mock.lastCall![0].pick(9);
    await settle(fixture);
    expect(renderer.handle.places.mock.lastCall![0]).toMatchObject({ places: [place], open: 9 });

    map().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settle(fixture);
    expect(renderer.handle.places.mock.lastCall![0].open).toBeNull();
  });

  it('removes the map when destroyed', async () => {
    const fixture = await create();
    renderer.resolve(renderer.handle);
    await settle(fixture);
    fixture.destroy();
    expect(renderer.handle.remove).toHaveBeenCalledTimes(1);
  });

  it('removes a map that arrives after the component is destroyed', async () => {
    const fixture = await create();
    fixture.destroy();
    renderer.resolve(renderer.handle);
    await new Promise((r) => setTimeout(r));
    expect(renderer.handle.remove).toHaveBeenCalledTimes(1);
  });
});

describe('nearestOnTrack', () => {
  /** East for ten points, about 79 m apart, then back along the same road, 2 m to the north. */
  const out = Array.from({ length: 10 }, (_, i): [number, number] => [7.68 + i * 0.001, 45.07]);
  const back = out.map(([lon, lat]): [number, number] => [lon, lat + 0.00002]).reverse();

  it('finds the nearest point', () => {
    expect(nearestOnTrack(out, [7.6832, 45.0701], 5, null)).toBe(3);
    expect(nearestOnTrack([], [7.68, 45.07], 5, null)).toBeNull();
  });

  it('measures a degree of longitude shorter than one of latitude', () => {
    // 0.0012° east is 94 m here, 0.001° north is 111 m
    const points: [number, number][] = [
      [7.6812, 45.07],
      [7.68, 45.071],
    ];
    expect(nearestOnTrack(points, [7.68, 45.07], 5, null)).toBe(0);
  });

  it('stays on the same passage where the track comes back along the same road', () => {
    const track = [...out, ...back];
    const near: [number, number] = [7.683, 45.07001];
    // The first passage, unless the pointer was already following the second
    expect(nearestOnTrack(track, near, 15, null)).toBe(3);
    expect(nearestOnTrack(track, near, 15, 4)).toBe(3);
    expect(nearestOnTrack(track, near, 15, 15)).toBe(16);
  });
});

describe('trackView', () => {
  it('fits the extent of the track', () => {
    expect(
      trackView([
        [7.7, 45.0],
        [7.6, 45.1],
        [7.65, 45.05],
      ]),
    ).toEqual({
      bounds: [
        [7.6, 45.0],
        [7.7, 45.1],
      ],
    });
  });

  it('centres on a track of one point', () => {
    expect(
      trackView([
        [7.68, 45.07],
        [7.68, 45.07],
      ]),
    ).toEqual({ center: [7.68, 45.07] });
  });
});

@Component({
  imports: [TrackMap],
  template: `
    @if (shown()) {
      <app-track-map [coordinates]="coordinates" [highlight]="range()" [position]="index()" />
    }
  `,
})
class Host {
  readonly shown = signal(true);
  readonly coordinates: [number, number][] = [
    [7.68, 45.07],
    [7.681, 45.07],
    [7.682, 45.07],
    [7.683, 45.07],
    [7.684, 45.07],
    [7.685, 45.07],
  ];
  readonly range = signal<TrackRange | null>(null);
  readonly index = signal<number | null>(null);
}

/** Records what the map would draw; the map is ready when the test says so. */
class FakeMap {
  readonly highlights: (TrackRange | null)[] = [];
  readonly positions: (number | null)[] = [];
  readonly centred: (readonly [number, number])[] = [];
  removed = false;
  ready!: () => void;

  async render(): Promise<TrackMapHandle> {
    await new Promise<void>((resolve) => (this.ready = resolve));
    return {
      setStyle: async () => true,
      highlight: (range) => this.highlights.push(range),
      position: (index) => this.positions.push(index),
      setMode: () => undefined,
      pois: () => undefined,
      newPlace: () => undefined,
      touchTrack: () => undefined,
      centre: (at) => this.centred.push(at),
      segments: () => undefined,
      places: () => undefined,
      remove: () => (this.removed = true),
    };
  }
}

describe('TrackMap stretch and position', () => {
  let map: FakeMap;

  beforeEach(() => {
    map = new FakeMap();
    TestBed.configureTestingModule({ providers: [{ provide: TrackMapRenderer, useValue: map }] });
  });

  async function render() {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    return { fixture, host: fixture.componentInstance };
  }

  async function mapReady(fixture: { whenStable(): Promise<unknown> }): Promise<void> {
    map.ready();
    await fixture.whenStable();
    // the render promise resolves after the component's await
    await new Promise((resolve) => setTimeout(resolve));
  }

  it('draws a highlight given before the map was ready', async () => {
    const { fixture, host } = await render();
    host.range.set({ from: 2, to: 5 });
    await fixture.whenStable();
    await mapReady(fixture);
    expect(map.highlights.at(-1)).toEqual({ from: 2, to: 5 });
  });

  it('follows the highlight and the position, and clears them', async () => {
    const { fixture, host } = await render();
    await mapReady(fixture);
    host.range.set({ from: 1, to: 3 });
    host.index.set(2);
    await fixture.whenStable();
    expect(map.highlights.at(-1)).toEqual({ from: 1, to: 3 });
    expect(map.positions.at(-1)).toBe(2);

    host.range.set(null);
    host.index.set(null);
    await fixture.whenStable();
    expect(map.highlights.at(-1)).toBeNull();
    expect(map.positions.at(-1)).toBeNull();
  });

  it('goes to the home of the person, on a page that has their places', async () => {
    const mine = async () => [poi({ kind: 'home', lon: 7.4, lat: 45.6 })];
    TestBed.configureTestingModule({
      providers: [PoiStore, { provide: PoiService, useValue: { mine } }],
    });
    const { fixture } = await render();
    await mapReady(fixture);
    await settle(fixture);
    const el = fixture.nativeElement as HTMLElement;
    el.querySelector<HTMLButtonElement>('button[aria-label="Vai a Casa"]')!.click();
    expect(map.centred).toEqual([[7.4, 45.6]]);
  });

  it('removes the map when destroyed', async () => {
    const { fixture, host } = await render();
    await mapReady(fixture);
    host.shown.set(false);
    await fixture.whenStable();
    expect(map.removed).toBe(true);
  });
});

describe('TRACK_COLOURS', () => {
  it('draws the route coral, the chosen stretch navy, the start white with a navy ring', () => {
    expect(TRACK_COLOURS).toEqual({
      route: CORAL,
      stretch: NAVY,
      start: { fill: WHITE, ring: NAVY },
      finish: { fill: NAVY, ring: WHITE },
    });
  });
});

describe('around', () => {
  const air = { top: 52, right: 60, bottom: 16, left: 16 };

  it('adds what covers the map to the air at its edges', () => {
    const covered = { top: 0, right: 0, bottom: 240, left: 360 };
    expect(around({ width: 1280, height: 740 }, air, covered)).toEqual({
      top: 52,
      right: 60,
      bottom: 256,
      left: 376,
    });
  });

  it('leaves some room for the track also on a phone on its side', () => {
    const { top, bottom } = around({ width: 812, height: 300 }, air, {
      top: 0,
      right: 0,
      bottom: 260,
      left: 360,
    });
    expect(top + bottom).toBeCloseTo(240);
  });
});
