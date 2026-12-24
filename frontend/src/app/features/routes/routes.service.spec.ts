import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import {
  placeConditions,
  plannedRoute,
  plannedRouteDetail,
  routeConditions,
} from '../../../testing/routes';
import { RoutesService } from './routes.service';

const NOT_FOUND = { status: 404, statusText: 'Not Found' };
const FAILED = { status: 500, statusText: 'Error' };

describe('RoutesService', () => {
  let api: RoutesService;
  let backend: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    api = TestBed.inject(RoutesService);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  it('lists the routes', async () => {
    const list = api.list();
    backend.expectOne({ method: 'GET', url: '/api/routes' }).flush([plannedRoute()]);
    expect(await list).toEqual([plannedRoute()]);
  });

  it('reads one route, null when it is not there', async () => {
    const found = api.get(3);
    backend.expectOne({ method: 'GET', url: '/api/routes/3' }).flush(plannedRouteDetail());
    expect((await found)?.segments).toHaveLength(1);

    const missing = api.get(4);
    backend.expectOne('/api/routes/4').flush(null, NOT_FOUND);
    expect(await missing).toBeNull();
  });

  it('reads the weather of a route, null without a weather service', async () => {
    const answer = routeConditions([placeConditions()]);
    const found = api.conditions(3);
    backend.expectOne({ method: 'GET', url: '/api/routes/3/conditions' }).flush(answer);
    expect(await found).toEqual(answer);

    const none = api.conditions(3);
    backend
      .expectOne('/api/routes/3/conditions')
      .flush(null, { status: 204, statusText: 'No Content' });
    expect(await none).toBeNull();
  });

  it('has a station read', async () => {
    const answer = { read: true, read_at: '2026-12-24T14:20:00Z' };
    const read = api.readStation(1340);
    backend.expectOne({ method: 'POST', url: '/api/routes/stations/1340/read' }).flush(answer);
    expect(await read).toEqual(answer);
  });

  it('imports a file', async () => {
    const imported = api.import({ gpx: '<gpx/>', sport: 'other' });
    const req = backend.expectOne({ method: 'POST', url: '/api/routes' });
    expect(req.request.body).toEqual({ gpx: '<gpx/>', sport: 'other' });
    req.flush(plannedRouteDetail());
    expect((await imported).id).toBe(3);
  });

  it('changes a route', async () => {
    const changed = api.update(3, { sport: 'hiking' });
    const req = backend.expectOne({ method: 'PATCH', url: '/api/routes/3' });
    expect(req.request.body).toEqual({ sport: 'hiking' });
    req.flush(plannedRoute({ sport: 'hiking' }));
    expect((await changed).sport).toBe('hiking');
  });

  it('deletes a route, also one already gone', async () => {
    for (const answer of [{ status: 204, statusText: 'No Content' }, NOT_FOUND]) {
      const deleted = api.delete(3);
      backend.expectOne({ method: 'DELETE', url: '/api/routes/3' }).flush(null, answer);
      await expect(deleted).resolves.toBeUndefined();
    }
    const failed = api.delete(3);
    backend.expectOne('/api/routes/3').flush(null, FAILED);
    await expect(failed).rejects.toThrow();
  });
});
