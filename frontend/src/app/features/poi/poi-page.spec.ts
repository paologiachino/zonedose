import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { fakeAttachments } from '../../../testing/attachments';
import { poi } from '../../../testing/poi';
import { weatherStations } from '../../../testing/routes';
import { settle } from '../../../testing/settle';
import { fakeWebcams, webcam } from '../../../testing/webcams';
import { Confirm } from '../../core/confirm';
import { Terrain } from '../../shared/map/terrain';
import type { MapPlace, PlaceId } from '../layers/map-signs';
import { RoutesService } from '../routes/routes.service';
import { Place, PoiMapEvents, PoiMapHandle, PoiMapRenderer } from './poi-map';
import type { Attachments } from '../attachments/attachments.service';
import { PoiPage } from './poi-page';
import { Poi, PoiChange, PoiIn, PoiService } from './poi.service';
import type { MapPoi } from './poi.store';

describe('PoiPage', () => {
  let fixture: ComponentFixture<PoiPage>;
  let map: PoiMapEvents;
  let onMap: readonly MapPoi[];
  let weather: { stations: readonly MapPlace[]; open: PlaceId | null };
  let pin: Place | null;
  let fitted: (readonly Place[])[];
  let centered: Place[];
  let mine: Poi[];
  let answer: boolean;
  let questions: string[];
  let refuse: number | null;
  let changes: [number, PoiChange][];
  let deleted: number[];
  let saved: PoiIn[];
  let altitude: () => Promise<(number | null)[]>;

  /** The photos and posts of any of them. */
  let attached: () => Attachments;

  beforeEach(() => {
    attached = () => ({ photos: [], posts: [] });
    localStorage.clear();
    onMap = [];
    pin = null;
    weather = { stations: [], open: null };
    [fitted, centered, questions, changes, deleted, saved] = [[], [], [], [], [], []];
    mine = [
      poi({ note: 'Bring water' }),
      poi({ id: 2, name: 'Second', kind: 'hut', shared: true }),
    ];
    answer = true;
    refuse = null;
    altitude = async () => [1234.4];
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const guard = () => {
      if (refuse !== null) {
        throw new HttpErrorResponse({ status: refuse });
      }
    };
    const renderer: Pick<PoiMapRenderer, 'render'> = {
      render: async (_element, events): Promise<PoiMapHandle> => {
        map = events;
        return {
          pois: (next) => (onMap = next),
          places: (next, open) =>
            (weather = { stations: next.filter((p) => p.kind === 'station'), open }),
          mark: (place) => (pin = place),
          center: (place) => centered.push(place),
          fit: (places) => fitted.push(places),
          setStyle: async () => true,
          remove: () => undefined,
        };
      },
    };
    const api: Partial<PoiService> = {
      mine: async () => (guard(), mine),
      shared: async () => [],
      places: async () => [],
      add: async (place) => (guard(), saved.push(place), { ...place, id: 9, shared: false }),
      change: async (id, change) => (
        guard(),
        changes.push([id, change]),
        { ...mine.find((p) => p.id === id)!, ...change }
      ),
      delete: async (id) => (guard(), void deleted.push(id)),
    };
    TestBed.configureTestingModule({
      providers: [
        fakeWebcams(async () => [webcam()]),
        fakeAttachments(async () => attached()),
        provideRouter([]),
        { provide: PoiService, useValue: api },
        { provide: RoutesService, useValue: { stations: async () => weatherStations({}) } },
        { provide: PoiMapRenderer, useValue: renderer },
        { provide: Terrain, useValue: { elevations: () => altitude() } },
        { provide: Confirm, useValue: { ask: (q: string) => (questions.push(q), answer) } },
      ],
    });
  });
  afterEach(() => vi.restoreAllMocks());

  const el = () => fixture.nativeElement as HTMLElement;
  const text = (node: Element | null = el()) =>
    node?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const rows = () => [...el().querySelectorAll('ul[aria-label="I miei POI"] > li')];
  const button = (label: string, within: Element = el()) =>
    [...within.querySelectorAll('button')].find(
      (b) => text(b) === label || b.getAttribute('aria-label') === label,
    )!;
  const done = async () => {
    await settle(fixture);
    await settle(fixture);
  };
  const press = async (label: string, within?: Element) => {
    button(label, within).click();
    await done();
  };
  const name = async (value: string) => {
    const field = el().querySelector<HTMLInputElement>('[name=poi-name]')!;
    field.value = value;
    field.dispatchEvent(new Event('input'));
    await done();
  };
  const open = async () => {
    fixture = TestBed.createComponent(PoiPage);
    await done();
  };

  it('brings the map to the home', async () => {
    mine = [poi({ kind: 'home', lon: 7.4, lat: 45.6 })];
    await open();
    await press('Vai a Casa');
    expect(centered).toEqual([[7.4, 45.6]]);
  });

  it('opens where one’s own are, with everything on the map', async () => {
    await open();
    expect(fitted).toEqual([
      [
        [7.31, 45.71],
        [7.31, 45.71],
      ],
    ]);
    expect(onMap.map((p) => p.name)).toEqual(['Synthetic picnic place', 'Second']);
    expect(text(rows()[0])).toContain('Synthetic picnic place Destinazione · 1200 m Bring water');
    expect(text(rows()[0])).not.toContain('Condiviso');
    expect(text(rows()[1])).toContain('Condiviso');
  });

  it('has the weather stations once asked, with their values under the map', async () => {
    await open();
    expect(weather.stations).toEqual([]);
    await press('Cosa mostra la mappa');
    const row = [...el().querySelectorAll('#layers-panel label')].find(
      (l) => text(l) === 'Dati meteo',
    )!;
    row.querySelector('input')!.click();
    await done();
    expect(weather.stations.map((s) => s.id)).toEqual([5]);
    map.place(5);
    await done();
    expect(weather.open).toBe(5);
    expect(text(el().querySelector('app-station-popover'))).toContain('Far station');
    map.place(5);
    await done();
    expect(weather.open).toBeNull();
    expect(el().querySelector('app-station-popover')).toBeNull();
  });

  it('has the webcams at once, each seen under the map', async () => {
    await open();
    map.place('photo');
    await done();
    expect(text(el().querySelector('app-webcam-popover'))).toContain('Synthetic village');
    await press('Chiudi');
    expect(el().querySelector('app-webcam-popover')).toBeNull();
  });

  it('says how to add the first', async () => {
    mine = [];
    await open();
    expect(text()).toContain('Non ne hai ancora');
    expect(rows()).toEqual([]);
  });

  it('says when the list does not come, and asks again', async () => {
    refuse = 503;
    await open();
    expect(text()).toContain('non sono arrivati');
    expect(text()).not.toContain('Non ne hai ancora');
    refuse = null;
    await press('Riprova');
    expect(rows()).toHaveLength(2);
  });

  it('saves a place touched on the map, with the altitude of the terrain', async () => {
    await open();
    map.touch([7.5, 45.6]);
    await done();
    expect(pin).toEqual([7.5, 45.6]);
    await press('Salva un POI qui');
    await name('Synthetic goal');
    await press('Salva POI');
    expect(saved[0]).toMatchObject({
      name: 'Synthetic goal',
      lon: 7.5,
      lat: 45.6,
      altitude_m: 1234,
    });
    expect(pin).toBeNull();
    expect(text()).toContain('«Synthetic goal» è tra i tuoi POI.');
    expect(text(rows()[0])).toContain('Synthetic goal');
  });

  it('saves without waiting for the altitude, nor needing it', async () => {
    altitude = () => new Promise(() => undefined);
    await open();
    map.touch([7.5, 45.6]);
    await done();
    await press('Salva un POI qui');
    await name('Synthetic goal');
    await press('Salva POI');
    expect(saved[0].altitude_m).toBeNull();
  });

  it('brings one of the list on the map, switching one’s own on', async () => {
    await open();
    el().querySelector<HTMLButtonElement>('[aria-label="Centra sulla mappa: Second"]')!.click();
    await done();
    expect(centered).toEqual([[7.31, 45.71]]);
    expect(onMap).toHaveLength(2);
    expect(text(el().querySelector('app-poi-card'))).toContain('Second');
    // Again: they stay on
    el().querySelector<HTMLButtonElement>('[aria-label="Centra sulla mappa: Second"]')!.click();
    await done();
    expect(onMap).toHaveLength(2);
  });

  it('shares only after saying what the others will see', async () => {
    await open();
    answer = false;
    await press('Condividi', rows()[0]);
    expect(questions[0]).toContain('Non condividere casa tua');
    expect(changes).toEqual([]);
    answer = true;
    await press('Condividi', rows()[0]);
    expect(changes).toEqual([
      [
        1,
        {
          name: 'Synthetic picnic place',
          kind: 'destination',
          note: 'Bring water',
          shared: true,
        },
      ],
    ]);
    expect(text(rows()[0])).toContain('Condiviso');
    questions = [];
    await press('Rendi privato', rows()[0]);
    expect(questions).toEqual([]);
    expect(changes.at(-1)![1].shared).toBe(false);
  });

  it('does not offer to share a home', async () => {
    mine = [poi({ kind: 'home' })];
    await open();
    expect(text(rows()[0])).toContain('Casa');
    expect(button('Condividi', rows()[0])).toBeUndefined();
    expect(button('Elimina', rows()[0])).toBeDefined();
  });

  it('edits one in its row, and leaves the sharing as it is', async () => {
    await open();
    await press('Modifica', rows()[1]);
    expect(el().querySelector<HTMLSelectElement>('[name=poi-kind]')!.value).toBe('hut');
    expect(button('Aggiungi foto', rows()[1])).toBeDefined();
    await name('Renamed');
    await press('Salva POI');
    expect(changes).toEqual([[2, { name: 'Renamed', kind: 'hut', note: null, shared: true }]]);
    expect(text(rows()[1])).toContain('Renamed');
    expect(el().querySelector('form')).toBeNull();
  });

  it('deletes after asking, and closes its card', async () => {
    await open();
    el().querySelector<HTMLButtonElement>('[aria-label^="Centra"]')!.click();
    await done();
    const card = () => el().querySelector('app-poi-card')!;
    answer = false;
    await press('Elimina', card());
    expect(deleted).toEqual([]);
    answer = true;
    await press('Elimina', card());
    expect(deleted).toEqual([1]);
    expect(card()).toBeNull();
    expect(rows()).toHaveLength(1);
    expect(onMap).toHaveLength(1);
  });

  it('says before deleting that its photos and posts go too', async () => {
    const post = { id: 1, url: 'https://www.instagram.com/p/SYNTHETIC1/', title: 'Synthetic post' };
    attached = () => ({
      photos: [
        { id: 1, caption: null },
        { id: 2, caption: null },
      ],
      posts: [post],
    });
    await open();
    answer = false;
    await press('Elimina', rows()[0]);
    expect(questions).toEqual([
      'Eliminare il POI «Synthetic picnic place» con 2 foto e 1 post? Non si può annullare.',
    ]);
    expect(deleted).toEqual([]);
    expect(button('Elimina', rows()[0]).disabled).toBe(false);
    attached = () => ({ photos: [], posts: [post] });
    await press('Elimina', rows()[0]);
    expect(questions[1]).toContain('place» con 1 post?');
    attached = () => ({ photos: [], posts: [] });
    await press('Elimina', rows()[0]);
    expect(questions[2]).toContain('place»? Non si può');
    // Not known: it says that there can be some
    attached = () => {
      throw new Error('no answer');
    };
    await press('Elimina', rows()[0]);
    expect(questions[3]).toContain('Se ha foto o post, si eliminano anche quelli.');
  });

  it('keeps the list as it was when a change fails, and says it', async () => {
    await open();
    refuse = 503;
    await press('Elimina', rows()[0]);
    expect(text(rows()[0])).toContain('Non è stato eliminato: il server non risponde');
    await press('Condividi', rows()[0]);
    expect(text(rows()[0])).toContain('Non è stato modificato');
    expect(button('Condividi', rows()[0]).disabled).toBe(false);
    refuse = 404;
    await press('Condividi', rows()[0]);
    expect(text(rows()[0])).toContain('non esiste più');
    expect(rows()).toHaveLength(2);
  });
});
