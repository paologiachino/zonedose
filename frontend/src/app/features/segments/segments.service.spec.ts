import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { activitySegment, proposal, segment, segmentDetail } from '../../../testing/segments';
import { SegmentsService } from './segments.service';

const NOT_FOUND = { status: 404, statusText: 'Not Found' };

describe('SegmentsService', () => {
  let api: SegmentsService;
  let backend: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    api = TestBed.inject(SegmentsService);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  it('lists the segments', async () => {
    const list = api.list();
    backend.expectOne({ method: 'GET', url: '/api/garmin/segments' }).flush([segment()]);
    expect(await list).toEqual([segment()]);
  });

  it('reads one segment, null when it is not there', async () => {
    const found = api.get(7);
    backend.expectOne({ method: 'GET', url: '/api/garmin/segments/7' }).flush(segmentDetail());
    expect((await found)?.ranking).toHaveLength(2);

    const missing = api.get(8);
    backend.expectOne('/api/garmin/segments/8').flush(null, NOT_FOUND);
    expect(await missing).toBeNull();
  });

  it('creates a segment from a stretch', async () => {
    const stretch = { activity_id: 5, from: 10, to: 90, name: 'Synthetic climb' };
    const created = api.create(stretch);
    const req = backend.expectOne({ method: 'POST', url: '/api/garmin/segments' });
    expect(req.request.body).toEqual(stretch);
    req.flush(segmentDetail());
    expect((await created).id).toBe(7);
  });

  it('moves the ends of a segment', async () => {
    const stretch = { activity_id: 5, from: 12, to: 90 };
    const moved = api.moveEnds(7, stretch);
    const req = backend.expectOne({ method: 'PUT', url: '/api/garmin/segments/7/line' });
    expect(req.request.body).toEqual(stretch);
    req.flush(segmentDetail());
    expect((await moved).id).toBe(7);
  });

  it('reads, confirms and dismisses proposals', async () => {
    const list = api.proposals();
    backend
      .expectOne({ method: 'GET', url: '/api/garmin/segments?status=proposed' })
      .flush([proposal()]);
    expect(await list).toEqual([proposal()]);

    const confirmed = api.confirm(20, 'My climb');
    const yes = backend.expectOne({ method: 'PATCH', url: '/api/garmin/segments/20' });
    expect(yes.request.body).toEqual({ status: 'confirmed', name: 'My climb' });
    yes.flush(segment({ id: 20, name: 'My climb' }));
    expect((await confirmed).status).toBe('confirmed');

    const dismissed = api.dismiss(20);
    const no = backend.expectOne({ method: 'PATCH', url: '/api/garmin/segments/20' });
    expect(no.request.body).toEqual({ status: 'dismissed' });
    no.flush(null);
    await dismissed;

    // Already gone is what was asked for
    const gone = api.dismiss(21);
    backend.expectOne('/api/garmin/segments/21').flush(null, NOT_FOUND);
    await gone;
  });

  it('renames a segment', async () => {
    const renamed = api.rename(7, 'New name');
    const req = backend.expectOne({ method: 'PATCH', url: '/api/garmin/segments/7' });
    expect(req.request.body).toEqual({ name: 'New name' });
    req.flush(segment({ name: 'New name' }));
    expect((await renamed).name).toBe('New name');
  });

  it('deletes a segment, also one already gone', async () => {
    const deleted = api.delete(7);
    backend.expectOne({ method: 'DELETE', url: '/api/garmin/segments/7' }).flush(null);
    await deleted;

    const again = api.delete(7);
    backend.expectOne('/api/garmin/segments/7').flush(null, NOT_FOUND);
    await again;
  });

  it('lists the passes of an activity, none when it is not there', async () => {
    const passes = api.ofActivity(5);
    backend.expectOne('/api/garmin/activities/5/segments').flush([activitySegment()]);
    expect(await passes).toEqual([activitySegment()]);

    const missing = api.ofActivity(6);
    backend.expectOne('/api/garmin/activities/6/segments').flush(null, NOT_FOUND);
    expect(await missing).toEqual([]);
  });
});
