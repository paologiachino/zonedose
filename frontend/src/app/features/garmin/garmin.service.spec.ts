import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { describeGarminError, GarminService } from './garmin.service';

function httpError(status: number, detail?: string): HttpErrorResponse {
  return new HttpErrorResponse({ status, error: detail ? { detail } : null });
}

describe('describeGarminError', () => {
  it.each([
    [
      httpError(422, 'api_key must be the key shown by Garmin Connect'),
      'save',
      'non sembra una chiave',
    ],
    [httpError(422, 'Garmin refused this key'), 'save', 'Garmin ha rifiutato la chiave:'],
    [httpError(409, 'Garmin refused the key'), 'sync', 'scaduta o è stata revocata'],
    [httpError(502), 'save', 'non è stata salvata'],
    [httpError(502), 'sync', 'Garmin non risponde in questo momento'],
    [httpError(404), 'sync', 'Nessuna chiave Garmin salvata'],
    [httpError(0), 'load', 'Il server non risponde'],
    [httpError(500), 'load', 'Operazione non riuscita'],
    [new Error('anything'), 'save', 'Operazione non riuscita'],
  ] as const)('translates %o while doing %s', (error, action, text) => {
    expect(describeGarminError(error, action)).toContain(text);
  });
});

describe('GarminService', () => {
  let api: GarminService;
  let backend: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    api = TestBed.inject(GarminService);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  it('reads and saves the sharing choice', async () => {
    const choice = { consented_at: null, default_visibility: 'public' };
    const read = api.sharing();
    backend.expectOne({ method: 'GET', url: '/api/garmin/sharing' }).flush(choice);
    expect(await read).toEqual(choice);

    const saved = api.saveSharing(true, 'private');
    const req = backend.expectOne({ method: 'PUT', url: '/api/garmin/sharing' });
    expect(req.request.body).toEqual({ consent: true, default_visibility: 'private' });
    req.flush({ consented_at: '2026-12-08T10:00:00Z', default_visibility: 'private' });
    expect((await saved).default_visibility).toBe('private');
  });

  it('publishes the past activities and says how many changed', async () => {
    const published = api.publishAll();
    backend
      .expectOne({ method: 'POST', url: '/api/garmin/sharing/publish-all' })
      .flush({ changed: 3 });
    expect(await published).toBe(3);
  });

  it('sets the visibility of one activity', async () => {
    const set = api.setVisibility(7, 'public');
    const req = backend.expectOne({ method: 'PATCH', url: '/api/garmin/activities/7' });
    expect(req.request.body).toEqual({ visibility: 'public' });
    req.flush({ id: 7, visibility: 'public' });
    expect((await set).visibility).toBe('public');
  });

  it('asks the similar activities with a limit', async () => {
    const similar = api.similar(7);
    const req = backend.expectOne((r) => r.url === '/api/garmin/activities/7/similar');
    expect(req.request.params.get('limit')).toBe('20');
    req.flush([{ id: 3, same_route: true }]);
    expect(await similar).toEqual([{ id: 3, same_route: true }]);
  });

  it('gives no similar activities for an unknown one', async () => {
    const similar = api.similar(7, 5);
    const req = backend.expectOne('/api/garmin/activities/7/similar?limit=5');
    req.flush(null, { status: 404, statusText: 'Not Found' });
    expect(await similar).toEqual([]);
  });

  it('pages the activities with before', async () => {
    const page = api.activities(30, '2026-11-01T06:30:00+00:00');
    const req = backend.expectOne((r) => r.url === '/api/garmin/activities');
    expect(req.request.params.get('limit')).toBe('30');
    expect(req.request.params.get('before')).toBe('2026-11-01T06:30:00+00:00');
    req.flush([]);
    expect(await page).toEqual([]);
  });

  it('answers null for an activity whose measures are still to be read', async () => {
    const measures = api.measures(42);
    backend
      .expectOne('/api/garmin/activities/42/measures')
      .flush({ detail: 'No measures' }, { status: 404, statusText: 'Not Found' });
    expect(await measures).toBeNull();
  });

  it('answers null for an activity without a track', async () => {
    const track = api.track(42);
    backend
      .expectOne('/api/garmin/activities/42/track')
      .flush({ detail: 'No track for this activity' }, { status: 404, statusText: 'Not Found' });
    expect(await track).toBeNull();
  });

  it('sends the key once, in the body', async () => {
    const saved = api.saveKey('synthetic-key');
    const req = backend.expectOne('/api/garmin/key');
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({ api_key: 'synthetic-key' });
    req.flush({ connected: true });
    await saved;
  });

  it('asks the backend for daily metrics in a range', async () => {
    const rows = api.daily('2026-12-01', '2026-12-07');
    backend.expectOne('/api/garmin/daily?from=2026-12-01&to=2026-12-07').flush([]);
    expect(await rows).toEqual([]);
  });
});
