import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { provideFakeSession, USERS } from '../../../testing/fake-session';
import { routes } from '../../app.routes';
import { GarminActivity, GarminTrack } from '../garmin/garmin.service';
import { PAGE_SIZE } from './activities';
import { TrackMapRenderer } from './track-map';

/** A synthetic activity. */
function activity(
  id: number,
  start: string,
  overrides: Partial<GarminActivity> = {},
): GarminActivity {
  return {
    id,
    name: `Synthetic run ${id}`,
    type: 'running',
    start_time: start,
    duration_s: 3120,
    distance_m: 10000,
    elevation_gain_m: 80,
    average_hr: 148,
    max_hr: 171,
    calories: 650,
    start_lat: 45.07,
    start_lon: 7.68,
    has_track: true,
    ...overrides,
  };
}

const TRACK: GarminTrack = {
  activity_id: 1,
  started_at: '2026-11-01T06:30:00Z',
  coordinates: [
    [7.68, 45.07],
    [7.681, 45.071],
    [7.682, 45.072],
  ],
  seconds: [0, 60, 125],
  altitude_m: [240, null, 242],
  heart_rate: [140, 150, null],
};

async function settle(harness: RouterTestingHarness): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await Promise.resolve();
  }
  await harness.fixture.whenStable();
}

describe('activities pages', () => {
  let backend: HttpTestingController;
  let harness: RouterTestingHarness;
  let drawn: [number, number][][];

  beforeEach(() => {
    drawn = [];
    const [session] = provideFakeSession(USERS.active);
    TestBed.configureTestingModule({
      providers: [
        session,
        provideRouter(routes, withComponentInputBinding()),
        provideHttpClient(),
        provideHttpClientTesting(),
        // No real map in jsdom: record what would be drawn
        {
          provide: TrackMapRenderer,
          useValue: {
            render: async (_element: HTMLElement, coordinates: [number, number][]) => {
              drawn.push(coordinates);
              return () => undefined;
            },
          },
        },
      ],
    });
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  async function openList(first: GarminActivity[]): Promise<HTMLElement> {
    harness = await RouterTestingHarness.create();
    const navigation = harness.navigateByUrl('/activities');
    await settle(harness);
    backend
      .expectOne((r) => r.url === '/api/garmin/activities' && !r.params.has('before'))
      .flush(first);
    await navigation;
    await settle(harness);
    return harness.routeNativeElement as HTMLElement;
  }

  it('lists the activities with distance, duration, pace and heart rate', async () => {
    const page = await openList([activity(1, '2026-11-01T06:30:00Z')]);

    const text = page.textContent ?? '';
    expect(text).toContain('Synthetic run 1');
    expect(text).toContain('10,00 km');
    expect(text).toContain('52:00');
    expect(text).toContain('5:12 /km');
    expect(text).toContain('148 bpm');
    expect(page.querySelector('a[href="/activities/1"]')).toBeTruthy();
  });

  it('points to the Garmin page when there is nothing yet', async () => {
    const page = await openList([]);

    expect(page.textContent).toContain('Ancora nessuna attività');
    expect(page.querySelector('a[href="/garmin"]')).toBeTruthy();
  });

  it('loads older activities from the start time of the last one', async () => {
    const first = Array.from({ length: PAGE_SIZE }, (_, i) =>
      activity(100 - i, new Date(Date.UTC(2026, 10, 30 - i, 7)).toISOString()),
    );
    const page = await openList(first);

    [...page.querySelectorAll('button')]
      .find((b) => b.textContent?.includes('precedenti'))!
      .click();
    await settle(harness);
    const req = backend.expectOne(
      (r) => r.url === '/api/garmin/activities' && r.params.has('before'),
    );
    expect(req.request.params.get('before')).toBe(first.at(-1)!.start_time);
    req.flush([activity(1, '2026-10-01T07:00:00Z')]);
    await settle(harness);

    expect(page.querySelectorAll('li')).toHaveLength(PAGE_SIZE + 1);
    expect(
      [...page.querySelectorAll('button')].some((b) => b.textContent?.includes('precedenti')),
    ).toBe(false);
  });

  it('opens an activity with the summary from the list and draws its track', async () => {
    const page = await openList([activity(1, '2026-11-01T06:30:00Z')]);

    await TestBed.inject(Router).navigateByUrl('/activities/1', {
      state: { activity: activity(1, '2026-11-01T06:30:00Z') },
    });
    await settle(harness);
    backend.expectOne('/api/garmin/activities/1/track').flush(TRACK);
    await settle(harness);
    await settle(harness);

    const detail = harness.routeNativeElement as HTMLElement;
    expect(detail.querySelector('h1')?.textContent).toContain('Synthetic run 1');
    expect(detail.textContent).toContain('10,00 km');
    expect(detail.textContent).toContain('148 bpm');
    expect(drawn).toEqual([TRACK.coordinates]);
    expect(page).toBeTruthy();
  });

  it('measures the track when opened directly, and explains a missing track', async () => {
    harness = await RouterTestingHarness.create();
    void harness.navigateByUrl('/activities/1');
    await settle(harness);
    backend.expectOne('/api/garmin/activities/1/track').flush(TRACK);
    await settle(harness);
    let detail = harness.routeNativeElement as HTMLElement;
    expect(detail.textContent).toContain('2:05');
    expect(detail.textContent).toContain('145 bpm');

    void harness.navigateByUrl('/activities/2');
    await settle(harness);
    backend
      .expectOne('/api/garmin/activities/2/track')
      .flush({ detail: 'No track' }, { status: 404, statusText: 'Not Found' });
    await settle(harness);
    detail = harness.routeNativeElement as HTMLElement;
    expect(detail.textContent).toContain('Nessun percorso GPS');
  });
});
