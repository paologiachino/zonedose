import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter, Router } from '@angular/router';

import { fakeAttachments } from '../../../testing/attachments';
import {
  measured,
  placeConditions,
  plannedRoute,
  plannedRouteDetail,
  routeConditions,
  routeSegment,
  weatherStations,
} from '../../../testing/routes';
import { noPoi, poi } from '../../../testing/poi';
import { segment } from '../../../testing/segments';
import { settle } from '../../../testing/settle';
import { chooseSport } from '../../../testing/sport';
import { fakeWebcams } from '../../../testing/webcams';
import { Confirm } from '../../core/confirm';
import { ChartRenderer } from '../../shared/charts/chart-renderer';
import { FakeChartRenderer } from '../../shared/charts/fake-chart-renderer';
import { ElevationProfileView } from '../activities/elevation-profile';
import type { TrackRange } from '../activities/elevation';
import { MapPlaces, TrackMapHandle, TrackMapRenderer } from '../activities/track-map';
import type { MapSegment } from '../layers/map-signs';
import type { MapPoi } from '../poi/poi.store';
import { RouteDetailPage } from './route-detail';
import { PlannedRouteDetail, RoutesService } from './routes.service';

const REFUSED = (status: number) => ({ status, statusText: 'Refused' });
const FIRST = routeSegment({ id: 7, name: 'First climb', from_m: 1040, from: 0, to: 1 });
const SECOND = routeSegment({
  id: 8,
  name: 'Second flat',
  passes: 0,
  best_s: null,
  average_grade: null,
  from_m: 2500,
  from: 1,
  to: 2,
});

