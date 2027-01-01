import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { plannedRoute, plannedRouteDetail } from '../../../testing/routes';
import { settle } from '../../../testing/settle';
import { SEARCH_DELAY_MS } from '../../shared/search';
import { RouteImport } from './route-import';
import { RoutesPage } from './routes';
import { PlannedRoute } from './routes.service';

@Component({ template: '' })
class Blank {}

describe('RoutesPage', () => {
  let backend: HttpTestingController;
  let harness: RouterTestingHarness;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'routes', component: RoutesPage },
          { path: 'routes/:id', component: Blank },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  const el = () => harness.routeNativeElement as HTMLElement;
  const text = () => el().textContent?.replace(/\s+/g, ' ') ?? '';
  const rows = () => [...el().querySelectorAll<HTMLAnchorElement>('ul[aria-label="Percorsi"] a')];
  const importButton = () =>
    [...el().querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Importa GPX');
  const form = () => harness.fixture.debugElement.query(By.directive(RouteImport));

  async function open(list: PlannedRoute[], url = '/routes', planner = false): Promise<void> {
    harness = await RouterTestingHarness.create(url);
    backend
      .expectOne('/api/routes/planner')
      .flush(
        planner ? { max_leg_m: 100000 } : null,
        planner ? {} : { status: 204, statusText: 'No Content' },
      );
    backend.expectOne('/api/routes').flush(list);
    await settle(harness.fixture);
  }

  it('leads to the map of the points of interest, also with no routes', async () => {
    await open([]);
    const link = [...el().querySelectorAll('a')].find(
      (a) => a.textContent?.trim() === 'Mappa dei POI',
    );
    expect(link?.getAttribute('href')).toBe('/routes/map');
  });

  it('lists each route with its figures and a link', async () => {
    await open([plannedRoute(), plannedRoute({ id: 2, sport: 'other', gain_m: null })]);
    const [first, second] = rows();
    expect(first.getAttribute('href')).toBe('/routes/3');
    const words = first.textContent?.replace(/\s+/g, ' ');
    expect(words).toContain('Synthetic tour');
    expect(words).toContain('Ciclismo');
    expect(words).toContain('4,45 km');
    expect(words).toContain('D+ 50 m');
    expect(second.textContent).toContain('Altro');
    expect(second.textContent).not.toContain('D+');
  });

  it('does not offer to draw a route without a routing engine', async () => {
    await open([plannedRoute()]);
    expect(el().querySelector('a[href="/routes/new"]')).toBeNull();
  });

  it('offers to draw a route, also as the first one', async () => {
    await open([], '/routes', true);
    expect(el().querySelector('a[href="/routes/new"]')?.textContent).toContain('Pianifica');
  });

  it('has the type of a route in the place of its sport', async () => {
    await open([plannedRoute({ type: 'road_biking' })]);
    expect(rows()[0].textContent).toContain('Bici da strada');
    expect(rows()[0].textContent).not.toContain('Ciclismo');
  });

  describe('filters', () => {
    const LIST = [
      plannedRoute({ id: 1, name: 'Giro della Città', type: 'road_biking' }),
      plannedRoute({ id: 2, name: 'Colle in gravel', type: 'gravel_cycling' }),
      plannedRoute({ id: 3, name: 'Giro del lago', type: null }),
      plannedRoute({ id: 4, name: 'Rifugio', sport: 'hiking' }),
    ];
    const ids = () => rows().map((a) => Number(a.getAttribute('href')!.split('/').at(-1)));
    const words = (e: Element) => e.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    const chips = (group: string) => [
      ...el().querySelectorAll<HTMLButtonElement>(`[role="group"][aria-label="${group}"] button`),
    ];
    const press = async (label: string) => {
      [...el().querySelectorAll('button')].find((b) => words(b).startsWith(label))!.click();
      await settle(harness.fixture);
    };
    const field = () => el().querySelector<HTMLInputElement>('input[type="search"]')!;
    const type = (value: string) => {
      field().value = value;
      field().dispatchEvent(new Event('input'));
    };

    afterEach(() => vi.useRealTimers());

    it('offers only the sports there are, with their counts', async () => {
      await open(LIST);
      expect(chips('Sport').map(words)).toEqual(['Tutti 4', 'Ciclismo 3', 'Escursionismo 1']);
      expect(chips('Tipo')).toHaveLength(0);
      expect(text()).not.toContain('Azzera filtri');
    });

    it('filters by sport, then by type, also those without one', async () => {
      await open(LIST);
      await press('Ciclismo');
      expect(ids()).toEqual([1, 2, 3]);
      expect(chips('Tipo').map(words)).toEqual([
        'Tutti i tipi 3',
        'Bici da strada 1',
        'Gravel 1',
        'Non indicato 1',
      ]);
      await press('Gravel');
      expect(ids()).toEqual([2]);
      expect(TestBed.inject(Router).url).toBe('/routes?sport=cycling&type=gravel_cycling');
      await press('Non indicato');
      expect(ids()).toEqual([3]);

      // No choice to make among one kind, and the type of another sport is gone
      await press('Escursionismo');
      expect(ids()).toEqual([4]);
      expect(chips('Tipo')).toHaveLength(0);
      expect(TestBed.inject(Router).url).toBe('/routes?sport=hiking');

      await press('Azzera filtri');
      expect(ids()).toEqual([1, 2, 3, 4]);
      expect(TestBed.inject(Router).url).toBe('/routes');
    });

    it('searches the name as it is typed, together with the sport', async () => {
      await open(LIST, '/routes?sport=cycling');
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      type('gir');
      type('citta giro');
      vi.advanceTimersByTime(SEARCH_DELAY_MS);
      vi.useRealTimers();
      await settle(harness.fixture);
      expect(ids()).toEqual([1]);
      expect(TestBed.inject(Router).url).toBe('/routes?q=citta%20giro&sport=cycling');
    });

    it('starts from the filters in the address', async () => {
      await open(LIST, '/routes?q=giro&sport=cycling&type=none');
      expect(ids()).toEqual([3]);
      expect(field().value).toBe('giro');
    });

    it('ignores a sport or a type that does not exist', async () => {
      await open(LIST, '/routes?sport=constructor&type=nonsense');
      expect(ids()).toEqual([1, 2, 3, 4]);
      expect(text()).not.toContain('Azzera filtri');
    });

    it('says when no route is left, which is not having none', async () => {
      await open(LIST, '/routes?q=nowhere');
      expect(rows()).toHaveLength(0);
      expect(text()).toContain('Nessun percorso con questi filtri.');
      expect(text()).not.toContain('Komoot');
      await press('Azzera filtri');
      expect(rows()).toHaveLength(4);
      expect(field().value).toBe('');
    });

    it('is not there without routes', async () => {
      await open([], '/routes?q=giro');
      expect(field()).toBeNull();
      expect(text()).toContain('Non hai ancora percorsi.');
    });
  });

  it('explains how to export from Komoot when there are none, with the import ready', async () => {
    await open([]);
    expect(text()).toContain('Komoot');
    expect(text()).toContain('GPX');
    expect(text()).toContain('sbloccata');
    expect(form()).toBeTruthy();
    expect(importButton()).toBeUndefined();
  });

  it('opens and closes the import from its button', async () => {
    await open([plannedRoute()]);
    expect(form()).toBeNull();
    expect(importButton()!.getAttribute('aria-expanded')).toBe('false');

    importButton()!.click();
    await settle(harness.fixture);
    expect(form()).toBeTruthy();
    expect(importButton()!.getAttribute('aria-expanded')).toBe('true');

    importButton()!.click();
    await settle(harness.fixture);
    expect(form()).toBeNull();
  });

  it('does not close the import while it is sending', async () => {
    await open([plannedRoute()]);
    importButton()!.click();
    await settle(harness.fixture);
    (form().componentInstance as RouteImport).busy.set(true);
    await settle(harness.fixture);
    expect(importButton()!.disabled).toBe(true);
  });

  it('goes to the route just imported', async () => {
    await open([]);
    (form().componentInstance as RouteImport).imported.emit(plannedRouteDetail());
    await settle(harness.fixture);
    expect(TestBed.inject(Router).url).toBe('/routes/3');
  });

  it('says so when the list cannot be loaded, not that there are none', async () => {
    harness = await RouterTestingHarness.create('/routes');
    // Without an answer there is only no button
    backend.expectOne('/api/routes/planner').flush(null, { status: 500, statusText: 'Error' });
    backend.expectOne('/api/routes').flush(null, { status: 500, statusText: 'Error' });
    await settle(harness.fixture);
    expect(el().querySelector('[role="alert"]')?.textContent).toContain('caricare');
    expect(text()).not.toContain('Komoot');
  });
});
