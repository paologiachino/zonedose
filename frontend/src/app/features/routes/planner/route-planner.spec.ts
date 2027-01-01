import { Component } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { fakeAttachments } from '../../../../testing/attachments';
import {
  measured,
  placeConditions,
  plannedRouteDetail,
  routeConditions,
  weatherStations,
} from '../../../../testing/routes';
import { proposal, segment } from '../../../../testing/segments';
import { poi } from '../../../../testing/poi';
import { settle } from '../../../../testing/settle';
import { chooseSport, sportButton } from '../../../../testing/sport';
import { fakeWebcams, webcam } from '../../../../testing/webcams';
import { Confirm } from '../../../core/confirm';
import { ChartRenderer } from '../../../shared/charts/chart-renderer';
import { FakeChartRenderer } from '../../../shared/charts/fake-chart-renderer';
import { formatDistance } from '../../activities/format';
import { ElevationProfileView } from '../../activities/elevation-profile';
import { Poi, PoiIn, PoiService } from '../../poi/poi.service';
import type { MapPoi } from '../../poi/poi.store';
import { GarminService } from '../../garmin/garmin.service';
import type { MapPlace, MapSegment, PlaceId } from '../../layers/map-signs';
import { SegmentsService } from '../../segments/segments.service';
import {
  LegQuestion,
  PlannedRouteDetail,
  RouteDrawingIn,
  RouteLeg,
  RoutesService,
} from '../routes.service';
import type { Place } from './drawing';
import { PlannerMapEvents, PlannerMapHandle, PlannerMapRenderer, PlannerView } from './planner-map';
import { RoutePlanner } from './route-planner';
import { Terrain } from '../../../shared/map/terrain';
import { unsavedGuard } from './unsaved.guard';

@Component({ template: '' })
class Blank {}

const A: Place = [7.3, 45.7];
const B: Place = [7.31, 45.7];
const C: Place = [7.32, 45.7];

const DRAWN = plannedRouteDetail({
  name: 'Synthetic drawn',
  sport: 'cycling',
  type: 'road_biking',
  coordinates: [[...A], [7.305, 45.701], [...B]],
  altitude_m: [600, 700, 600],
  drawing: [
    { lon: 7.3, lat: 45.7, straight: false, at: 0 },
    { lon: 7.31, lat: 45.7, straight: false, at: 2 },
  ],
});