describe('RouteDetailPage', () => {
  let backend: HttpTestingController;
  let fixture: ComponentFixture<RouteDetailPage>;
  let confirmed: boolean;
  let maps: number;
  /** What the map was last asked to show. */
  let highlighted: TrackRange | null;
  let marked: number | null;
  let striped: Parameters<TrackMapRenderer['render']>[5];
  let segmentsOnMap: readonly MapSegment[];
  let stations: MapPlaces | null;
  let hoverMap: (index: number | null) => void;
  let onMap: readonly MapPoi[];
  let pick: (key: string) => void;

  beforeEach(() => {
    localStorage.clear();
    onMap = [];
    confirmed = true;
    maps = 0;
    highlighted = null;
    marked = null;
    stations = null;
    segmentsOnMap = [];
    const renderer: Pick<TrackMapRenderer, 'render'> = {
      render: async (_el, _line, onHover, _style, onPick, back): Promise<TrackMapHandle> => {
        striped = back;
        maps++;
        hoverMap = onHover!;
        pick = onPick!;
        return {
          setStyle: async () => true,
          highlight: (range) => (highlighted = range),
          position: (index) => (marked = index),
          setMode: () => undefined,
          segments: (shown) => (segmentsOnMap = shown),
          places: (shown) => (stations = shown),
          pois: (pois) => (onMap = pois),
          newPlace: () => undefined,
          touchTrack: () => undefined,
          centre: () => undefined,
          remove: () => undefined,
        };
      },
    };
    TestBed.configureTestingModule({
      providers: [
        fakeWebcams(),
        fakeAttachments(),
        provideRouter([{ path: '**', children: [] }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Confirm, useValue: { ask: () => confirmed } },
        { provide: ChartRenderer, useValue: new FakeChartRenderer() },
        { provide: TrackMapRenderer, useValue: renderer },
      ],
    });
    backend = TestBed.inject(HttpTestingController);
    vi.spyOn(TestBed.inject(RoutesService), 'planner').mockResolvedValue(true);
    fixture = TestBed.createComponent(RouteDetailPage);
  });

  /** Every weather station is asked for while they are on: here there are none. */
  const noStations = () =>
    backend
      .match('/api/routes/stations')
      .filter((request) => !request.cancelled)
      .forEach((request) => request.flush(null, { status: 204, statusText: 'No Content' }));

  afterEach(() => {
    noStations();
    noPoi(backend);
    backend.verify();
  });

  const el = () => fixture.nativeElement as HTMLElement;
  const text = (node: Element | null = el()) =>
    node?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const rows = () => [...el().querySelectorAll<HTMLElement>('ol[aria-label="Segmenti"] > li')];
  const button = (label: string, within: Element = el()) =>
    [...within.querySelectorAll('button')].find(
      (b) => text(b) === label || b.getAttribute('aria-label') === label,
    )!;
  const profile = () =>
    fixture.debugElement.query(By.directive(ElevationProfileView))
      ?.componentInstance as ElevationProfileView;

  /** The weather is asked for once the route is there; here there is none. */
  const weather = (id: number) =>
    backend
      .expectOne(`/api/routes/${id}/conditions`)
      .flush(null, { status: 204, statusText: 'No Content' });

  async function open(changes: Partial<PlannedRouteDetail> = {}): Promise<void> {
    const route = plannedRouteDetail({ segments: [FIRST, SECOND], ...changes });
    fixture.componentRef.setInput('id', String(route.id));
    await settle(fixture);
    backend.expectOne(`/api/routes/${route.id}`).flush(route);
    await settle(fixture);
    weather(route.id);
    await settle(fixture);
  }

  async function press(label: string, within?: Element): Promise<void> {
    button(label, within).click();
    await settle(fixture);
  }

  it('shows the figures, the map and the profile', async () => {
    await open();
    expect(text(el().querySelector('h1'))).toBe('Synthetic tour');
    const figures = text(el().querySelector('dl'));
    expect(figures).toContain('4,45 km');
    expect(figures).toContain('50 m');
    expect(figures).toContain('20 m');
    expect(text()).toContain('Ciclismo');
    expect(maps).toBe(1);
    expect(el().querySelector('[aria-label^="Profilo altimetrico, quota"]')).toBeTruthy();
  });

  it('opens the planner with a similar tour', async () => {
    await open();
    const link = [...el().querySelectorAll('a')].find((a) => text(a) === 'Pianifica tour simile');
    expect(link?.getAttribute('href')).toMatch(/^\/routes\/new\?route=\d+$/);
  });

  it('has stripes where the route comes back over the same way, and says what they are', async () => {
    const [a, b, c]: [number, number][] = [
      [7.3, 45.7],
      [7.31, 45.7],
      [7.32, 45.7],
    ];
    await open({ coordinates: [a, b, c, b, a], altitude_m: [1, 2, 3, 2, 1] });
    expect(striped).toEqual([[c, b, a]]);
    expect(text()).toContain('A strisce la via del ritorno.');
  });

  it('has stripes on the detours of the way back too', async () => {
    const [a, b, detour]: [number, number][] = [
      [7.3, 45.7],
      [7.31, 45.7],
      [7.305, 45.72],
    ];
    const point = ([lon, lat]: [number, number], at: number, back?: boolean) => ({
      lon,
      lat,
      straight: false,
      at,
      ...(back && { back }),
    });
    await open({
      coordinates: [a, b, detour, a],
      altitude_m: [1, 2, 3, 1],
      drawing: [point(a, 0), point(b, 1), point(detour, 2, true), point(a, 3, true)],
    });
    expect(striped).toEqual([[b, detour, a]]);
    expect(text()).toContain('A strisce la via del ritorno.');
  });

  it('has no stripes on a way gone once', async () => {
    await open();
    expect(striped).toEqual([]);
    expect(text()).not.toContain('A strisce');
  });

  it('shows the points of interest only once asked, with the card of the one touched', async () => {
    await open();
    expect(onMap).toEqual([]);
    el().querySelector<HTMLButtonElement>('[aria-label="Cosa mostra la mappa"]')!.click();
    await settle(fixture);
    el().querySelectorAll<HTMLInputElement>('#layers-panel input')[1].click();
    backend.expectOne('/api/poi').flush([poi()]);
    await settle(fixture);
    expect(onMap.map((p) => p.name)).toEqual(['Synthetic picnic place']);
    pick('mine:1');
    await settle(fixture);
    const card = el().querySelector('app-poi-card');
    expect(text(card)).toContain('Destinazione · 1200 m');
    // There is no route to draw here
    expect(text(card)).not.toContain('Passa di qui');
    pick('mine:99');
    await settle(fixture);
    expect(text(el().querySelector('app-poi-card'))).toContain('Synthetic picnic place');
  });

  it('has the GPX to download, whether imported or drawn', async () => {
    const drawing = [
      { lon: 7.3, lat: 45.7, straight: false, at: 0 },
      { lon: 7.4, lat: 45.7, straight: false, at: 2 },
    ];
    for (const route of [
      { id: 3, drawing: null },
      { id: 4, drawing },
    ]) {
      await open(route);
      const link = [...el().querySelectorAll('a')].find((a) => text(a) === 'Scarica GPX')!;
      expect(link.getAttribute('href')).toBe(`/api/routes/${route.id}/gpx`);
      expect(link.hasAttribute('download')).toBe(true);
      // Of a file there are no points to move
      expect(el().querySelector(`a[href="/routes/${route.id}/edit"]`) !== null).toBe(
        route.drawing !== null,
      );
    }
  });

  it('lists the segments in the order met, with where they start and a link', async () => {
    await open();
    expect(rows()).toHaveLength(2);
    const [first, second] = rows();
    expect(first.querySelector('a')?.getAttribute('href')).toBe('/segments/7');
    const words = text(first);
    expect(words).toContain('First climb');
    expect(words).toContain('km 1,0');
    expect(words).toContain('1,10 km');
    expect(words).toContain('4,5%');
    expect(words).toContain('2 passaggi');
    expect(words).toContain('5:02');
    expect(text(second)).toContain('Nessun passaggio');
    expect(text(second)).toContain('km 2,5');
    expect(text(second)).not.toContain('—');
  });

  it('shows one segment at a time on the map and the profile', async () => {
    await open();
    const show = (row: number) => button('Mostra sul percorso', rows()[row]);
    show(0).click();
    await settle(fixture);
    expect(highlighted).toEqual({ from: 0, to: 1 });
    expect(profile().selected()).toEqual({ from: 0, to: 1 });
    expect(show(0).getAttribute('aria-pressed')).toBe('true');

    show(1).click();
    await settle(fixture);
    expect(highlighted).toEqual({ from: 1, to: 2 });
    expect(show(0).getAttribute('aria-pressed')).toBe('false');
    // A planned line has no times: nothing to say about the stretch but what the list says
    expect(text()).not.toContain('Tempo');
    expect(button('Ripristina')).toBeUndefined();

    show(1).click();
    await settle(fixture);
    expect(highlighted).toBeNull();
    expect(profile().selected()).toBeNull();
  });

  it('tells apart a segment covered twice', async () => {
    await open({ segments: [FIRST, { ...FIRST, from_m: 3000, to_m: 4100, from: 1, to: 2 }] });
    await press('Mostra sul percorso', rows()[1]);
    expect(highlighted).toEqual({ from: 1, to: 2 });
    const pressed = rows().map((r) => r.querySelector('button')?.getAttribute('aria-pressed'));
    expect(pressed).toEqual(['false', 'true']);
  });

  it('marks on the map the point under the pointer, from the map or the profile', async () => {
    await open();
    hoverMap(2);
    await settle(fixture);
    expect(marked).toBe(2);
    expect(profile().pointer()).toBe(2);
    hoverMap(null);
    profile().hover.emit(1);
    await settle(fixture);
    expect(marked).toBe(1);
  });

  it('draws the segments of its sport once asked, and has none for an e-bike', async () => {
    await open();
    backend.expectNone('/api/garmin/segments');
    await press('Cosa mostra la mappa');
    const names = () => [...el().querySelectorAll('#layers-panel label')].map((l) => text(l));
    expect(names()).toContain('I miei segmenti');
    [...el().querySelectorAll('#layers-panel label')]
      .find((l) => text(l) === 'I miei segmenti')!
      .querySelector('input')!
      .click();
    await settle(fixture);
    backend
      .expectOne('/api/garmin/segments')
      .flush([segment({ name: 'Climb' }), segment({ id: 8, name: 'Trail', sport: 'hiking' })]);
    await settle(fixture);
    expect(segmentsOnMap.map((s) => s.name)).toEqual(['Climb']);

    await open({ id: 4, type: 'e_bike_fitness', segments: [] });
    await press('Cosa mostra la mappa');
    expect(names()).not.toContain('I miei segmenti');
  });

  it('has the weather between the line and the segments', async () => {
    fixture.componentRef.setInput('id', '3');
    await settle(fixture);
    backend.expectNone('/api/routes/3/conditions');
    backend.expectOne('/api/routes/3').flush(plannedRouteDetail());
    await settle(fixture);
    // The page does not wait for it
    expect(rows()).toHaveLength(1);
    backend.expectOne('/api/routes/3/conditions').flush(null, REFUSED(503));
    await settle(fixture);
    expect([...el().querySelectorAll('h2')].map((h) => text(h))).toEqual([
      'Tracciato',
      'Condizioni misurate vicino al percorso',
      'I tuoi segmenti sul percorso',
    ]);
    expect(rows()).toHaveLength(1);
  });

  it('says why there are no segments', async () => {
    await open({ segments: [] });
    expect(text()).toContain('Nessuno dei tuoi segmenti è su questo percorso.');
    await open({ id: 4, sport: 'other', segments: [] });
    expect(text()).toContain('Per questo sport non ci sono segmenti.');
  });

  it('shows the map alone without altitudes', async () => {
    await open({ altitude_m: [null, null, null], gain_m: null, loss_m: null });
    expect(maps).toBe(1);
    expect(el().querySelector('figure')).toBeNull();
    expect(text(el().querySelector('dl'))).not.toContain('Dislivello');
  });

  it('changes the name without reading the route again', async () => {
    await open();
    await press('Modifica');
    const name = el().querySelector<HTMLInputElement>('form input')!;
    expect(name.value).toBe('Synthetic tour');
    name.value = ' Domenica ';
    name.dispatchEvent(new Event('input'));
    await press('Salva');
    const req = backend.expectOne({ method: 'PATCH', url: '/api/routes/3' });
    expect(req.request.body).toEqual({ name: 'Domenica' });
    req.flush(plannedRoute({ name: 'Domenica' }));
    await settle(fixture);
    expect(text(el().querySelector('h1'))).toBe('Domenica');
    expect(el().querySelector('form')).toBeNull();
    expect(rows()).toHaveLength(2);
    expect(maps).toBe(1);
  });

  it('reads the route again after a change of sport: its segments are others', async () => {
    await open();
    await press('Modifica');
    await chooseSport(fixture, el(), 'Altro');
    await press('Salva');
    const req = backend.expectOne({ method: 'PATCH', url: '/api/routes/3' });
    expect(req.request.body).toEqual({ sport: 'other' });
    req.flush(plannedRoute({ sport: 'other' }));
    await settle(fixture);
    backend.expectOne('/api/routes/3').flush(plannedRouteDetail({ sport: 'other', segments: [] }));
    await settle(fixture);
    weather(3);
    await settle(fixture);
    expect(text()).toContain('Per questo sport non ci sono segmenti.');
    expect(button('Modifica').disabled).toBe(false);
  });

  it('says why a route by e-bike has no segments', async () => {
    await open({ type: 'e_bike_fitness', segments: [] });
    expect(text()).toContain('E-bike');
    expect(text()).toContain('Le uscite in e-bike non contano per i segmenti.');
    expect(text()).not.toContain('Nessuno dei tuoi segmenti');
  });

  it.each([
    [null, ['Bici da strada'], { type: 'road_biking' }],
    ['road_biking', ['Gravel'], { type: 'gravel_cycling' }],
    ['road_biking', ['Ciclismo'], { type: '' }],
    ['road_biking', ['Altro'], { sport: 'other' }],
    ['road_biking', ['Trail'], { sport: 'other', type: 'trail_running' }],
    // There and back, the type is lost: it is said again, or taken away
    ['road_biking', ['Altro', 'Ciclismo'], { type: '' }],
  ])('changes the type from %s with %j', async (type, choices, body) => {
    await open({ type });
    await press('Modifica');
    for (const choice of choices) {
      await chooseSport(fixture, el(), choice);
    }
    await press('Salva');
    const req = backend.expectOne({ method: 'PATCH', url: '/api/routes/3' });
    expect(req.request.body).toEqual(body);
    req.flush(plannedRoute());
    await settle(fixture);
    // Read again: an e-bike has no segments, another bike has them
    backend.expectOne('/api/routes/3').flush(plannedRouteDetail({ type: 'gravel_cycling' }));
    await settle(fixture);
    weather(3);
    await settle(fixture);
    expect(text()).toContain('Gravel');
    expect(el().querySelector('form')).toBeNull();
  });

  it('sends nothing when nothing changed, and no empty name', async () => {
    await open();
    await press('Modifica');
    await press('Salva');
    expect(el().querySelector('form')).toBeNull();

    await press('Modifica');
    const name = el().querySelector<HTMLInputElement>('form input')!;
    name.value = '  ';
    name.dispatchEvent(new Event('input'));
    await settle(fixture);
    expect(button('Salva').disabled).toBe(true);
  });

  it('keeps the form open when the change is refused', async () => {
    await open();
    await press('Modifica');
    await chooseSport(fixture, el(), 'Escursionismo');
    await press('Salva');
    backend.expectOne({ method: 'PATCH', url: '/api/routes/3' }).flush(null, REFUSED(500));
    await settle(fixture);
    expect(text(el().querySelector('[role="alert"]'))).toContain('modificare');
    expect(button('Salva').disabled).toBe(false);
    expect(rows()).toHaveLength(2);
  });

  it('deletes the route once confirmed, then goes to the list', async () => {
    await open();
    confirmed = false;
    await press('Elimina');
    confirmed = true;
    await press('Elimina');
    backend.expectOne({ method: 'DELETE', url: '/api/routes/3' }).flush(null);
    await settle(fixture);
    expect(TestBed.inject(Router).url).toBe('/routes');
  });

  it.each(['99', 'abc'])('says so when there is no route %s', async (id) => {
    fixture.componentRef.setInput('id', id);
    await settle(fixture);
    if (id === '99') {
      backend.expectOne('/api/routes/99').flush(null, REFUSED(404));
    }
    await settle(fixture);
    expect(text(el().querySelector('h1'))).toBe('Percorso non trovato');
    expect(el().querySelector('a[href="/routes"]')).toBeTruthy();
  });

  it('says so when the route cannot be loaded', async () => {
    fixture.componentRef.setInput('id', '3');
    await settle(fixture);
    backend.expectOne('/api/routes/3').flush(null, REFUSED(500));
    await settle(fixture);
    expect(text(el().querySelector('[role="alert"]'))).toContain('caricare');
    expect(text(el().querySelector('h1'))).toBe('Percorso');
  });

  it('drops the answer for a route left behind', async () => {
    fixture.componentRef.setInput('id', '3');
    await settle(fixture);
    const old = backend.expectOne('/api/routes/3');
    await open({ id: 4, name: 'The other' });
    old.flush(plannedRouteDetail());
    await settle(fixture);
    expect(text(el().querySelector('h1'))).toBe('The other');
  });

  describe('the weather stations on the map', () => {
    const none = placeConditions();
    const at = { ...measured(), value: 4, measured_at: new Date().toISOString() };
    const start = { ...none, current: { ...none.current, temperature: at } };

    async function openWith(points: (typeof none)[]): Promise<void> {
      fixture.componentRef.setInput('id', '3');
      await settle(fixture);
      backend.expectOne('/api/routes/3').flush(plannedRouteDetail());
      await settle(fixture);
      backend.expectOne('/api/routes/3/conditions').flush(routeConditions(points, true));
      await settle(fixture);
    }

    it('are drawn, and open with their values', async () => {
      await openWith([start]);
      expect(stations?.places).toEqual([
        {
          kind: 'station',
          id: 1,
          label: 'Stazione meteo: Synthetic station',
          at: [7.27, 45.51],
          near: true,
        },
      ]);
      expect(stations?.open).toBeNull();

      stations!.pick(1);
      await settle(fixture);
      expect(stations?.open).toBe(1);
      const popover = text(stations!.content);
      expect(popover).toContain('Synthetic station');
      expect(popover).toContain('Partenza: a 2,1 km, 30 m più in alto');
      expect(popover).toMatch(/Temperatura ?4 °C/);
      expect(button('Aggiorna', stations!.content)).toBeDefined();

      stations!.content.querySelector<HTMLButtonElement>('[aria-label="Chiudi"]')!.click();
      await settle(fixture);
      expect(stations?.open).toBeNull();
    });

    it('have those far from the route too', async () => {
      await openWith([start]);
      backend.expectOne('/api/routes/stations').flush(weatherStations({}));
      await settle(fixture);
      expect(stations?.places.map((p) => [p.id, p.near])).toEqual([
        [1, true],
        [5, false],
      ]);
      stations!.pick(5);
      await settle(fixture);
      expect(text(stations!.content)).toContain('A quota 1850 m');
      expect(text(stations!.content)).toContain('12 °C');
    });

    it('go away from the menu of the map, and the choice stays', async () => {
      await openWith([start]);
      await press('Cosa mostra la mappa');
      const weather = [...el().querySelectorAll('#layers-panel label')].find((l) =>
        text(l).includes('Dati meteo'),
      )!;
      expect(weather.querySelector('input')!.checked).toBe(true);
      weather.querySelector('input')!.click();
      await settle(fixture);
      expect(stations?.places).toEqual([]);
      expect(text()).not.toContain('Il sole con la nuvola');
      // The section below is not of the map
      expect(text()).toContain('Condizioni misurate vicino al percorso');
      expect(JSON.parse(localStorage.getItem('zonedose.layers.route')!).weather).toBe(false);
    });

    it('are read from the popover too', async () => {
      const other = { ...at, station: { ...at.station, id: 2, name: 'Farther' } };
      const finish = { ...none, current: { ...none.current, temperature: other } };
      await openWith([start, finish]);
      stations!.pick(1);
      await settle(fixture);
      button('Aggiorna', stations!.content).click();
      await settle(fixture);
      backend.expectOne('/api/routes/stations/1/read').flush({ read: true, read_at: '' });
      await settle(fixture);
      const colder = { ...start, current: { ...none.current, temperature: { ...at, value: -2 } } };
      backend.expectOne('/api/routes/3/conditions').flush(routeConditions([colder, finish], true));
      noStations();
      await settle(fixture);
      expect(text(stations!.content)).toContain('-2 °C');
      expect(text(stations!.content)).toContain('Aggiornata');

      // It was said of that station only
      stations!.pick(2);
      await settle(fixture);
      expect(text(stations!.content)).toContain('Farther');
      expect(text(stations!.content)).not.toContain('Aggiornata');
    });

    it('are not there when the service does not say where they are', async () => {
      const station = { ...at.station, latitude: null, longitude: null };
      await openWith([{ ...none, current: { ...none.current, temperature: { ...at, station } } }]);
      expect(stations).toBeNull();
      expect(text()).toContain('4 °C');
      expect(text()).not.toContain('Il sole con la nuvola');
    });
  });
});
