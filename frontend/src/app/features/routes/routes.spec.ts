import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { plannedRoute, plannedRouteDetail } from '../../../testing/routes';
import { settle } from '../../../testing/settle';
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

  async function open(list: PlannedRoute[]): Promise<void> {
    harness = await RouterTestingHarness.create('/routes');
    backend.expectOne('/api/routes').flush(list);
    await settle(harness.fixture);
  }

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

  it('has the type of a route in the place of its sport', async () => {
    await open([plannedRoute({ type: 'road_biking' })]);
    expect(rows()[0].textContent).toContain('Bici da strada');
    expect(rows()[0].textContent).not.toContain('Ciclismo');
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
    backend.expectOne('/api/routes').flush(null, { status: 500, statusText: 'Error' });
    await settle(harness.fixture);
    expect(el().querySelector('[role="alert"]')?.textContent).toContain('caricare');
    expect(text()).not.toContain('Komoot');
  });
});
