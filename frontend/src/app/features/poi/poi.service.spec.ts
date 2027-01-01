import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { poi, sharedPoi } from '../../../testing/poi';
import { PoiIn, PoiService } from './poi.service';

describe('PoiService', () => {
  let api: PoiService;
  let backend: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    api = TestBed.inject(PoiService);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  it('lists one’s own and those of the others', async () => {
    const mine = api.mine();
    backend.expectOne({ method: 'GET', url: '/api/poi' }).flush([poi()]);
    expect(await mine).toEqual([poi()]);
    const shared = api.shared();
    backend.expectOne({ method: 'GET', url: '/api/poi/shared' }).flush([sharedPoi()]);
    expect(await shared).toEqual([sharedPoi()]);
  });

  it('asks for the places of OpenStreetMap without saying where, null when there are none', async () => {
    const some = api.places();
    const place = ['node/1', 'hut', 'Synthetic hut', 7.3, 45.7, 2580];
    backend.expectOne({ method: 'GET', url: '/api/places' }).flush({ places: [place] });
    expect(await some).toEqual([place]);
    const none = api.places();
    backend.expectOne('/api/places').flush(null, { status: 204, statusText: 'No Content' });
    expect(await none).toBeNull();
  });

  it('changes only what can change, and deletes', async () => {
    const { name, kind, note } = poi();
    const changed = api.change(1, poi({ shared: true }));
    const request = backend.expectOne({ method: 'PUT', url: '/api/poi/1' });
    expect(request.request.body).toEqual({ name, kind, note, shared: true });
    request.flush(poi({ shared: true }));
    expect((await changed).shared).toBe(true);
    const deleted = api.delete(1);
    backend
      .expectOne({ method: 'DELETE', url: '/api/poi/1' })
      .flush(null, { status: 204, statusText: 'No Content' });
    await deleted;
  });

  it('saves one', async () => {
    const place: PoiIn = {
      name: 'Synthetic picnic place',
      kind: 'destination',
      note: null,
      lon: 7.31,
      lat: 45.71,
      altitude_m: 1200,
      osm_ref: null,
    };
    const saved = api.add(place);
    const request = backend.expectOne({ method: 'POST', url: '/api/poi' });
    expect(request.request.body).toEqual(place);
    request.flush(poi());
    expect(await saved).toEqual(poi());
  });
});
