import { noPoi } from '../../../testing/poi';
import { laps } from '../../../testing/laps';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { provideFakeSession, USERS } from '../../../testing/fake-session';
import { fakeWebcams } from '../../../testing/webcams';
import { routes } from '../../app.routes';
import { ChartRenderer } from '../../shared/charts/chart-renderer';
import { FakeChartRenderer } from '../../shared/charts/fake-chart-renderer';
import { SEARCH_DELAY_MS } from '../../shared/search';
import {
  GarminActivity,
  GarminActivityDetail,
  GarminService,
  GarminSharing,
  GarminSport,
  GarminTrack,
} from '../garmin/garmin.service';
import { GarminStatusStore } from '../garmin/garmin-status.store';
import { PAGE_SIZE } from './activities';
import { TrackMapRenderer } from './track-map';
import { RoutesService } from '../routes/routes.service';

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
    sport: 'running',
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
    visibility: 'private',
    ...overrides,
  };
}

/** The detail of a synthetic run with a power meter. */
function detail(id: number): GarminActivityDetail {
  return {
    activity: activity(id, '2026-11-01T06:30:00Z'),
    durations: { moving_s: 3000, elapsed_s: 3200 },
    elevation: { loss_m: 78, min_m: 230, max_m: 310 },
    speed: { average_mps: 3.2, max_mps: 4.8, grade_adjusted_mps: 3.3333333 },
    cadence: { run_average_spm: 172, run_max_spm: 190, bike_average_rpm: null, bike_max_rpm: null },
    running_dynamics: {
      stride_length_cm: 116.2,
      ground_contact_ms: 245,
      vertical_oscillation_cm: null,
      vertical_ratio: null,
    },
    power: {
      average_w: 260,
      max_w: 480,
      normalized_w: 272,
      training_stress_score: null,
      intensity_factor: null,
      curve: [
        { seconds: 5, watts: 450 },
        { seconds: 1200, watts: 275 },
      ],
    },
    training: {
      aerobic_effect: 3.4,
      anaerobic_effect: 1.2,
      effect_label: 'TEMPO',
      load: 145,
      vo2max: 53,
    },
    hr_zones_s: [300, 900, 1200, 500, 100],
    power_zones_s: null,
    respiration_avg: null,
    body_battery_change: -12,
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
  distance_m: [0, 200, 400],
  speed_mps: [3.3, 3.4, 3.2],
  power_w: [250, 260, 270],
  cadence_rpm: [85, 86, 85.5],
};

const SPORTS: GarminSport[] = [
  {
    sport: 'running',
    count: 12,
    types: [
      { type: 'running', count: 9 },
      { type: 'trail_running', count: 3 },
    ],
  },
  { sport: 'cycling', count: 4, types: [{ type: 'road_biking', count: 4 }] },
];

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
  let highlights: unknown[];
  let positions: unknown[];
  let overTrack: (index: number | null) => void;
  let chartFake: FakeChartRenderer;
  /** The consent the visibility switch and the list read; its own requests are tested elsewhere. */
  let sharing: GarminSharing;

  beforeEach(() => {
    localStorage.clear();
    drawn = [];
    highlights = [];
    positions = [];
    harness = undefined!;
    const [session] = provideFakeSession(USERS.active);
    TestBed.configureTestingModule({
      providers: [
        fakeWebcams(),
        session,
        provideRouter(routes, withComponentInputBinding()),
        provideHttpClient(),
        provideHttpClientTesting(),
        // No real chart in jsdom either
        { provide: ChartRenderer, useFactory: () => (chartFake = new FakeChartRenderer()) },
        // No real map in jsdom: record what would be drawn
        {
          provide: TrackMapRenderer,
          useValue: {
            render: async (
              _element: HTMLElement,
              coordinates: [number, number][],
              onHover: (index: number | null) => void,
            ) => {
              overTrack = onHover;
              drawn.push(coordinates);
              return {
                highlight: (range: unknown) => highlights.push(range),
                position: (index: unknown) => positions.push(index),
                setStyle: async () => true,
                setMode: () => undefined,

                pois: () => undefined,
                newPlace: () => undefined,
                touchTrack: () => undefined,
                centre: () => undefined,
                segments: () => undefined,
                places: () => undefined,
                remove: () => undefined,
              };
            },
          },
        },
      ],
    });
    backend = TestBed.inject(HttpTestingController);
    vi.spyOn(TestBed.inject(RoutesService), 'planner').mockResolvedValue(true);
    // The sidebar frame asks the Garmin status itself: keep that request out of these tests
    vi.spyOn(TestBed.inject(GarminStatusStore), 'load').mockResolvedValue(undefined);
    sharing = { consented_at: '2026-12-08T10:00:00Z', default_visibility: 'public' };
    vi.spyOn(TestBed.inject(GarminService), 'sharing').mockImplementation(() =>
      Promise.resolve(sharing),
    );
  });

  afterEach(() => {
    noPoi(backend);
    backend.verify();
  });

  /** The list request now pending, checked to be a first page. */
  function listRequest() {
    return backend.expectOne((r) => r.url === '/api/garmin/activities' && !r.params.has('before'));
  }

  async function openList(
    first: GarminActivity[],
    url = '/activities',
    sports: GarminSport[] = SPORTS,
  ): Promise<HTMLElement> {
    harness = await RouterTestingHarness.create();
    const navigation = harness.navigateByUrl(url);
    await settle(harness);
    backend.expectOne('/api/garmin/sports').flush(sports);
    listRequest().flush(first);
    await navigation;
    await settle(harness);
    return harness.routeNativeElement as HTMLElement;
  }

  function button(page: HTMLElement, text: string): HTMLButtonElement {
    return [...page.querySelectorAll('button')].find((b) => b.textContent?.includes(text))!;
  }

  /** The second row of filters: "Tutti i tipi", then the Garmin types of the chosen sport. */
  function typeButtons(page: HTMLElement): HTMLButtonElement[] {
    return [
      ...page.querySelectorAll<HTMLButtonElement>('[role="group"][aria-label="Tipo"] button'),
    ];
  }

  function pressed(page: HTMLElement): boolean[] {
    return typeButtons(page).map((b) => b.getAttribute('aria-pressed') === 'true');
  }

  it('lists the activities with their sport, distance, duration, pace and heart rate', async () => {
    const page = await openList([
      activity(1, '2026-11-01T06:30:00Z'),
      activity(2, '2026-10-30T06:30:00Z', {
        name: 'Synthetic ride',
        type: 'road_biking',
        sport: 'cycling',
        distance_m: 36000,
        duration_s: 3600,
      }),
    ]);

    const [run, ride] = [...page.querySelectorAll('main li')].map((li) => li.textContent ?? '');
    expect(run).toContain('Synthetic run 1');
    expect(run).toContain('Corsa');
    expect(run).toContain('10,00 km');
    expect(run).toContain('52:00');
    expect(run).toContain('5:12 /km');
    expect(run).toContain('148 bpm');
    expect(ride).toContain('Ciclismo');
    expect(ride).toContain('36,0 km/h');
    expect(ride).not.toContain('/km');
    expect(page.querySelector('a[href="/activities/1"]')).toBeTruthy();
  });

  it('shows the sports with their counts, and filters by sport and then by type', async () => {
    const page = await openList([activity(1, '2026-11-01T06:30:00Z')]);
    expect(button(page, 'Tutti').textContent).toContain('16');
    expect(button(page, 'Corsa').textContent).toContain('12');
    expect(typeButtons(page)).toEqual([]);

    button(page, 'Corsa').click();
    await settle(harness);
    const bySport = listRequest();
    expect(bySport.request.params.get('sport')).toBe('running');
    bySport.flush([]);
    await settle(harness);
    expect(page.textContent).toContain('Nessuna attività con questi filtri');
    expect(button(page, 'Corsa').getAttribute('aria-pressed')).toBe('true');

    // Running has two Garmin types: a button for each appears, none chosen yet
    expect(typeButtons(page).map((b) => b.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      'Tutti i tipi 12',
      'Corsa 9',
      'Trail 3',
    ]);
    expect(pressed(page)).toEqual([true, false, false]);

    typeButtons(page)[2].click();
    await settle(harness);
    const byType = listRequest();
    expect([byType.request.params.get('sport'), byType.request.params.get('type')]).toEqual([
      'running',
      'trail_running',
    ]);
    byType.flush([]);
    await settle(harness);
    expect(TestBed.inject(Router).url).toBe('/activities?sport=running&type=trail_running');
    expect(pressed(page)).toEqual([false, false, true]);

    // Back to every type, still in the same sport
    typeButtons(page)[0].click();
    await settle(harness);
    const back = listRequest();
    expect(back.request.params.get('sport')).toBe('running');
    expect(back.request.params.has('type')).toBe(false);
    back.flush([]);
    await settle(harness);
  });

  it('offers no type buttons for a sport with a single type', async () => {
    const page = await openList([], '/activities?sport=cycling');
    expect(button(page, 'Ciclismo').getAttribute('aria-pressed')).toBe('true');
    expect(typeButtons(page)).toEqual([]);
  });

  it('forgets the type when another sport is chosen', async () => {
    const page = await openList([], '/activities?sport=running&type=trail_running');
    expect(pressed(page)).toEqual([false, false, true]);

    button(page, 'Ciclismo').click();
    await settle(harness);
    const req = listRequest();
    expect(req.request.params.get('sport')).toBe('cycling');
    expect(req.request.params.has('type')).toBe(false);
    req.flush([]);
    await settle(harness);
  });

  it('searches the titles once typing pauses', async () => {
    const page = await openList([activity(1, '2026-11-01T06:30:00Z')]);
    const input = page.querySelector<HTMLInputElement>('#activity-search')!;

    for (const text of ['ri', 'ripe', 'ripetute']) {
      input.value = text;
      input.dispatchEvent(new Event('input'));
    }
    await new Promise((resolve) => setTimeout(resolve, SEARCH_DELAY_MS + 50));
    await settle(harness);

    const req = listRequest();
    expect(req.request.params.get('q')).toBe('ripetute');
    req.flush([]);
    await settle(harness);
  });

  it('filters by period, with two dates when chosen, and keeps the filters in the address', async () => {
    const page = await openList([], '/activities?period=custom&from=2026-03-01&to=2026-03-31');
    expect(page.querySelector<HTMLInputElement>('#activity-from')!.value).toBe('2026-03-01');

    const period = page.querySelector<HTMLSelectElement>('#activity-period')!;
    period.value = 'year';
    period.dispatchEvent(new Event('change'));
    await settle(harness);
    const byYear = listRequest();
    expect(byYear.request.params.get('from')).toBe(`${new Date().getFullYear()}-01-01`);
    expect(byYear.request.params.has('to')).toBe(false);
    byYear.flush([]);
    await settle(harness);
    expect(page.querySelector('#activity-from')).toBeNull();

    button(page, 'Azzera filtri').click();
    await settle(harness);
    const cleared = listRequest();
    expect(cleared.request.params.keys()).toEqual(['limit']);
    cleared.flush([]);
    await settle(harness);
  });

  it('asks the period filter from the address on opening', async () => {
    harness = await RouterTestingHarness.create();
    void harness.navigateByUrl('/activities?period=custom&from=2026-03-01&to=2026-03-31&q=lungo');
    await settle(harness);
    backend.expectOne('/api/garmin/sports').flush(SPORTS);
    const req = listRequest();
    expect([
      req.request.params.get('from'),
      req.request.params.get('to'),
      req.request.params.get('q'),
    ]).toEqual(['2026-03-01', '2026-03-31', 'lungo']);
    req.flush([]);
    await settle(harness);
  });

  it('points to the Garmin page when there is nothing yet', async () => {
    const page = await openList([], '/activities', []);

    expect(page.textContent).toContain('Ancora nessuna attività');
    expect(page.querySelector('a[href="/profile"]')).toBeTruthy();
    expect(page.querySelector('[aria-label=Filtri]')).toBeNull();
  });

  it('loads older activities from the start time of the last one, with the same filters', async () => {
    const first = Array.from({ length: PAGE_SIZE }, (_, i) =>
      activity(100 - i, new Date(Date.UTC(2026, 10, 30 - i, 7)).toISOString()),
    );
    const page = await openList(first, '/activities?sport=running');

    button(page, 'precedenti').click();
    await settle(harness);
    const req = backend.expectOne(
      (r) => r.url === '/api/garmin/activities' && r.params.has('before'),
    );
    expect(req.request.params.get('before')).toBe(first.at(-1)!.start_time);
    expect(req.request.params.get('sport')).toBe('running');
    req.flush([activity(1, '2026-10-01T07:00:00Z')]);
    await settle(harness);

    expect(page.querySelectorAll('main li')).toHaveLength(PAGE_SIZE + 1);
    expect(button(page, 'precedenti')).toBeUndefined();
  });

  function tick(page: HTMLElement, id: number): HTMLInputElement {
    return page.querySelector<HTMLInputElement>(`input[type="checkbox"][value="${id}"]`)!;
  }

  function compareLink(page: HTMLElement): HTMLAnchorElement | undefined {
    return [...page.querySelectorAll('a')].find((a) => a.textContent?.trim() === 'Confronta');
  }

  it('filters with the shared chip groups, counts included', async () => {
    const page = await openList([activity(1, '2026-11-01T06:30:00Z')], '/activities?sport=running');
    const sports = page.querySelector('app-chip-group [role=group][aria-label=Sport]')!;
    const on = sports.querySelector('button[aria-pressed=true]')!;
    expect(on.textContent?.replace(/\s+/g, ' ').trim()).toBe('Corsa 12');
    expect(on.classList).toContain('bg-navy');
    expect(page.querySelector('app-chip-group [role=group][aria-label=Tipo]')).not.toBeNull();
    expect(page.querySelector('section[aria-label=Filtri]')?.closest('app-card')).not.toBeNull();
    expect(page.querySelector('#activity-search')?.classList).toContain('bg-paper');
  });

  it('shows the list in one card, each figure with its label', async () => {
    const page = await openList([
      activity(1, '2026-11-01T06:30:00Z'),
      activity(2, '2026-10-30T06:30:00Z', { type: 'road_biking', sport: 'cycling' }),
    ]);
    const list = page.querySelector('main ul')!;
    expect(list.classList).toContain('rounded-2xl');
    expect(list.classList).toContain('divide-hairline');
    const [run, ride] = [...list.querySelectorAll(':scope > li')];
    const labels = (li: Element) =>
      [...li.querySelectorAll('dt')].map((d) => [
        d.textContent?.trim(),
        d.classList.contains('sr-only'),
      ]);
    expect(labels(run)).toEqual([
      ['Distanza', false],
      ['Durata', false],
      ['Passo', false],
      ['FC media', false],
    ]);
    expect(labels(ride).map(([l]) => l)).toContain('Velocità media');
    // One width for every figure, so the columns line up from row to row
    for (const d of list.querySelectorAll('dl > div')) {
      expect(d.classList).toContain('sm:w-24');
    }
  });

  it('names each activity in navy bold, wrapping, with a pearl sport badge', async () => {
    const page = await openList([activity(1, '2026-11-01T06:30:00Z')]);
    const row = page.querySelector('main ul > li')!;
    const name = [...row.querySelectorAll('span')].find(
      (s) => s.textContent?.trim() === 'Synthetic run 1',
    )!;
    // A flex item shrinks below its longest word only with min-w-0, and a word
    // with no spaces breaks only with wrap-anywhere
    for (const c of ['font-bold', 'text-navy', 'min-w-0', 'wrap-anywhere']) {
      expect(name.classList).toContain(c);
    }
    const badge = [...row.querySelectorAll('span')].find((s) => s.textContent?.trim() === 'Corsa');
    expect(badge?.classList).toContain('bg-pearl');
    expect(page.querySelector('main')!.innerHTML).not.toMatch(/slate-|indigo-|red-|truncate/);
  });

  it('tints a row chosen for comparison and draws the compare bar on navy', async () => {
    const page = await openList([
      activity(1, '2026-10-01T06:30:00Z'),
      activity(2, '2026-11-01T06:30:00Z'),
    ]);
    tick(page, 1).click();
    await settle(harness);
    expect(tick(page, 1).closest('li')?.classList).toContain('bg-chosen');
    expect(tick(page, 2).closest('li')?.classList).not.toContain('bg-chosen');
    const bar = page.querySelector('section[aria-label=Selezione]')!;
    expect(bar.classList).toContain('bg-navy');
    const picked = [...bar.querySelectorAll('span.font-bold')][0];
    expect(picked.classList).toContain('min-w-0');
    expect(picked.classList).toContain('wrap-anywhere');
    expect(bar.classList).toContain('text-white');
    expect(bar.querySelector('button[aria-label^=Togli]')?.classList).toContain('border-white/16');
    tick(page, 2).click();
    await settle(harness);
    const go = compareLink(page)!;
    expect(go.classList).toContain('bg-coral');
    expect(go.classList).toContain('text-navy');
  });

  it('draws the compare-with bar on navy, Annulla on navy', async () => {
    const page = await openList([activity(1, '2026-10-01T06:30:00Z')], '/activities?compare=9');
    backend.expectOne('/api/garmin/activities/9').flush(detail(9));
    await settle(harness);
    const bar = page.querySelector('section[aria-label=Confronto]')!;
    expect(bar.classList).toContain('bg-navy');
    expect(button(page, 'Annulla').classList).toContain('border-white/16');
  });

  it('compares two ticked activities, newer first, and refuses a third', async () => {
    const page = await openList([
      activity(1, '2026-10-01T06:30:00Z'),
      activity(2, '2026-11-01T06:30:00Z'),
      activity(3, '2026-09-01T06:30:00Z'),
    ]);
    expect(compareLink(page)).toBeUndefined();

    tick(page, 1).click();
    await settle(harness);
    expect(compareLink(page)).toBeUndefined();
    tick(page, 2).click();
    await settle(harness);
    expect(compareLink(page)?.getAttribute('href')).toBe('/activities/compare?a=2&b=1');
    expect(tick(page, 3).disabled).toBe(true);

    tick(page, 2).click();
    await settle(harness);
    expect(compareLink(page)).toBeUndefined();
    expect(tick(page, 3).disabled).toBe(false);
  });

  it('keeps the ticks across a filter change and older pages', async () => {
    const first = Array.from({ length: PAGE_SIZE }, (_, i) =>
      activity(100 - i, new Date(Date.UTC(2026, 10, 30 - i, 7)).toISOString()),
    );
    const page = await openList(first);
    tick(page, 100).click();
    await settle(harness);

    button(page, 'precedenti').click();
    await settle(harness);
    backend
      .expectOne((r) => r.url === '/api/garmin/activities' && r.params.has('before'))
      .flush([activity(1, '2026-10-01T07:00:00Z')]);
    await settle(harness);
    expect(tick(page, 100).checked).toBe(true);

    button(page, 'Ciclismo').click();
    await settle(harness);
    listRequest().flush([activity(7, '2026-08-01T07:00:00Z', { sport: 'cycling' })]);
    await settle(harness);
    expect(page.textContent).toContain('Synthetic run 100');
    tick(page, 7).click();
    await settle(harness);
    expect(compareLink(page)?.getAttribute('href')).toBe('/activities/compare?a=100&b=7');
  });

  it('compares with a fixed activity in compare mode, keeping it across filters', async () => {
    harness = await RouterTestingHarness.create();
    void harness.navigateByUrl('/activities?compare=5');
    await settle(harness);
    backend.expectOne('/api/garmin/sports').flush(SPORTS);
    listRequest().flush([activity(5, '2026-11-05T06:30:00Z'), activity(3, '2026-11-01T06:30:00Z')]);
    backend.expectOne('/api/garmin/activities/5').flush(detail(5));
    await settle(harness);
    const page = harness.routeNativeElement as HTMLElement;
    expect(page.textContent).toContain('Confronta con: Synthetic run 5');
    expect(tick(page, 5)).toBeNull();

    button(page, 'Corsa').click();
    await settle(harness);
    listRequest().flush([activity(3, '2026-11-01T06:30:00Z')]);
    await settle(harness);
    expect(TestBed.inject(Router).url).toContain('compare=5');

    tick(page, 3).click();
    await settle(harness);
    // detail(5) starts 2026-11-01T06:30, as 3 does: the fixed activity stays a
    expect(TestBed.inject(Router).url).toBe('/activities/compare?a=5&b=3');
    // The comparison page now asks for both activities: not this test's concern
    backend.match((r) => r.url.startsWith('/api/garmin/activities/'));
  });

  async function openCompareMode(
    url: string,
    list: GarminActivity[],
    pinned: (req: ReturnType<HttpTestingController['expectOne']>) => void,
  ): Promise<HTMLElement> {
    harness = await RouterTestingHarness.create();
    void harness.navigateByUrl(url);
    await settle(harness);
    backend.expectOne('/api/garmin/sports').flush(SPORTS);
    listRequest().flush(list);
    pinned(backend.expectOne('/api/garmin/activities/5'));
    await settle(harness);
    return harness.routeNativeElement as HTMLElement;
  }

  it('puts a newer ticked activity as a, even in compare mode', async () => {
    const page = await openCompareMode(
      '/activities?compare=5',
      [activity(9, '2026-12-01T06:30:00Z')],
      (r) => r.flush(detail(5)),
    );
    tick(page, 9).click();
    await settle(harness);
    expect(TestBed.inject(Router).url).toBe('/activities/compare?a=9&b=5');
    backend.match((r) => r.url.startsWith('/api/garmin/activities/'));
  });

  it('says when the activity to compare with is missing, and keeps saying it', async () => {
    const page = await openCompareMode(
      '/activities?compare=5',
      [activity(3, '2026-11-01T06:30:00Z')],
      (r) => r.flush({ detail: 'No such activity' }, { status: 404, statusText: 'Not Found' }),
    );
    expect(page.textContent).toContain("L'attività da confrontare non è stata trovata");
    expect(page.textContent).not.toContain("Caricamento dell'attività da confrontare");

    button(page, 'Corsa').click();
    await settle(harness);
    listRequest().flush([activity(3, '2026-11-01T06:30:00Z')]);
    await settle(harness);
    expect(page.textContent).toContain("L'attività da confrontare non è stata trovata");
    expect(button(page, 'Annulla')).toBeDefined();
  });

  it('keeps compare mode when the filters are cleared', async () => {
    const page = await openCompareMode(
      '/activities?compare=5&sport=running',
      [activity(3, '2026-11-01T06:30:00Z')],
      (r) => r.flush(detail(5)),
    );
    button(page, 'Azzera filtri').click();
    await settle(harness);
    listRequest().flush([]);
    await settle(harness);
    expect(TestBed.inject(Router).url).toBe('/activities?compare=5');
  });

  it('ignores a failure of the activity to compare with once compare mode is left', async () => {
    let pending: ReturnType<HttpTestingController['expectOne']> | undefined;
    const page = await openCompareMode(
      '/activities?compare=5',
      [activity(3, '2026-11-01T06:30:00Z')],
      (r) => (pending = r),
    );
    button(page, 'Annulla').click();
    await settle(harness);
    listRequest().flush([activity(3, '2026-11-01T06:30:00Z')]);
    pending!.flush({ detail: 'Server error' }, { status: 500, statusText: 'Server Error' });
    await settle(harness);
    expect(page.querySelector('[role="alert"]')).toBeNull();
  });

  it('treats a compare value that is not an id as no compare mode', async () => {
    for (const url of [
      '/activities?compare=abc',
      '/activities?compare=',
      '/activities?compare=-3',
    ]) {
      harness = undefined!;
      TestBed.resetTestingModule();
      const [session] = provideFakeSession(USERS.active);
      TestBed.configureTestingModule({
        providers: [
          session,
          provideRouter(routes, withComponentInputBinding()),
          provideHttpClient(),
          provideHttpClientTesting(),
        ],
      });
      backend = TestBed.inject(HttpTestingController);
      vi.spyOn(TestBed.inject(GarminStatusStore), 'load').mockResolvedValue(undefined);
      vi.spyOn(TestBed.inject(GarminService), 'sharing').mockResolvedValue(sharing);
      const page = await openList([activity(3, '2026-11-01T06:30:00Z')], url);
      expect(page.textContent).not.toContain('Confronta con');
      backend.verify();
    }
  });

  it('unticks a pick that the filters hide', async () => {
    const page = await openList([
      activity(1, '2026-10-01T06:30:00Z'),
      activity(2, '2026-11-01T06:30:00Z'),
    ]);
    tick(page, 1).click();
    tick(page, 2).click();
    await settle(harness);
    button(page, 'Ciclismo').click();
    await settle(harness);
    listRequest().flush([activity(7, '2026-08-01T07:00:00Z', { sport: 'cycling' })]);
    await settle(harness);
    expect(tick(page, 7).disabled).toBe(true);

    page.querySelector<HTMLButtonElement>('button[aria-label="Togli Synthetic run 1"]')!.click();
    await settle(harness);
    expect(tick(page, 7).disabled).toBe(false);
  });

  it('leaves compare mode', async () => {
    harness = await RouterTestingHarness.create();
    void harness.navigateByUrl('/activities?compare=5');
    await settle(harness);
    backend.expectOne('/api/garmin/sports').flush(SPORTS);
    listRequest().flush([activity(3, '2026-11-01T06:30:00Z')]);
    backend.expectOne('/api/garmin/activities/5').flush(detail(5));
    await settle(harness);
    const page = harness.routeNativeElement as HTMLElement;

    button(page, 'Annulla').click();
    await settle(harness);
    listRequest().flush([activity(3, '2026-11-01T06:30:00Z')]);
    await settle(harness);
    expect(TestBed.inject(Router).url).toBe('/activities');
    expect(page.textContent).not.toContain('Confronta con:');
  });

  async function openDetail(
    id: number,
    found: GarminActivityDetail | null,
    track: GarminTrack | null,
  ) {
    harness ??= await RouterTestingHarness.create();
    void harness.navigateByUrl(`/activities/${id}`);
    await settle(harness);
    const notFound = { status: 404, statusText: 'Not Found' };
    const one = backend.expectOne(`/api/garmin/activities/${id}`);
    if (found) {
      one.flush(found);
    } else {
      one.flush({ detail: 'No such activity' }, notFound);
    }
    const t = backend.expectOne(`/api/garmin/activities/${id}/track`);
    if (track) {
      t.flush(track);
    } else {
      t.flush({ detail: 'No track' }, notFound);
    }
    await settle(harness);
    if (found && !track) {
      backend
        .expectOne(`/api/garmin/activities/${id}/measures`)
        .flush({ detail: 'No measures' }, notFound);
    }
    if (found) {
      backend.expectOne(`/api/garmin/activities/${id}/laps`).flush(laps(0, { activity_id: id }));
      backend.expectOne(`/api/attachments/activity/${id}`).flush({ photos: [], posts: [] });
    }
    await settle(harness);
    return harness.routeNativeElement as HTMLElement;
  }

  it('titles the list through the page header', async () => {
    const page = await openList([activity(1, '2026-05-01T08:00:00Z')]);
    expect(page.querySelectorAll('h1')).toHaveLength(1);
    expect(page.querySelector('app-page-header h1')?.textContent).toContain('Attività');
  });

  it('marks private activities with a lock', async () => {
    const page = await openList([
      activity(1, '2026-11-02T06:30:00Z', { visibility: 'private' }),
      activity(2, '2026-11-01T06:30:00Z', { visibility: 'public' }),
    ]);
    const [privat, publik] = [...page.querySelectorAll('ul.divide-y > li')];
    expect(privat.querySelector('[data-lock]')).not.toBeNull();
    expect(privat.querySelector('.sr-only[data-lock]')?.textContent).toContain('Privata');
    expect(publik.querySelector('[data-lock]')).toBeNull();
  });

  it('says when sharing is off, with a link to turn it on', async () => {
    sharing = { consented_at: null, default_visibility: 'public' };
    const page = await openList([activity(1, '2026-11-02T06:30:00Z')]);
    expect(page.textContent).toContain('Condivisione disattivata: nessuno vede le tue attività.');
    const link = [...page.querySelectorAll('a')].find((l) => l.textContent?.trim() === 'Attiva')!;
    expect(link.getAttribute('href')).toBe('/profile');
  });

  it('says nothing about sharing once it is on', async () => {
    const page = await openList([activity(1, '2026-11-02T06:30:00Z')]);
    expect(page.textContent).not.toContain('Condivisione disattivata');
  });

  it('keeps the list when the sharing choice cannot be read', async () => {
    vi.mocked(TestBed.inject(GarminService).sharing).mockRejectedValue(new Error('unreachable'));
    const page = await openList([activity(1, '2026-11-02T06:30:00Z')]);
    expect(page.textContent).not.toContain('Condivisione disattivata');
    expect(page.querySelectorAll('ul.divide-y > li')).toHaveLength(1);
  });

  it('puts the visibility switch on the activity page', async () => {
    const page = await openDetail(1, detail(1), TRACK);
    const privat = [...page.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Privata',
    );
    expect(privat?.getAttribute('aria-pressed')).toBe('true');
  });

  it('titles the detail through the page header', async () => {
    const page = await openDetail(1, detail(1), TRACK);
    expect(page.querySelectorAll('h1')).toHaveLength(1);
    expect(page.querySelector('app-page-header h1')?.textContent).toContain('Synthetic run 1');
    expect(page.querySelector('app-page-header nav')?.textContent).toContain('Allenamento');
  });

  it('opens with a navy band: name, sport badge, date, visibility, compare and four tiles', async () => {
    const page = await openDetail(1, detail(1), TRACK);
    const band = page.querySelector('app-page-band') as HTMLElement;
    expect(band.querySelector('h1')?.textContent).toContain('Synthetic run 1');
    expect(band.querySelector('h1')?.classList).toContain('wrap-break-word');
    const badge = [...band.querySelectorAll('span')].find((b) => b.textContent?.trim() === 'Corsa');
    expect(badge?.classList).toContain('bg-white/10');
    expect(band.textContent).toContain('2026');
    // On the right of the title, not under it
    const header = band.querySelector('app-page-header')!;
    expect(header.querySelector('app-visibility-switch')).not.toBeNull();
    expect(header.querySelector('app-compare-picker')).not.toBeNull();
    const tiles = [...band.querySelectorAll('app-figure-tile')];
    expect(tiles.map((t) => t.querySelector('[data-part=label]')?.textContent?.trim())).toEqual([
      'Distanza',
      'Durata',
      'FC media',
      'Dislivello',
    ]);
    expect(tiles[0].classList).toContain('bg-navy-raised');
    // The unit is drawn small beside the number, never on a line of its own
    const value = tiles[0].querySelector('[data-part=value]')!;
    expect(value.firstChild?.textContent?.trim()).toBe('10,00');
    expect(value.querySelector('[data-part=unit]')?.textContent?.trim()).toBe('km');
  });

  it('puts the training effect inside the band, out of the section menu', async () => {
    const page = await openDetail(1, detail(1), TRACK);
    expect(page.querySelector('app-page-band app-training-effect')).not.toBeNull();
    const menu = [...page.querySelectorAll('app-section-menu li')].map((li) =>
      li.textContent?.trim(),
    );
    expect(menu).not.toContain('Effetto allenamento');
  });

  it('draws the elevation line along the bottom of the band, hidden from screen readers', async () => {
    const page = await openDetail(1, detail(1), TRACK);
    const path = page.querySelector('app-page-band svg[aria-hidden="true"] path');
    expect(path?.getAttribute('d')).toBe('M0 60L1000 0');
    expect(path?.getAttribute('stroke')).toBe('#ff5a4e');
    expect(path?.getAttribute('stroke-opacity')).toBe('0.35');
    // Room under the band's last block, so the line never runs behind it
    expect(page.querySelector('app-page-band [data-test=profile-room]')).not.toBeNull();
  });

  it('draws no elevation line without altitudes or without a track', async () => {
    const flat = await openDetail(1, detail(1), { ...TRACK, altitude_m: [null, null, null] });
    expect(flat.querySelector('app-page-band svg[aria-hidden="true"]')).toBeNull();
    const none = await openDetail(2, detail(2), null);
    expect(none.querySelector('app-page-band svg[aria-hidden="true"]')).toBeNull();
  });

  it('offers to plan a similar tour only where there is a map', async () => {
    const page = await openDetail(1, detail(1), TRACK);
    expect(page.querySelector('a[href="/routes/new?activity=1"]')?.textContent).toBe(
      'Pianifica tour simile',
    );
    const none = await openDetail(2, detail(2), null);
    expect(none.querySelector('app-plan-similar')).toBeNull();
  });

  it('lists the other figures in one Altri dati card', async () => {
    const page = await openDetail(1, detail(1), TRACK);
    const lists = [...page.querySelectorAll('app-figure-list')];
    const other = lists.find((l) => l.querySelector('h3')?.textContent?.trim() === 'Altri dati')!;
    const labels = [...other.querySelectorAll('dt')].map((d) => d.textContent?.trim());
    expect(labels).toContain('Tempo in movimento');
    expect(labels).toContain('Calorie');
    expect(labels).not.toContain('Distanza');
  });

  it('shows a gym workout with the figures it has, and no Altri dati', async () => {
    const gym = detail(1);
    gym.activity = {
      ...gym.activity,
      sport: 'fitness',
      type: 'strength_training',
      distance_m: null,
      max_hr: null,
      calories: null,
    };
    gym.durations = { moving_s: null, elapsed_s: null };
    gym.speed = { average_mps: null, max_mps: null, grade_adjusted_mps: null };
    gym.elevation = { loss_m: null, min_m: null, max_m: null };
    const page = await openDetail(1, gym, null);
    const tiles = [...page.querySelectorAll('app-page-band app-figure-tile')];
    expect(tiles.map((t) => t.querySelector('[data-part=label]')?.textContent?.trim())).toEqual([
      'Durata',
      'FC media',
      'Dislivello',
    ]);
    expect(page.textContent).not.toContain('Altri dati');
    expect(page.innerHTML).not.toMatch(/>\s*—\s*</);
  });

  it('draws Cadenza e tecnica and Potenza figures as lists, with no old colours', async () => {
    const page = await openDetail(1, detail(1), TRACK);
    for (const key of ['form', 'power']) {
      expect(page.querySelector(`#${key}-content app-figure-list`)).not.toBeNull();
    }
    const main = page.querySelector('main')!;
    expect(main.innerHTML).not.toMatch(/slate-|indigo-|red-|truncate/);
  });

  it('shows a load error in the shared alert', async () => {
    harness ??= await RouterTestingHarness.create();
    void harness.navigateByUrl('/activities/1');
    await settle(harness);
    backend
      .expectOne('/api/garmin/activities/1')
      .flush({ detail: 'boom' }, { status: 500, statusText: 'Server Error' });
    backend.expectOne('/api/garmin/activities/1/track').flush(TRACK);
    await settle(harness);
    const page = harness.routeNativeElement as HTMLElement;
    expect(page.querySelector('[role=alert]')?.classList).toContain('border-danger-line');
  });

  it('shows an activity with its training effect, zones, power, map and charts', async () => {
    const page = await openDetail(1, detail(1), TRACK);
    // The band's tiles keep number and unit together with a no-break space
    const text = (page.textContent ?? '').replace(/\u00a0/g, ' ');

    expect(page.querySelector('app-page-header h1')?.textContent).toContain('Synthetic run 1');
    expect(text).toContain('Corsa');
    expect(text).toContain('10,00 km');
    expect(text).toContain('5:00 /km'); // moving time over distance
    expect(text).toContain('148 bpm');
    expect(page.querySelector('app-training-effect [data-test="benefit"]')?.textContent).toContain(
      'Tempo',
    );
    expect(text).toContain('3,4');
    const zoneCharts = [...page.querySelectorAll('app-zone-bars [role="img"]')];
    expect(zoneCharts.map((c) => c.getAttribute('aria-label'))).toEqual([
      expect.stringContaining('Z3 20:00 · 40%'),
    ]);
    expect(JSON.stringify(chartFake.options)).toContain('#00CC00');
    expect(text).toContain('272 W');
    expect(page.querySelector('app-power-curve [role="img"]')?.getAttribute('aria-label')).toBe(
      'Miglior potenza media per durata: 5 s 450 W, 20 min 275 W',
    );
    expect(text).toContain('172 passi/min');
    expect(text).toContain('1,16 m');
    // Nothing recorded: no box for it
    expect(text).not.toContain('Oscillazione verticale');
    expect(text).not.toContain('TSS');
    expect(drawn).toEqual([TRACK.coordinates]);
    const charts = [...page.querySelectorAll('figcaption')].map((c) => c.textContent ?? '');
    expect(charts.map((c) => c.split(/\s{2,}|\n/)[0].trim())).toEqual([
      expect.stringContaining('Profilo altimetrico'),
      expect.stringContaining('Frequenza cardiaca'),
      expect.stringContaining('Passo'),
      expect.stringContaining('Potenza'),
      expect.stringContaining('Cadenza'),
    ]);
  });

  /** What each box of the time in zones says besides its bars. */
  function zoneBoxes(page: HTMLElement): (string | undefined)[][] {
    return [...page.querySelectorAll('app-zone-bars')].map((box) =>
      [...box.querySelectorAll('li')].map((li) => li.textContent?.replace(/\s+/g, ' ').trim()),
    );
  }

  it('gives the average and the maximum of heart rate and power with their zones', async () => {
    const ride = detail(1);
    ride.activity = { ...ride.activity, sport: 'cycling', type: 'road_biking' };
    // An FTP of 320 W: 260 W is in Z3, 480 W in Z7
    ride.power = { ...ride.power, intensity_factor: 0.85 };
    ride.power_zones_s = [20, 20, 20, 20, 20, 20, 5];
    // Ten seconds at 140 and ten at 150: what the track says
    ride.hr_zones_s = [10, 10, 0, 0, 0];
    const page = await openDetail(1, ride, {
      ...TRACK,
      seconds: [0, 10, 20],
      heart_rate: [140, 150, 150],
    });
    backend.expectOne('/api/garmin/activities/1/segments').flush([]);
    expect(zoneBoxes(page)).toEqual([
      ['Media 148 bpm Z1', 'Massima 171 bpm Z2'],
      ['Media 260 W Z3', 'Massima 480 W Z7'],
    ]);
  });

  it('gives the zone of the maximum alone when there is no track to find the limits from', async () => {
    const page = await openDetail(1, detail(1), null);
    expect(zoneBoxes(page)).toEqual([['Media 148 bpm', 'Massima 171 bpm Z5']]);
  });

  it('puts the route and its segments before the zones and the power, each in a section that closes', async () => {
    const cycling = detail(1);
    cycling.activity = { ...cycling.activity, sport: 'cycling', type: 'road_biking' };
    const page = await openDetail(1, cycling, TRACK);
    backend.expectOne('/api/garmin/activities/1/segments').flush([]);
    await settle(harness);
    const toggles = [...page.querySelectorAll<HTMLButtonElement>('h2 button[aria-expanded]')];
    expect(toggles.map((b) => b.textContent?.trim())).toEqual([
      'Cadenza e tecnica',
      'Percorso',
      'Andamento',
      'Segmenti',
      'Tempo nelle zone',
      'Potenza',
      'Foto e post',
    ]);
    const menu = [...page.querySelectorAll('app-section-menu li')];
    expect(menu.map((li) => li.textContent?.trim())).toEqual(
      toggles.map((b) => b.textContent?.trim()),
    );
    // Closing the route keeps its map
    toggles[1].click();
    await harness.fixture.whenStable();
    expect(toggles[1].getAttribute('aria-expanded')).toBe('false');
    expect(drawn).toHaveLength(1);
    toggles[1].click();
    await harness.fixture.whenStable();
    expect(drawn).toHaveLength(1);
  });

  it('shows the selected stretch of the elevation profile on the map', async () => {
    const page = await openDetail(1, detail(1), TRACK);
    expect(page.querySelector('app-elevation-profile [role="img"]')).not.toBeNull();
    chartFake.fire('brushEnd', { areas: [{ coordRange: [0, 0.4] }] });
    await harness.fixture.whenStable();
    expect(highlights.at(-1)).toEqual({ from: 0, to: 2 });
  });

  /** The profile and the line charts: the zone bars are not along the track. */
  function trackCharts() {
    return chartFake.charts.filter((c) => JSON.stringify(c.options[0]).includes('"type":"line"'));
  }

  it('links every chart along the track in one group', async () => {
    await openDetail(1, detail(1), TRACK);
    expect(trackCharts().length).toBeGreaterThan(1);
    expect(new Set(trackCharts().map((c) => c.group))).toEqual(new Set(['activity-1']));
  });

  it('shades the stretch selected on the profile on every chart', async () => {
    await openDetail(1, detail(1), TRACK);
    chartFake.fire('brushEnd', { areas: [{ coordRange: [0, 0.4] }] });
    await harness.fixture.whenStable();
    const lines = trackCharts().filter((c) => !JSON.stringify(c.options[0]).includes('brush'));
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      expect(JSON.stringify(line.options.at(-1))).toContain('markArea');
    }
  });

  it('moves the point on the map with the pointer on any chart', async () => {
    await openDetail(1, detail(1), TRACK);
    chartFake.fire('updateAxisPointer', { axesInfo: [{ value: 0.4 }] });
    await harness.fixture.whenStable();
    expect(positions.at(-1)).toBe(2);
    chartFake.fire('globalout', {});
    await harness.fixture.whenStable();
    expect(positions.at(-1)).toBeNull();
  });

  it('marks on the charts the point of the track under the pointer on the map', async () => {
    await openDetail(1, detail(1), TRACK);
    overTrack(2);
    await harness.fixture.whenStable();
    // One chart is told, the others of its group follow
    expect(chartFake.pointers).toEqual([TRACK.distance_m[2]! / 1000]);
    expect(positions.at(-1)).toBe(2);
    // What the charts answer, from fewer points, does not move the mark
    chartFake.fire('updateAxisPointer', { axesInfo: [{ value: 0 }] });
    await harness.fixture.whenStable();
    expect(positions.at(-1)).toBe(2);

    overTrack(null);
    await harness.fixture.whenStable();
    expect(chartFake.pointers.at(-1)).toBeNull();
    expect(positions.at(-1)).toBeNull();
  });

  it('marks it on the line charts of a track without altitude too', async () => {
    await openDetail(1, detail(1), { ...TRACK, altitude_m: [null, null, null] });
    overTrack(1);
    await harness.fixture.whenStable();
    expect(chartFake.pointers).toEqual([TRACK.distance_m[1]! / 1000]);
  });

  it('links the line charts even without an elevation profile', async () => {
    await openDetail(1, detail(1), { ...TRACK, altitude_m: [null, null, null] });
    expect(trackCharts().length).toBeGreaterThan(0);
    expect(new Set(trackCharts().map((c) => c.group))).toEqual(new Set(['activity-1']));
  });

  it('shows no elevation profile for a track without altitude', async () => {
    const page = await openDetail(1, detail(1), {
      ...TRACK,
      altitude_m: [null, null, null],
    });
    expect(page.querySelector('app-elevation-profile figure')).toBeNull();
    expect(page.textContent).toContain('Frequenza cardiaca');
  });

  it('offers to compare the activity with another', async () => {
    const page = await openDetail(1, detail(1), TRACK);
    expect(button(page, 'Confronta con')).toBeDefined();
  });

  it('explains a missing track and an activity that is not there', async () => {
    let page = await openDetail(2, detail(2), null);
    expect(page.textContent).toContain('non è ancora stato scaricato da Garmin');
    expect(page.querySelector('figure')).toBeNull();

    page = await openDetail(3, null, null);
    expect(page.querySelector('app-page-header h1')?.textContent).toContain('Attività non trovata');
  });
});
