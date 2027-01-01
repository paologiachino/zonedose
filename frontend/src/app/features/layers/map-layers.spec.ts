import { Component, inject, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import {
  measured,
  placeConditions,
  routeConditions,
  weatherStations,
} from '../../../testing/routes';
import { segment } from '../../../testing/segments';
import { settle } from '../../../testing/settle';
import { fakeWebcams, webcam } from '../../../testing/webcams';
import { ConditionsStore } from '../routes/conditions.store';
import { LinePlace, RoutesService } from '../routes/routes.service';
import { SegmentsService } from '../segments/segments.service';
import { Layer, LAYERS_CHOICE, linePlaces, MapLayers } from './map-layers';

const START: LinePlace = { lon: 7.3, lat: 45.7, altitude_m: 600, from_start_m: 0 };
const FINISH: LinePlace = { lon: 7.4, lat: 45.8, altitude_m: 900, from_start_m: 9000 };

/** What the page has on at first. */
let first: Layer[];

@Component({
  template: '',
  providers: [
    ConditionsStore,
    MapLayers,
    { provide: LAYERS_CHOICE, useFactory: () => ({ key: 'test.layers', on: first }) },
  ],
})
class Host {
  readonly layers = inject(MapLayers);
  readonly line = signal<LinePlace[] | null>(null);
  constructor() {
    this.layers.follow(this.line);
  }
}

describe('MapLayers', () => {
  const list = vi.fn();
  const lineConditions = vi.fn();
  const stations = vi.fn();
  const webcams = vi.fn();
  let fixture: ComponentFixture<Host>;
  const none = placeConditions();
  const temperature = { ...measured(), value: 4, measured_at: new Date().toISOString() };
  const answer = routeConditions([{ ...none, current: { ...none.current, temperature } }]);

  beforeEach(() => {
    localStorage.clear();
    first = ['segments'];
    list
      .mockReset()
      .mockResolvedValue([
        segment({ name: 'Climb' }),
        segment({ id: 8, name: 'Other climb' }),
        segment({ id: 9, name: 'Trail', sport: 'hiking' }),
      ]);
    lineConditions.mockReset().mockResolvedValue(answer);
    stations.mockReset().mockResolvedValue(weatherStations({}));
    webcams.mockReset().mockResolvedValue([webcam()]);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    TestBed.configureTestingModule({
      providers: [
        fakeWebcams(webcams),
        { provide: SegmentsService, useValue: { list } },
        { provide: RoutesService, useValue: { lineConditions, stations } },
      ],
    });
  });
  afterEach(() => vi.restoreAllMocks());

  async function open(): Promise<Host> {
    fixture = TestBed.createComponent(Host);
    await settle(fixture);
    return fixture.componentInstance;
  }
  const names = (host: Host) => host.layers.segments().map((s) => s.name);

  it('has the segments of a sport that has them, but the one of the page', async () => {
    const host = await open();
    expect(host.layers.offered().map((l) => l.id)).toEqual(['weather', 'webcams']);
    expect(list).not.toHaveBeenCalled();
    host.layers.sport.set('cycling');
    await settle(fixture);
    expect(host.layers.offered()).toMatchObject([
      { id: 'segments', on: true },
      { id: 'weather', on: false },
      { id: 'webcams', on: false },
    ]);
    expect(names(host)).toEqual(['Climb', 'Other climb']);
    host.layers.except.set(8);
    expect(names(host)).toEqual(['Climb']);
    host.layers.sport.set('cross_country_skiing');
    expect(host.layers.notes().map((n) => n.text)).toEqual([
      'Non hai segmenti di questo sport da mostrare.',
    ]);
    expect(list).toHaveBeenCalledTimes(1);
  });

  it('keeps the choice in the browser', async () => {
    const host = await open();
    host.layers.sport.set('cycling');
    host.layers.toggle('segments');
    await settle(fixture);
    expect(names(host)).toEqual([]);
    expect(list).not.toHaveBeenCalled();
    const again = await open();
    again.layers.sport.set('cycling');
    expect(again.layers.offered()[0].on).toBe(false);
  });

  it('asks for the segments again after a failure', async () => {
    list.mockRejectedValueOnce(new Error('down'));
    const host = await open();
    host.layers.sport.set('cycling');
    await settle(fixture);
    expect(host.layers.notes()).toMatchObject([{ layer: 'segments', retry: true }]);
    host.layers.retry('segments');
    await settle(fixture);
    expect(host.layers.notes()).toEqual([]);
    expect(names(host)).toHaveLength(2);
  });

  it('has every weather station while they are on, also without a line', async () => {
    const host = await open();
    expect(stations).not.toHaveBeenCalled();
    host.layers.toggle('weather');
    await settle(fixture);
    expect(host.layers.stations()).toEqual([
      {
        kind: 'station',
        id: 5,
        label: 'Stazione meteo: Far station',
        at: [7.6, 45.9],
        near: false,
      },
    ]);
    expect(host.layers.notes()).toEqual([]);
    expect(lineConditions).not.toHaveBeenCalled();
    host.layers.toggle('weather');
    await settle(fixture);
    expect(host.layers.stations()).toEqual([]);
    expect(stations).toHaveBeenCalledTimes(1);
  });

  it('asks for the weather of a line only while it is on', async () => {
    const host = await open();
    host.line.set([START, FINISH]);
    await settle(fixture);
    expect(lineConditions).not.toHaveBeenCalled();

    host.layers.toggle('weather');
    await settle(fixture);
    expect(lineConditions).toHaveBeenLastCalledWith([START, FINISH]);
    // No numbers: nothing in the page to match them with
    expect(host.layers.stations()).toEqual([
      {
        kind: 'station',
        id: 1,
        label: 'Stazione meteo: Synthetic station',
        at: [7.27, 45.51],
        near: true,
      },
      {
        kind: 'station',
        id: 5,
        label: 'Stazione meteo: Far station',
        at: [7.6, 45.9],
        near: false,
      },
    ]);

    // The same places: nothing to ask again
    host.line.set([{ ...START }, { ...FINISH }]);
    await settle(fixture);
    expect(lineConditions).toHaveBeenCalledTimes(1);
    host.line.set([START, { ...FINISH, from_start_m: 9500 }]);
    await settle(fixture);
    expect(lineConditions).toHaveBeenCalledTimes(2);

    host.line.set(null);
    await settle(fixture);
    expect(host.layers.stations().map((s) => s.id)).toEqual([5]);
    expect(host.layers.notes()).toEqual([]);
  });

  it('keeps the stations on the map while a new line is asked about', async () => {
    const host = await open();
    host.layers.toggle('weather');
    host.line.set([START, FINISH]);
    await settle(fixture);
    lineConditions.mockReturnValueOnce(new Promise(() => undefined));
    host.line.set([START, { ...FINISH, lon: 7.5 }]);
    await settle(fixture);
    expect(host.layers.stations()).toHaveLength(2);
  });

  it('says when there is no weather', async () => {
    stations.mockResolvedValue(null);
    const host = await open();
    host.layers.toggle('weather');
    await settle(fixture);
    expect(host.layers.notes()).toEqual([
      { layer: 'weather', text: 'Il meteo non è disponibile.', retry: false },
    ]);
  });

  it('asks again for the stations that did not come', async () => {
    stations.mockRejectedValue(new Error('down'));
    const host = await open();
    host.layers.toggle('weather');
    await settle(fixture);
    expect(host.layers.notes()).toMatchObject([{ text: 'Il meteo non risponde.', retry: true }]);
    // Those near the line are there all the same
    host.line.set([START, FINISH]);
    await settle(fixture);
    expect(host.layers.stations().map((s) => s.id)).toEqual([1]);
    expect(host.layers.notes()[0].text).toBe('Le altre stazioni meteo non sono arrivate.');

    stations.mockResolvedValue(weatherStations({}));
    host.layers.retry('weather');
    await settle(fixture);
    expect(host.layers.notes()).toEqual([]);
    expect(host.layers.stations().map((s) => s.id)).toEqual([1, 5]);
    expect(lineConditions).toHaveBeenCalledTimes(1);
  });

  it('has the webcams while they are on, asked for once for every map', async () => {
    const host = await open();
    expect(webcams).not.toHaveBeenCalled();
    host.layers.toggle('webcams');
    await settle(fixture);
    expect(host.layers.places()).toEqual([
      {
        kind: 'webcam',
        id: 'photo',
        label: 'Webcam: Synthetic village',
        at: [7.32, 45.61],
        near: false,
      },
    ]);
    expect(host.layers.webcam('photo')?.name).toBe('Synthetic village');
    expect(host.layers.webcam(5)).toBeNull();
    expect(host.layers.webcam(null)).toBeNull();
    expect(host.layers.notes()).toEqual([]);

    const again = await open();
    expect(again.layers.places()).toHaveLength(1);
    again.layers.toggle('webcams');
    await settle(fixture);
    expect(again.layers.places()).toEqual([]);
    expect(again.layers.webcam('photo')).toBeNull();
    expect(webcams).toHaveBeenCalledTimes(1);
  });

  it('starts a layer the person has never seen as the page wants', async () => {
    first = ['segments', 'webcams'];
    const on = (host: Host) =>
      host.layers
        .offered()
        .filter((l) => l.on)
        .map((l) => l.id);
    // As it was kept before there were webcams
    localStorage.setItem('test.layers', '["weather"]');
    let host = await open();
    host.layers.sport.set('cycling');
    expect(on(host)).toEqual(['weather', 'webcams']);

    host.layers.toggle('webcams');
    host = await open();
    host.layers.sport.set('cycling');
    expect(on(host)).toEqual(['weather']);
  });

  it.each(['"text"', '7', '{"webcams":"yes"}', '{'])(
    'starts as the page wants from %s',
    async (kept) => {
      localStorage.setItem('test.layers', kept);
      const host = await open();
      host.layers.sport.set('cycling');
      expect(host.layers.offered().map((l) => l.on)).toEqual([true, false, false]);
    },
  );

  it('says why there are no webcams, and asks again', async () => {
    webcams.mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce(null);
    const host = await open();
    host.layers.toggle('webcams');
    await settle(fixture);
    expect(host.layers.notes()).toEqual([
      { layer: 'webcams', text: 'Le webcam non sono arrivate.', retry: true },
    ]);
    host.layers.retry('webcams');
    await settle(fixture);
    expect(host.layers.notes()).toEqual([
      { layer: 'webcams', text: 'Le webcam non sono disponibili.', retry: false },
    ]);
  });
});

describe('linePlaces', () => {
  const line = (altitude_m: (number | null)[]) => ({
    coordinates: altitude_m.map((_, i): [number, number] => [7 + i / 10, 45]),
    altitude_m,
    distance_m: altitude_m.map((_, i) => i * 1000),
  });
  const at = (altitudes: (number | null)[]) =>
    linePlaces(line(altitudes))?.map((p) => p.from_start_m);

  it('has the start, the highest point and the finish, each once', () => {
    expect(at([600, 700, 900, 650])).toEqual([0, 2000, 3000]);
    expect(at([600, 700, 900])).toEqual([0, 2000]);
    expect(at([900, 700, 600])).toEqual([0, 2000]);
    expect(at([null, null, 700, null])).toEqual([0, 2000, 3000]);
    expect(at([null, null, null])).toEqual([0, 2000]);
    expect(at([600])).toBeUndefined();
  });
});