describe('RoutePlanner', () => {
  let harness: RouterTestingHarness;
  let planner: () => Promise<boolean>;
  let leg: (q: LegQuestion) => Promise<RouteLeg>;
  let asked: LegQuestion[];
  let saved: RouteDrawingIn[];
  let existing: PlannedRouteDetail | null;
  let track: Pick<PlannedRouteDetail, 'coordinates' | 'altitude_m'> | null;
  let redrawn: [number, RouteDrawingIn][];
  let refuseSave: boolean;
  let terrain: number | null;
  let questions: string[];
  let leave: boolean;
  let map: PlannerMapEvents;
  let view: PlannerView;
  let onMap: readonly MapSegment[];
  let weather: { stations: readonly MapPlace[]; open: PlaceId | null };
  let askedWeather: number;
  let marked: Place | null;
  let fitted: number;
  let onMapPois: readonly MapPoi[];
  let kept: PoiIn[];
  let wide: boolean;
  let uncovered: Place[];
  let centred: Place[];
  let near: (boolean | undefined)[];
  let here: Place[];
  let homes: Poi[];

  beforeEach(() => {
    wide = true;
    uncovered = [];
    centred = [];
    [near, here, homes] = [[], [], []];
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('min-width') && wide,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    planner = async () => true;
    // By way of a place in the middle, 100 m higher
    leg = async ({ from, to }) => ({
      coordinates: [from, [(from[0] + to[0]) / 2, 45.701], to],
      altitude_m: [600, 700, 600],
    });
    asked = [];
    saved = [];
    redrawn = [];
    existing = DRAWN;
    track = { coordinates: DRAWN.coordinates, altitude_m: DRAWN.altitude_m };
    refuseSave = false;
    terrain = null;
    questions = [];
    leave = true;
    marked = null;
    onMap = [];
    weather = { stations: [], open: null };
    askedWeather = 0;
    fitted = 0;
    localStorage.clear();
    onMapPois = [];
    kept = [];
    const renderer: Pick<PlannerMapRenderer, 'render'> = {
      render: async (_element, events): Promise<PlannerMapHandle> => {
        map = events;
        return {
          show: (next) => (view = next),
          segments: (next) => (onMap = next),
          places: (next, open) =>
            (weather = { stations: next.filter((p) => p.kind === 'station'), open }),
          pois: (next) => (onMapPois = next),
          position: (place) => (marked = place),
          setStyle: async () => true,
          fit: () => fitted++,
          uncover: (place) => uncovered.push(place),
          centre: (place, _margins, closer) => {
            centred.push(place);
            near.push(closer);
          },
          here: (place) => here.push(place),
          remove: () => undefined,
        };
      },
    };
    TestBed.configureTestingModule({
      providers: [
        fakeWebcams(async () => [webcam()]),
        fakeAttachments(),
        provideRouter(
          [
            { path: 'routes/new', component: RoutePlanner, canDeactivate: [unsavedGuard] },
            { path: 'routes/:id/edit', component: RoutePlanner, canDeactivate: [unsavedGuard] },
            { path: '**', component: Blank },
          ],
          withComponentInputBinding(),
        ),
        {
          provide: RoutesService,
          useValue: {
            planner: () => planner(),
            stations: async () => weatherStations({}),
            lineConditions: async () => {
              askedWeather++;
              const none = placeConditions();
              const temperature = {
                ...measured(),
                value: 4,
                measured_at: new Date().toISOString(),
              };
              return routeConditions([{ ...none, current: { ...none.current, temperature } }]);
            },
            leg: (q: LegQuestion) => {
              asked.push(q);
              return leg(q);
            },
            get: async (id: number) => existing && { ...existing, id },
            redraw: async (id: number, route: RouteDrawingIn) => {
              redrawn.push([id, route]);
              return plannedRouteDetail({ id });
            },
            draw: async (route: RouteDrawingIn) => {
              if (refuseSave) {
                throw new HttpErrorResponse({ status: 500 });
              }
              saved.push(route);
              return plannedRouteDetail({ id: 12 });
            },
          },
        },
        {
          provide: GarminService,
          useValue: {
            activity: async () => ({
              activity: { name: 'Uscita', sport: 'cycling', type: 'road_biking' },
            }),
            track: async () => track,
          },
        },
        {
          provide: SegmentsService,
          useValue: {
            list: async () => [
              segment({ name: 'Climb' }),
              segment({ id: 8, name: 'Trail', sport: 'hiking' }),
            ],
            proposals: async () => [proposal()],
          },
        },
        {
          provide: PoiService,
          useValue: {
            mine: async () => [poi(), ...homes],
            shared: async () => [],
            places: async () => [['node/1', 'hut', 'Synthetic hut', 7.33, 45.7, 2580]],
            add: async (place: PoiIn) => {
              kept.push(place);
              return { ...place, id: 9, shared: false };
            },
          },
        },
        {
          provide: Terrain,
          useValue: { elevations: async (places: unknown[]) => places.map(() => terrain) },
        },
        {
          provide: Confirm,
          useValue: { ask: (question: string) => (questions.push(question), leave) },
        },
        { provide: ChartRenderer, useValue: new FakeChartRenderer() },
        { provide: PlannerMapRenderer, useValue: renderer },
      ],
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  const el = () => harness.routeNativeElement as HTMLElement;
  const words = (node: Element | null = el()) =>
    node?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const button = (label: string, within: Element = el()) =>
    [...within.querySelectorAll('button')].find(
      (b) => words(b) === label || b.getAttribute('aria-label') === label,
    )!;
  const profile = () =>
    harness.fixture.debugElement.query(By.directive(ElevationProfileView))?.componentInstance as
      ElevationProfileView | undefined;
  const result = () => el().querySelector('[data-result]')!;
  const done = async () => {
    await settle(harness.fixture);
    await settle(harness.fixture);
  };
  const press = async (label: string, within?: Element) => {
    button(label, within).click();
    await done();
  };
  const type = async (name: string) => {
    const field = el().querySelector<HTMLInputElement>('input[type="text"]')!;
    field.value = name;
    field.dispatchEvent(new Event('input'));
    await done();
  };

  const sport = async (label: string) => {
    await chooseSport(harness.fixture, el(), label);
    await done();
  };

  async function open(kind: string | null = 'Ciclismo'): Promise<void> {
    harness = await RouterTestingHarness.create('/routes/new');
    await done();
    if (kind) {
      await sport(kind);
    }
  }

  async function draw(...places: Place[]): Promise<void> {
    for (const place of places) {
      map.add(place);
    }
    await done();
  }

  it('says so where routes cannot be drawn', async () => {
    planner = async () => false;
    await open(null);
    expect(words()).toContain('Qui non è possibile disegnare percorsi');
    expect(el().querySelector('app-planner-map')).toBeNull();
  });

  it('says so when the server does not answer', async () => {
    planner = () => Promise.reject(new HttpErrorResponse({ status: 503 }));
    await open(null);
    expect(words()).toContain('Il server non risponde');
    expect(el().querySelector('app-planner-map')).toBeNull();
  });

  it('wants the sport first, and works the route out again for another', async () => {
    await open(null);
    // The map is there from the start, and asks for it when it is touched
    expect(words()).not.toContain('Scegli prima lo sport');
    await draw(A);
    expect(view.points).toHaveLength(0);
    expect(words(el().querySelector('[role=alert]'))).toContain('Scegli prima lo sport');
    expect(document.activeElement === sportButton(el()) || !el().isConnected).toBe(true);
    await sport('Ciclismo');
    expect(el().querySelector('[role=alert]')).toBeNull();
    await draw(A, B, C);
    expect(asked.map((q) => [q.sport, q.type])).toEqual([
      ['cycling', null],
      ['cycling', null],
    ]);
    asked = [];
    await sport('Gravel');
    expect(asked.map((q) => q.type)).toEqual(['gravel_cycling', 'gravel_cycling']);
  });

  const switchOn = async (label: string) => {
    if (!el().querySelector('#layers-panel')) {
      await press('Cosa mostra la mappa');
    }
    const option = [...el().querySelectorAll('#layers-panel label')].find(
      (l) => words(l) === label,
    )!;
    option.querySelector('input')!.click();
    await done();
  };

  it('passes through a point of interest, at the end, and back', async () => {
    await open();
    expect(onMapPois).toEqual([]);
    await switchOn('Rifugi e bivacchi');
    expect(onMapPois.map((p) => p.key)).toEqual(['osm:node/1']);
    await draw(A, B);
    map.pick('osm:node/1');
    await done();
    // Touching it only opens its card
    expect(view.points).toHaveLength(2);
    expect(words(el().querySelector('app-poi-card'))).toContain('Rifugio o bivacco · 2580 m');
    await press('Passa di qui');
    expect(view.points.map((p) => p.lon)).toEqual([7.3, 7.31, 7.33]);
    expect(el().querySelector('app-poi-card')).toBeNull();
    await press('Annulla');
    expect(view.points).toHaveLength(2);
  });

  it('calls a point as the point of interest it is on, until it is moved away', async () => {
    await open();
    await switchOn('Rifugi e bivacchi');
    await draw(A, B);
    map.pick('osm:node/1');
    await done();
    await press('Passa di qui');
    const last = () => words([...el().querySelectorAll('ol[aria-label="Punti"] li')].at(-1));
    expect(last()).toContain('Synthetic hut');
    expect(last()).toContain('Arrivo');
    await type('Giro');
    // About 8 m from its sign, then 800
    map.move(1, [7.3301, 45.7]);
    await done();
    expect(view.points.map((p) => p.name)).toEqual([undefined, 'Synthetic hut', 'Synthetic hut']);
    map.move(1, [7.32, 45.7]);
    await done();
    await press('Salva');
    expect(saved[0].points.map((p) => p.name)).toEqual([undefined, undefined, 'Synthetic hut']);
  });

  it('has one thing at a time under the map', async () => {
    await open();
    await switchOn('I miei POI');
    await draw(A, B);
    map.open(0);
    await done();
    map.pick('mine:1');
    await done();
    expect(view.open).toBeNull();
    expect(button('Salva come POI')).toBeUndefined();
    map.open(0);
    await done();
    expect(el().querySelector('app-poi-card')).toBeNull();
    expect(button('Salva come POI')).toBeTruthy();
  });

  it('adds no point through a point of interest over the limit', async () => {
    await open();
    await switchOn('I miei POI');
    await draw(...Array.from({ length: 100 }, (_, i): Place => [7.3 + i / 1000, 45.7]));
    map.pick('mine:1');
    await done();
    expect(button('Passa di qui').disabled).toBe(true);
  });

  it('keeps a point of the route as a point of interest, with its altitude', async () => {
    await open();
    await draw(A, B);
    map.open(1);
    await done();
    await press('Salva come POI');
    expect(el().querySelector<HTMLSelectElement>('[name=poi-kind]')!.value).toBe('destination');
    const field = el().querySelector<HTMLInputElement>('[name=poi-name]')!;
    field.value = ' Synthetic goal ';
    field.dispatchEvent(new Event('input'));
    await done();
    await press('Salva POI');
    expect(kept).toEqual([
      {
        name: 'Synthetic goal',
        kind: 'destination',
        note: null,
        lon: 7.31,
        lat: 45.7,
        altitude_m: 600,
        osm_ref: null,
      },
    ]);
    // It is not on the map until asked for
    expect(words()).toContain(
      '«Synthetic goal» è tra i tuoi POI. Per vederlo accendi «I miei POI».',
    );
    expect(onMapPois).toEqual([]);
    expect(view.points).toHaveLength(2);
  });

  it('has the profile from the second point on', async () => {
    await open();
    expect(words(result())).toContain('compare dal secondo punto');
    await draw(A);
    expect(words(result())).toContain('compare dal secondo punto');
    expect(profile()).toBeUndefined();
    await draw(B);
    expect(profile()!.track().altitude_m).toEqual([600, 700, 600]);
    // Smoothed, as the server does when it saves
    expect(words(result())).toContain('96 m D+');
    expect(words(result())).toContain('96 m D−');
  });

  it('keeps the profile up to date at every change', async () => {
    await open();
    await draw(A, B);
    const altitudes = () => profile()!.track().altitude_m.length;
    await draw(C);
    expect(altitudes()).toBe(5);
    expect(profile()!.marks()).toEqual([
      { index: 0, label: 'A' },
      { index: 2, label: '1' },
      { index: 4, label: 'B' },
    ]);

    map.move(2, [7.4, 45.7]);
    await done();
    expect(profile()!.track().coordinates.at(-1)).toEqual([7.4, 45.7]);
    await press('Annulla');
    expect(profile()!.track().coordinates.at(-1)).toEqual([...C]);

    map.insert(0, [7.305, 45.7]);
    await done();
    expect(profile()!.marks()).toHaveLength(4);
    map.open(1);
    await done();
    await press('Rimuovi', el().querySelector('[aria-label="Punto 1"]')!);
    expect(altitudes()).toBe(5);
    expect(view.back).toEqual([]);
    expect(words()).not.toContain('A strisce');
    await press('Andata e ritorno');
    expect(altitudes()).toBe(9);
    // The second half, in one piece
    expect(view.back).toEqual([profile()!.track().coordinates.slice(4)]);
    expect(words()).toContain('A strisce la via del ritorno.');
    await press('Annulla');
    await press('Ripeti');
    expect(altitudes()).toBe(9);
  });

  it('keeps the stripes on a detour of the way back, and saves which part it is', async () => {
    await open();
    await draw(A, B);
    await press('Andata e ritorno');
    map.insert(1, [7.305, 45.72]);
    await done();
    const { coordinates } = profile()!.track();
    expect(view.back).toEqual([coordinates.slice(coordinates.findIndex(([lon]) => lon === B[0]))]);
    await type('Giro');
    await press('Salva');
    expect(saved[0].points.map((p) => p.back)).toEqual([undefined, undefined, true, true]);
  });

  it('keeps the last profile, dimmed, while a leg is worked out', async () => {
    await open();
    await draw(A, B);
    let answer: (leg: RouteLeg) => void = () => undefined;
    leg = () => new Promise((resolve) => (answer = resolve));
    await draw(C);
    expect(result().getAttribute('aria-busy')).toBe('true');
    expect(result().querySelector('.opacity-50')).not.toBeNull();
    expect(profile()!.track().altitude_m).toHaveLength(3);
    expect(view.legs.map((l) => l.state)).toEqual(['ready', 'pending']);
    answer({ coordinates: [[...B], [...C]], altitude_m: [600, 610] });
    await done();
    expect(result().getAttribute('aria-busy')).toBe('false');
    expect(result().querySelector('.opacity-50')).toBeNull();
    expect(profile()!.track().altitude_m).toHaveLength(4);
  });

  it('marks the same place on the map and on the profile', async () => {
    await open();
    await draw(A, B);
    profile()!.hover.emit(2);
    await done();
    expect(marked).toEqual([...B]);
    map.hover(A);
    await done();
    expect(marked).toEqual([...A]);
    expect(profile()!.pointer()).toBe(0);
    map.hover(null);
    await done();
    expect(marked).toBeNull();
    expect(profile()!.pointer()).toBeNull();
  });

  it('leaves a gap where a straight line has no altitudes', async () => {
    await open();
    await draw(A, B);
    await press('Linea dritta');
    await draw(C);
    expect(asked).toHaveLength(1);
    const { altitude_m } = profile()!.track();
    expect(altitude_m.slice(0, 3)).toEqual([600, 700, 600]);
    expect(altitude_m.slice(3).every((a) => a === null)).toBe(true);
  });

  it('says that there are no altitudes when none is known', async () => {
    await open();
    await press('Linea dritta');
    await draw(A, B);
    expect(profile()).toBeUndefined();
    expect(words(result())).toContain('non si conoscono le quote');
    expect(words(result())).toContain('777 m Distanza');
  });

  it('keeps the points when the engine stops, and tries again', async () => {
    await open();
    await draw(A, B);
    await type('Synthetic');
    const answers = leg;
    leg = () => Promise.reject(new HttpErrorResponse({ status: 503 }));
    await draw(C);
    const alert = () => el().querySelector('[role="alert"]');
    expect(words(alert())).toContain('Tra 1 e B il calcolo non risponde.');
    expect(view.points).toHaveLength(3);
    expect(button('Salva').disabled).toBe(true);
    leg = answers;
    asked = [];
    await press('Riprova');
    expect(asked).toHaveLength(1);
    expect(alert()).toBeNull();
    expect(button('Salva').disabled).toBe(false);
  });

  it('offers a straight line where there is no way', async () => {
    await open();
    leg = () =>
      Promise.reject(new HttpErrorResponse({ status: 422, error: { code: 'outside_area' } }));
    await draw(A, B);
    expect(words()).toContain('la zona non è coperta');
    expect(button('Riprova')).toBeUndefined();
    terrain = 800;
    await press('Usa una linea dritta');
    expect(el().querySelector('[role="alert"]')).toBeNull();
    expect(profile()!.track().altitude_m[0]).toBe(800);
  });

  it('saves the line on the screen with its points, then opens the route', async () => {
    await open();
    await draw(A, B);
    expect(button('Salva').disabled).toBe(true);
    await type('  Synthetic tour ');
    await sport('Bici da strada');
    await press('Salva');
    expect(saved).toEqual([
      {
        name: 'Synthetic tour',
        sport: 'cycling',
        type: 'road_biking',
        points: [
          { lon: 7.3, lat: 45.7, straight: false, at: 0 },
          { lon: 7.31, lat: 45.7, straight: false, at: 2 },
        ],
        coordinates: [[...A], [expect.closeTo(7.305), 45.701], [...B]],
        altitude_m: [600, 700, 600],
      },
    ]);
    expect(TestBed.inject(Router).url).toBe('/routes/12');
    expect(questions).toEqual([]);
  });

  it('keeps the drawing when it cannot be saved', async () => {
    refuseSave = true;
    await open();
    await draw(A, B);
    await type('Synthetic');
    await press('Salva');
    expect(words()).toContain('Non è stato possibile salvare il percorso.');
    expect(TestBed.inject(Router).url).toBe('/routes/new');
    expect(button('Salva').disabled).toBe(false);
  });

  it('does not save a line without length', async () => {
    leg = async ({ from, to }) => ({ coordinates: [from, to], altitude_m: [null, null] });
    await open();
    await draw(A, A);
    await type('Synthetic');
    expect(button('Salva').disabled).toBe(true);
  });

  it('asks before leaving with something drawn', async () => {
    await open();
    await draw(A);
    const unload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
    leave = false;
    expect(await TestBed.inject(Router).navigateByUrl('/routes')).toBe(false);
    leave = true;
    expect(await TestBed.inject(Router).navigateByUrl('/routes')).toBe(true);
    expect(questions).toHaveLength(2);
  });

  it('leaves without asking when nothing is drawn', async () => {
    await open();
    await draw(A);
    await press('Annulla');
    expect(await TestBed.inject(Router).navigateByUrl('/routes')).toBe(true);
    expect(questions).toEqual([]);
  });

  it('shows the confirmed segments of the sport', async () => {
    await open();
    expect(onMap.map((s) => s.name)).toEqual(['Climb']);
    expect(fitted).toBeGreaterThan(0);
    await draw(A);
    fitted = 0;
    await sport('Escursionismo');
    expect(onMap.map((s) => s.name)).toEqual(['Trail']);
    // Not away from what is being drawn
    expect(fitted).toBe(0);
    await sport('Altro');
    expect(onMap).toEqual([]);
  });

  it('shows the weather once asked, with the values of the station touched', async () => {
    await open();
    expect(askedWeather).toBe(0);
    await press('Cosa mostra la mappa');
    const row = [...el().querySelectorAll('#layers-panel label')].find(
      (l) => words(l) === 'Dati meteo',
    )!;
    row.querySelector('input')!.click();
    await done();
    // Before there is a route: every station, and no place is asked about
    expect(weather.stations.map((s) => s.label)).toEqual(['Stazione meteo: Far station']);
    map.place(5);
    await done();
    expect(words(el().querySelector('app-station-popover')!)).toContain('A quota 1850 m');
    expect(askedWeather).toBe(0);

    await draw(A, B);
    expect(askedWeather).toBe(1);
    expect(weather.stations.map((s) => s.label)).toEqual([
      'Stazione meteo: Synthetic station',
      'Stazione meteo: Far station',
    ]);

    map.place(1);
    await done();
    expect(weather.open).toBe(1);
    const card = el().querySelector('app-station-popover')!;
    expect(words(card)).toContain('Synthetic station');
    expect(words(card)).toContain('4 °C');
    expect(words(card)).toContain('Synthetic source, CC BY 4.0');
    expect(uncovered.at(-1)).toEqual([7.27, 45.51]);
    // A station is not a point of the route
    expect(view.points).toHaveLength(2);

    // Pressed again
    map.place(1);
    await done();
    expect(weather.open).toBeNull();

    // Off: nothing is asked any more
    map.place(1);
    row.querySelector('input')!.click();
    await done();
    expect(weather.stations).toEqual([]);
    expect(el().querySelector('app-station-popover')).toBeNull();
    await draw(C);
    expect(askedWeather).toBe(1);
  });

  it('shows what a webcam sees, and adds no point for it', async () => {
    await open();
    await draw(A, B);
    map.place('photo');
    await done();
    expect(weather.open).toBe('photo');
    const card = el().querySelector('[aria-label="Webcam: Synthetic village"]')!;
    expect(words(card)).toContain('Synthetic village');
    expect(card.querySelector('img')!.src).toContain('https://photos.test/1.jpg');
    expect(uncovered.at(-1)).toEqual([7.32, 45.61]);
    expect(view.points).toHaveLength(2);
    map.place('photo');
    await done();
    expect(el().querySelector('app-webcam-popover')).toBeNull();
  });

  it('has the name first, and says when it is missing', async () => {
    await open();
    await draw(A, B);
    const name = el().querySelector<HTMLInputElement>('input[type="text"]')!;
    const list = el().querySelector('ol[aria-label="Punti"]')!;
    expect(name.closest('label')?.textContent).toContain('Nome del percorso');
    expect(name.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Enter saves, as when it was next to the button
    expect(name.form?.id).toBe('route-form');
    expect(words(el())).toContain('manca il nome del percorso');
    name.value = 'Giro';
    name.dispatchEvent(new Event('input'));
    await done();
    expect(words(el())).not.toContain('manca il nome del percorso');
  });

  it('changes the order of the points from their list', async () => {
    await open();
    await draw(A, B, C);
    const list = () => el().querySelector('ol[aria-label="Punti"]')!;
    expect(list().querySelectorAll('li')).toHaveLength(3);
    asked = [];
    const grip = list().querySelector<HTMLElement>('button[aria-label^="Arrivo B"]')!;
    grip.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    await done();
    expect(view.points.map((p) => p.lon)).toEqual([A[0], C[0], B[0]]);
    // The line and the profile follow
    expect(asked.map((q) => [q.from, q.to])).toEqual([
      [A, C],
      [C, B],
    ]);
    expect(profile()!.track().coordinates.at(-1)).toEqual([...B]);
    await press('Annulla');
    expect(view.points.map((p) => p.lon)).toEqual([A[0], B[0], C[0]]);
    expect([...list().querySelectorAll('li')].map((row) => words(row))).toEqual([
      'APartenza',
      '1' + formatDistance(profile()!.track().distance_m![2]!),
      'BArrivo',
    ]);
    await press('Centra sulla mappa Punto 1');
    expect(centred).toEqual([[...B]]);
    await press('Rimuovi Partenza A');
    expect(view.points).toHaveLength(2);
  });

  describe('of a tour like another', () => {
    const similar = async (from: string) => {
      harness = await RouterTestingHarness.create(`/routes/new?${from}`);
      await done();
    };
    const name = () => el().querySelector<HTMLInputElement>('input[type="text"]')!.value;

    it('opens with the line of an activity, ready to save, and asks the engine nothing', async () => {
      await similar('activity=5');
      expect(asked).toEqual([]);
      expect(words(el().querySelector('h1'))).toBe('Pianifica');
      expect(name()).toBe('Uscita (simile)');
      expect(words(sportButton(el()))).toBe('Bici da strada');
      expect(profile()!.track().coordinates).toEqual(DRAWN.coordinates);
      expect(fitted).toBe(1);
      expect(button('Annulla').disabled).toBe(true);
      await press('Salva');
      expect(redrawn).toEqual([]);
      expect(saved).toHaveLength(1);
      expect(saved[0].coordinates).toEqual(DRAWN.coordinates);
      expect(TestBed.inject(Router).url).toBe('/routes/12');
      expect(questions).toEqual([]);
    });

    it('works out again only what is changed, and leaves the route it comes from alone', async () => {
      await similar('route=3');
      expect(name()).toBe('Synthetic drawn (simile)');
      await draw(C);
      expect(asked.map((q) => [q.from, q.to])).toEqual([[B, C]]);
      await press('Salva');
      expect(redrawn).toEqual([]);
      expect(saved[0].points.map((p) => p.at)).toEqual([0, 2, 4]);
    });

    it('asks before leaving only after a change, and goes back where it came from', async () => {
      await similar('activity=5');
      expect(el().querySelector('a[href="/activities/5"]')).not.toBeNull();
      leave = false;
      await draw(C);
      expect(await TestBed.inject(Router).navigateByUrl('/activities/5')).toBe(false);
      await press('Annulla');
      expect(await TestBed.inject(Router).navigateByUrl('/activities/5')).toBe(true);
      expect(questions).toHaveLength(1);
    });

    it('says when the line it should start from is not there', async () => {
      track = null;
      await similar('activity=5');
      expect(words()).toContain('Il tracciato da cui partire non c’è più.');
    });
  });

  describe('of a route already drawn', () => {
    const edit = async () => {
      harness = await RouterTestingHarness.create('/routes/3/edit');
      await done();
    };

    it('opens as it was, without asking the engine', async () => {
      await edit();
      expect(asked).toEqual([]);
      expect(words(el().querySelector('h1'))).toBe('Modifica il tracciato');
      expect(view.points.map((p) => [p.lon, p.lat])).toEqual([[...A], [...B]]);
      expect(profile()!.track().altitude_m).toEqual([600, 700, 600]);
      expect(el().querySelector<HTMLInputElement>('input[type="text"]')!.value).toBe(
        'Synthetic drawn',
      );
      expect(words(sportButton(el()))).toBe('Bici da strada');
      expect(fitted).toBe(1);
      // Nothing to undo, nothing to save, nothing to lose
      expect(button('Annulla').disabled).toBe(true);
      expect(button('Salva').disabled).toBe(true);
      expect(await TestBed.inject(Router).navigateByUrl('/routes/3')).toBe(true);
      expect(questions).toEqual([]);
    });

    it('is saved in the place of the one before', async () => {
      await edit();
      await draw(C);
      expect(asked).toHaveLength(1);
      await press('Salva');
      expect(saved).toEqual([]);
      expect(redrawn).toHaveLength(1);
      const [id, route] = redrawn[0];
      expect(id).toBe(3);
      expect(route).toMatchObject({ name: 'Synthetic drawn', type: 'road_biking' });
      expect(route.points.map((p) => p.at)).toEqual([0, 2, 4]);
      expect(TestBed.inject(Router).url).toBe('/routes/3');
      expect(questions).toEqual([]);
    });

    it('asks before losing a change, also of the name or of every point', async () => {
      await edit();
      leave = false;
      await type('Another name');
      expect(await TestBed.inject(Router).navigateByUrl('/routes/3')).toBe(false);
      await type('Synthetic drawn');
      await press('Rimuovi Arrivo B');
      await press('Rimuovi Partenza A');
      expect(await TestBed.inject(Router).navigateByUrl('/routes/3')).toBe(false);
      await press('Annulla');
      await press('Annulla');
      expect(await TestBed.inject(Router).navigateByUrl('/routes/3')).toBe(true);
      expect(questions).toHaveLength(2);
    });

    it('opens without the engine, and says why a way cannot be found', async () => {
      planner = async () => false;
      leg = () => Promise.reject(new HttpErrorResponse({ status: 503 }));
      await edit();
      await draw(C);
      expect(words()).toContain('Tra 1 e B il calcolo non risponde.');
      await press('Usa una linea dritta');
      expect(button('Salva').disabled).toBe(false);
    });

    it('does not open a route from a file', async () => {
      existing = plannedRouteDetail();
      await edit();
      expect(words()).toContain('viene da un file GPX');
      expect(el().querySelector('app-planner-map')).toBeNull();
      expect(el().querySelector('a[href="/routes/3"]')).not.toBeNull();
    });

    it('says so when the route is not there', async () => {
      existing = null;
      await edit();
      expect(words()).toContain('Percorso non trovato');
      expect(el().querySelector('app-planner-map')).toBeNull();
    });
  });

  it('closes a box and keeps what is in it', async () => {
    await open();
    await type('Giro');
    const title = () => el().querySelector<HTMLElement>('h1 button')!;
    expect(words(title())).toBe('Pianifica');
    title().click();
    await done();
    expect(title().getAttribute('aria-expanded')).toBe('false');
    expect(el().querySelector('.hidden #route-form')).not.toBeNull();
    title().click();
    await done();
    expect(el().querySelector('.hidden #route-form')).toBeNull();
    expect(el().querySelector<HTMLInputElement>('input[type="text"]')!.value).toBe('Giro');
  });

  it('opens and closes the menu of a point', async () => {
    await open();
    await draw(A, B);
    map.open(0);
    await done();
    expect(view.open).toBe(0);
    const menu = () => el().querySelector('[role="group"][aria-label="Partenza A"]');
    expect(words(menu())).not.toContain('Linea dritta');
    map.open(0);
    await done();
    expect(menu()).toBeNull();
  });

  describe('on a phone', () => {
    beforeEach(() => (wide = false));
    const panel = () => el().querySelector('#planner-panel')!;
    const shown = (selector: string) => {
      const found = el().querySelector(selector);
      return found !== null && found.closest('.hidden') === null;
    };

    it('has one panel with two parts, that closes', async () => {
      await open();
      await draw(A, B);
      expect(shown('#route-form')).toBe(true);
      expect(shown('ol[aria-label="Punti"]')).toBe(true);
      await press('Profilo', panel());
      expect(shown('#route-form')).toBe(false);
      expect(shown('app-elevation-profile')).toBe(true);
      // The figures close it, and stay
      const toggle = el().querySelector<HTMLElement>('[aria-controls="planner-panel"]')!;
      toggle.click();
      await done();
      expect(shown('app-elevation-profile')).toBe(false);
      expect(words(toggle)).toContain('Distanza');
      expect(button('Salva')).toBeDefined();
    });

    it('asks for the sport and for the name where they are', async () => {
      await open(null);
      const toggle = () => el().querySelector<HTMLElement>('[aria-controls="planner-panel"]')!;
      toggle().click();
      await done();
      await draw(A);
      expect(view.points).toHaveLength(0);
      expect(shown('#route-form [role=alert]')).toBe(true);
      await sport('Ciclismo');
      expect(button('Salva').disabled).toBe(true);
      await draw(A, B);
      toggle().click();
      await done();
      await press('Salva');
      expect(saved).toEqual([]);
      expect(shown('#route-form')).toBe(true);
      expect(words()).toContain('manca il nome del percorso');
      await type('Giro');
      await press('Salva');
      expect(saved).toHaveLength(1);
    });

    it('shows what is touched in the place of the panel, and keeps it in sight', async () => {
      await open();
      await draw(A, B);
      map.open(1);
      await done();
      expect(shown('[aria-controls="planner-panel"]')).toBe(false);
      expect(shown('[aria-label="Arrivo B"]')).toBe(true);
      expect(uncovered).toEqual([[...B]]);
      map.open(1);
      await done();
      expect(shown('[aria-controls="planner-panel"]')).toBe(true);
    });

    it('opens a drawn route with the map first', async () => {
      harness = await RouterTestingHarness.create('/routes/3/edit');
      await done();
      expect(shown('#route-form')).toBe(false);
    });
  });

  it('goes to the home, near enough, and adds no point', async () => {
    homes = [poi({ id: 3, kind: 'home', lon: 7.4, lat: 45.6 })];
    await open();
    const el = harness.routeNativeElement as HTMLElement;
    el.querySelector<HTMLButtonElement>('button[aria-label="Vai a Casa"]')!.click();
    expect(centred).toEqual([[7.4, 45.6]]);
    expect(near).toEqual([true]);
    expect(here).toEqual([]);
    expect(view.points).toEqual([]);
  });

  it('goes to where the person is, with a mark, and adds no point', async () => {
    vi.stubGlobal('navigator', {
      geolocation: {
        getCurrentPosition: (found: PositionCallback) =>
          found({ coords: { longitude: 7.35, latitude: 45.72 } } as GeolocationPosition),
      },
    });
    await open();
    const el = harness.routeNativeElement as HTMLElement;
    expect(el.querySelector('button[aria-label="Vai a Casa"]')).toBeNull();
    el.querySelector<HTMLButtonElement>('button[aria-label="La mia posizione"]')!.click();
    expect(centred).toEqual([[7.35, 45.72]]);
    expect(near).toEqual([true]);
    expect(here).toEqual([[7.35, 45.72]]);
    expect(view.points).toEqual([]);
  });
});
