import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';

import { activitySegment, segment, segmentDetail } from '../../../testing/segments';
import { laps } from '../../../testing/laps';
import { settle } from '../../../testing/settle';
import { noPoi, poi } from '../../../testing/poi';
import { syntheticTrack } from '../../../testing/track';
import { fakeWebcams, webcam } from '../../../testing/webcams';
import { ChartRenderer } from '../../shared/charts/chart-renderer';
import { Terrain } from '../../shared/map/terrain';
import { FakeChartRenderer } from '../../shared/charts/fake-chart-renderer';
import type {
  GarminActivityDetail,
  GarminLaps,
  GarminMeasures,
  GarminTrack,
  Sport,
} from '../garmin/garmin.service';
import type { Attachments } from '../attachments/attachments.service';
import { ActivityDetail } from './activity-detail';
import type { MapSegment } from '../layers/map-signs';
import type { Poi } from '../poi/poi.service';
import type { MapPoi } from '../poi/poi.store';
import { NewPlaceOnMap, MapPlaces, TrackMapHandle, TrackMapRenderer } from './track-map';
import { RoutesService } from '../routes/routes.service';

function detail(sport: Sport, type: string): GarminActivityDetail {
  return {
    activity: {
      id: 5,
      name: 'Synthetic outing',
      type,
      sport,
      start_time: '2026-11-01T06:30:00Z',
      duration_s: 999,
      distance_m: 9990,
      elevation_gain_m: 499,
      average_hr: 134,
      max_hr: null,
      calories: null,
      start_lat: 45.07,
      start_lon: 7.68,
      has_track: true,
      visibility: 'private',
    },
    durations: { moving_s: null, elapsed_s: null },
    elevation: { loss_m: null, min_m: null, max_m: null },
    speed: { average_mps: null, max_mps: null, grade_adjusted_mps: null },
    cadence: {
      run_average_spm: null,
      run_max_spm: null,
      bike_average_rpm: null,
      bike_max_rpm: null,
    },
    running_dynamics: {
      stride_length_cm: null,
      ground_contact_ms: null,
      vertical_oscillation_cm: null,
      vertical_ratio: null,
    },
    power: {
      average_w: null,
      max_w: null,
      normalized_w: null,
      training_stress_score: null,
      intensity_factor: null,
      curve: null,
    },
    training: {
      aerobic_effect: null,
      anaerobic_effect: null,
      effect_label: null,
      load: null,
      vo2max: null,
    },
    hr_zones_s: null,
    power_zones_s: null,
    respiration_avg: null,
    body_battery_change: null,
  };
}

describe('ActivityDetail segments', () => {
  let backend: HttpTestingController;
  let fixture: ComponentFixture<ActivityDetail>;
  let charts: FakeChartRenderer;

  /** The laps of the activity. */
  let lapsOf: GarminLaps | null;
  /** The photos and posts of the activity. */
  let attached: Attachments | null;
  /** What the map was last asked to show. */
  let segmentsOnMap: readonly MapSegment[];
  let onMap: readonly MapPoi[];
  let centred: readonly number[] | null;
  let pick: (key: string) => void;
  let newPlace: NewPlaceOnMap | null;
  let touchTrack: ((passages: number[]) => void) | null;
  let placesOnMap: MapPlaces | null;

  beforeEach(() => {
    localStorage.clear();
    lapsOf = laps();
    attached = { photos: [], posts: [] };
    segmentsOnMap = [];
    onMap = [];
    centred = null;
    newPlace = null;
    touchTrack = null;
    placesOnMap = null;
    charts = new FakeChartRenderer();
    TestBed.configureTestingModule({
      providers: [
        fakeWebcams(async () => [webcam()]),
        provideRouter([{ path: '**', children: [] }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ChartRenderer, useValue: charts },
        { provide: Terrain, useValue: { elevations: async () => [1234.4] } },
        {
          provide: TrackMapRenderer,
          useValue: {
            render: async (_el, _line, _hover, _style, onPick): Promise<TrackMapHandle> => ({
              setStyle: async () => true,
              highlight: () => undefined,
              position: () => undefined,
              setMode: () => undefined,
              segments: (shown) => (segmentsOnMap = shown),
              places: (shown) => (placesOnMap = shown),
              pois: (pois) => {
                onMap = pois;
                pick = onPick!;
              },
              newPlace: (shown) => (newPlace = shown),
              touchTrack: (touched) => (touchTrack = touched),
              centre: (at) => (centred = at),
              remove: () => undefined,
            }),
          } satisfies Pick<TrackMapRenderer, 'render'>,
        },
      ],
    });
    backend = TestBed.inject(HttpTestingController);
    vi.spyOn(TestBed.inject(RoutesService), 'planner').mockResolvedValue(true);
    fixture = TestBed.createComponent(ActivityDetail);
  });

  afterEach(() => {
    noPoi(backend);
    backend.verify();
  });

  const el = () => fixture.nativeElement as HTMLElement;
  const SEGMENTS = '/api/garmin/activities/5/segments';

  async function open(
    sport: Sport,
    type: string,
    track: GarminTrack | null = syntheticTrack(),
    measures: GarminMeasures | 404 | 500 = 404,
  ): Promise<void> {
    fixture.componentRef.setInput('id', '5');
    await settle(fixture);
    backend.expectOne('/api/garmin/activities/5').flush(detail(sport, type));
    backend
      .expectOne('/api/garmin/activities/5/track')
      .flush(track, track ? undefined : { status: 404, statusText: 'Not Found' });
    await settle(fixture);
    if (!track) {
      const request = backend.expectOne('/api/garmin/activities/5/measures');
      if (typeof measures === 'number') {
        request.flush(null, { status: measures, statusText: 'Refused' });
      } else {
        request.flush(measures);
      }
      await settle(fixture);
    }
    backend
      .expectOne('/api/garmin/sharing')
      .flush({ consented_at: null, default_visibility: 'public' });
    const lapsAsked = backend.expectOne('/api/garmin/activities/5/laps');
    if (lapsOf) {
      lapsAsked.flush(lapsOf);
    } else {
      lapsAsked.flush(null, { status: 500, statusText: 'Server Error' });
    }
    const photos = backend.expectOne('/api/attachments/activity/5');
    if (attached) {
      photos.flush(attached);
    } else {
      photos.flush(null, { status: 500, statusText: 'Server Error' });
    }
    await settle(fixture);
  }

  async function select(): Promise<void> {
    charts.fire('brushEnd', { areas: [{ coordRange: [0.5, 1.5] }] });
    await settle(fixture);
  }

  it('lists the passes of a ride and reads them again after creating a segment', async () => {
    await open('cycling', 'road_biking');
    backend.expectOne(SEGMENTS).flush([]);
    await settle(fixture);

    await select();
    const form = el().querySelector('app-segment-form')!;
    form.querySelector('button')!.click();
    await settle(fixture);
    form.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    backend.expectOne({ method: 'POST', url: '/api/garmin/segments' }).flush(segmentDetail());
    await settle(fixture);
    backend.expectOne(SEGMENTS).flush([activitySegment()]);
    await settle(fixture);
    expect(el().querySelector('app-activity-segments')?.textContent).toContain('Synthetic climb');
  });

  it('keeps the rest of the page when the segments cannot be read', async () => {
    await open('cycling', 'road_biking');
    backend.expectOne(SEGMENTS).flush(null, { status: 500, statusText: 'Server Error' });
    await settle(fixture);
    expect(el().querySelectorAll('[role=alert]')).toHaveLength(1);
    expect(el().querySelector('app-elevation-profile')).not.toBeNull();
  });

  it('has no segments for a run, also with a stretch selected', async () => {
    await open('running', 'running');
    await select();
    expect(el().querySelector('app-activity-segments')).toBeNull();
    expect(el().querySelector('app-segment-form')).toBeNull();
  });

  it('has no segments without a track', async () => {
    await open('cycling', 'road_biking', null);
    expect(el().querySelector('app-activity-segments')).toBeNull();
  });

  it('has the charts in a section of their own, after the route', async () => {
    await open('running', 'running');
    const route = el().querySelector('#track-content')!;
    const measures = el().querySelector('#measures-content')!;
    expect(el().querySelector('#measures-title')?.textContent).toContain('Andamento');
    expect(route.querySelector('app-track-charts')).toBeNull();
    expect(route.querySelector('app-elevation-profile')).not.toBeNull();
    expect(measures.querySelector('app-track-charts')).not.toBeNull();
    expect(route.compareDocumentPosition(measures) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('has no section for the charts when the watch measured nothing', async () => {
    const track = syntheticTrack();
    const none = track.seconds.map(() => null);
    await open('running', 'running', {
      ...track,
      heart_rate: none,
      speed_mps: none,
      power_w: none,
      cadence_rpm: none,
    });
    expect(el().querySelector('#track-content')).not.toBeNull();
    expect(el().querySelector('#measures-content')).toBeNull();
  });

  /** Ten minutes with a heart rate, a sensor stuck at zero and nothing else. */
  function measured(over: Partial<GarminMeasures> = {}): GarminMeasures {
    const seconds = Array.from({ length: 600 }, (_, i) => i);
    const none = seconds.map(() => null);
    return {
      activity_id: 5,
      seconds,
      heart_rate: seconds.map((i) => 120 + (i % 30)),
      distance_m: seconds,
      speed_mps: seconds.map(() => 0),
      power_w: none,
      cadence_rpm: none,
      ...over,
    };
  }

  it('draws the measures of an activity without a track over time', async () => {
    await open('other', 'padel', null, measured());
    expect(el().querySelector('#track-content')).toBeNull();
    const figures = [...el().querySelectorAll('#measures-content app-line-chart')];
    const { series } = charts.options.at(-1) as unknown as {
      series: { markLine: { data: unknown } }[];
    };
    expect(series[0].markLine.data).toEqual([{ yAxis: 134 }]);
    // Neither the speed, always zero, nor what the watch did not have
    expect(figures).toHaveLength(1);
    expect(figures[0].textContent).toContain('Frequenza cardiaca');
    // Minutes, although there is a distance
    const { xAxis } = charts.options.at(-1) as unknown as { xAxis: { max: number } };
    expect(xAxis.max).toBeCloseTo(599 / 60);
  });

  it('says when the file of an activity is still to be read', async () => {
    await open('other', 'padel', null, 404);
    expect(el().querySelector('#measures-content')).toBeNull();
    expect(el().textContent).toContain('non è ancora stato scaricato da Garmin');
  });

  it('has photos and posts as its last section', async () => {
    lapsOf = laps(2);
    await open('water', 'rowing');
    const keys = [...el().querySelectorAll('app-page-section h2')].map((h) => h.id);
    expect(keys).toContain('laps-title');
    expect(keys.at(-1)).toBe('photos-title');
  });

  describe('laps', () => {
    /** The marks and the shaded warm-up of the last chart drawn along the activity. */
    const drawn = () => {
      const { markLine, markArea } = (
        charts.options.at(-1) as unknown as {
          series: {
            markLine?: { data: { xAxis?: number }[] };
            markArea?: { data: { xAxis: number }[][] };
          }[];
        }
      ).series[0];
      return {
        marks: (markLine?.data ?? []).flatMap((m) => (m.xAxis === undefined ? [] : [m.xAxis])),
        warmup: markArea?.data[0].map((a) => a.xAxis),
      };
    };

    it('are in a section of their own and on the charts, with the warm-up', async () => {
      lapsOf = laps(3, { warmup_laps: 1 });
      await open('water', 'rowing');
      const section = el().querySelector('#laps-content')!;
      expect(section.querySelectorAll('tbody tr')).toHaveLength(3);
      // 10 m a second, a hundred seconds a lap
      expect(drawn().marks.map((x) => Math.round(x))).toEqual([1, 2]);
      expect(drawn().warmup!.map((x) => Math.round(x))).toEqual([0, 1]);

      el()
        .querySelector<HTMLButtonElement>('[aria-label="Togli il riscaldamento dal lap 1"]')!
        .click();
      const request = backend.expectOne('/api/garmin/activities/5/laps/warmup');
      expect([request.request.method, request.request.body]).toEqual(['PUT', { laps: 0 }]);
      request.flush(laps(3));
      await settle(fixture);
      expect(section.textContent).not.toContain('Togli');
      expect(drawn().warmup).toBeUndefined();
    });

    describe('without the warm-up', () => {
      const flip = async () => {
        el().querySelector<HTMLInputElement>('app-warmup-switch input')!.click();
        await settle(fixture);
      };
      const band = () => el().querySelector('app-page-band')!.textContent!.replace(/\s+/g, ' ');

      it('has its own figures and charts once asked for, and says whose they are', async () => {
        lapsOf = laps(3, { warmup_laps: 1 });
        await open('water', 'rowing');
        expect(band()).toContain('9,99 km');
        expect(band()).not.toContain('calcolati da Zonedose');

        await flip();
        expect(band()).toContain('Dati calcolati da Zonedose senza i primi 1:40');
        // The two laps left: 200 s, 125 bpm, and the track from 100 s on
        expect(band()).toContain('3:20');
        expect(band()).toContain('125 bpm');
        expect(band()).toContain('8,99 km');
        expect(drawn().warmup).toBeUndefined();
        expect(drawn().marks.map((x) => Math.round(x))).toEqual([1, 2]);
        const { xAxis } = charts.options.at(-1) as unknown as { xAxis: { min: number } };
        expect(xAxis.min).toBe(1);

        await flip();
        expect(band()).toContain('9,99 km');
      });

      it('is not offered without one, and ends when it is taken back', async () => {
        lapsOf = laps(3);
        await open('water', 'rowing');
        expect(el().querySelector('app-warmup-switch')).toBeNull();
        const press = async (label: string, warmup: number) => {
          el().querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!.click();
          backend
            .expectOne('/api/garmin/activities/5/laps/warmup')
            .flush(laps(3, { warmup_laps: warmup }));
          await settle(fixture);
        };
        await press('È riscaldamento: lap 1', 1);
        await flip();
        await press('Togli il riscaldamento dal lap 1', 0);
        expect(el().querySelector('app-warmup-switch')).toBeNull();
        expect(band()).toContain('9,99 km');
        await press('È riscaldamento: lap 1', 1);
        expect(el().querySelector<HTMLInputElement>('app-warmup-switch input')!.checked).toBe(
          false,
        );
      });
    });

    it('have no section when there is only one', async () => {
      lapsOf = laps(1);
      await open('water', 'rowing');
      expect(el().querySelector('#laps-content')).toBeNull();
      expect(drawn().marks).toEqual([]);
    });

    it('are announced when still to come, and do not take the page with them', async () => {
      lapsOf = laps(0, { pending: true });
      await open('water', 'rowing');
      expect(el().textContent).toContain('arrivano da Garmin con le prossime sincronizzazioni');
      expect(el().querySelector('#measures-content')).not.toBeNull();
    });

    it('leave the rest of the page when they cannot be read', async () => {
      lapsOf = null;
      await open('water', 'rowing');
      expect(el().textContent).toContain('Non è stato possibile caricare i lap');
      expect(el().querySelector('#measures-content')).not.toBeNull();
    });
  });

  it('says when an activity has neither a route nor measures', async () => {
    const empty = { seconds: [], heart_rate: [], distance_m: [], speed_mps: [] };
    await open('other', 'padel', null, measured({ ...empty, power_w: [], cadence_rpm: [] }));
    expect(el().querySelector('#measures-content')).toBeNull();
    expect(el().textContent).toContain('né un percorso GPS né misure');
  });

  it('keeps the rest of the page when the measures cannot be read', async () => {
    await open('other', 'padel', null, 500);
    expect(el().querySelector('[role=alert]')?.textContent).toContain('i grafici');
    expect(el().querySelector('h1')?.textContent).toContain('Synthetic outing');
  });

  it('has the webcams on its map, out of the way while a place is to be touched', async () => {
    await open('cycling', 'road_biking');
    backend.expectOne(SEGMENTS).flush([]);
    expect(placesOnMap?.places.map((p) => p.id)).toEqual(['photo']);
    placesOnMap!.pick('photo');
    await settle(fixture);
    expect(placesOnMap?.open).toBe('photo');
    // No weather on this page: the popover needs nothing of it
    expect(el().querySelector('app-webcam-popover')!.textContent).toContain('Synthetic village');
    el().querySelector<HTMLButtonElement>('[aria-label="Aggiungi POI"]')!.click();
    await settle(fixture);
    expect(placesOnMap?.places).toEqual([]);
  });

  it('has the segments in the menu of its map, off at first, and no weather', async () => {
    await open('cycling', 'road_biking');
    backend.expectOne(SEGMENTS).flush([]);
    await settle(fixture);
    el().querySelector<HTMLButtonElement>('[aria-label="Cosa mostra la mappa"]')!.click();
    await settle(fixture);
    const labels = [...el().querySelectorAll('#layers-panel label')];
    expect(labels.map((l) => l.textContent!.trim())).not.toContain('Dati meteo');
    const mine = labels.find((l) => l.textContent!.trim() === 'I miei segmenti')!;
    expect(mine.querySelector('input')!.checked).toBe(false);
    mine.querySelector('input')!.click();
    await settle(fixture);
    backend.expectOne('/api/garmin/segments').flush([segment({ name: 'Climb' })]);
    await settle(fixture);
    expect(segmentsOnMap.map((s) => s.name)).toEqual(['Climb']);
  });

  describe('the map as large as the window', () => {
    const at = (label: string) => el().querySelector<HTMLButtonElement>(`[aria-label="${label}"]`);
    const named = (name: string) =>
      [...el().querySelectorAll('button')].find((b) => b.textContent!.trim() === name);

    it('opens from the map with sections and one chart at a time, and asks for nothing twice', async () => {
      await open('running', 'running');
      expect(el().querySelector('app-full-map')).toBeNull();
      at('Mappa a schermo intero')!.click();
      await settle(fixture);
      await settle(fixture);
      expect(TestBed.inject(Router).url).toBe('/?view=map');
      expect(el().querySelector('app-page-band')).toBeNull();
      expect(el().querySelector('h1')!.textContent).toContain('Synthetic outing');
      expect(named('Dati')!.getAttribute('aria-expanded')).toBe('true');
      expect(el().querySelector('app-full-map dl')!.textContent).toContain('Distanza');
      // Comparing and making segments stay on the page
      expect(el().querySelector('app-compare-picker, app-segment-form')).toBeNull();
      expect(at('Riduci la mappa')).not.toBeNull();
    });

    it('goes back to the page when closed, with the same stretch selected', async () => {
      // Listens to Back, as in the app
      TestBed.inject(Router).initialNavigation();
      await open('running', 'running');
      await select();
      at('Mappa a schermo intero')!.click();
      await settle(fixture);
      await settle(fixture);
      at('Chiudi la mappa a schermo intero')!.click();
      await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/'));
      await settle(fixture);
      // The switch of the visibility is made again
      backend
        .expectOne('/api/garmin/sharing')
        .flush({ consented_at: null, default_visibility: 'public' });
      await settle(fixture);
      expect(el().querySelector('app-page-band')).not.toBeNull();
      expect(el().textContent).toContain('Cancella selezione');
    });

    it('does not have one without a track', async () => {
      await TestBed.inject(Router).navigateByUrl('/?view=map');
      await open('running', 'running', null);
      expect(el().querySelector('app-full-map')).toBeNull();
      expect(el().querySelector('app-page-band')).not.toBeNull();
    });
  });

  describe('the photos and posts', () => {
    const POST = { id: 1, url: 'https://www.instagram.com/p/SYNTHETIC1/', title: 'Synthetic post' };
    const section = () => el().querySelector('#photos-content');
    const large = () =>
      [...el().querySelectorAll('app-box-section button')].find((b) =>
        b.textContent!.includes('Foto e post'),
      ) as HTMLButtonElement | undefined;

    async function enlarge(): Promise<void> {
      el().querySelector<HTMLButtonElement>('[aria-label="Mappa a schermo intero"]')!.click();
      await settle(fixture);
      await settle(fixture);
    }

    it('have their section also without a track', async () => {
      await open('other', 'padel', null);
      expect(el().querySelector('#photos-title')?.textContent).toContain('Foto e post');
      expect(section()?.textContent).toContain('Aggiungi foto');
    });

    it('leave the rest of the page when they cannot be read', async () => {
      attached = null;
      await open('running', 'running');
      expect(section()?.querySelector('[role=alert]')?.textContent).toContain('foto e post');
      expect(el().querySelector('app-elevation-profile')).not.toBeNull();
    });

    it('are only to look at beside the large map, and not asked again', async () => {
      attached = { photos: [{ id: 7, caption: null }], posts: [POST] };
      await open('running', 'running');
      await enlarge();
      expect(large()!.textContent).toContain('Foto e post (2)');
      large()!.click();
      await settle(fixture);
      const block = el().querySelector('app-photos-and-posts')!;
      expect(block.querySelectorAll('img')).toHaveLength(1);
      expect(block.querySelector('a')!.href).toBe(POST.url);
      expect(block.textContent).not.toContain('Aggiungi');
      expect(block.querySelector('[aria-label^="Elimina"]')).toBeNull();
    });

    it('are not beside the large map when there are none', async () => {
      await open('running', 'running');
      await enlarge();
      expect(large()).toBeUndefined();
    });
  });

  describe('a new segment', () => {
    const button = (name: string) =>
      [...el().querySelectorAll('button')].find(
        (b) => b.textContent!.trim() === name || b.getAttribute('aria-label') === name,
      );
    const press = async (name: string) => {
      button(name)!.click();
      await settle(fixture);
    };
    const touch = async (...passages: number[]) => {
      touchTrack!(passages);
      await settle(fixture);
    };
    const ride = async () => {
      await open('winter', 'skate_skiing_ws');
      backend.expectOne(SEGMENTS).flush([]);
      await settle(fixture);
    };
    const closeForm = async () => {
      [...el().querySelectorAll<HTMLButtonElement>('app-segment-form button')].at(-1)!.click();
      await settle(fixture);
    };
    const save = async () => {
      el().querySelector<HTMLButtonElement>('app-segment-form [type=submit]')!.click();
      const request = backend.expectOne({ method: 'POST', url: '/api/garmin/segments' });
      expect(request.request.body).toMatchObject({ activity_id: 5, from: 100, to: 200 });
      request.flush(segmentDetail());
      await settle(fixture);
    };

    it('is chosen by touching its two ends on the map', async () => {
      await ride();
      expect(touchTrack).toBeNull();
      await press('Crea segmento');
      expect(el().textContent).toContain('Tocca la partenza');
      // One thing at a time is asked of the map
      expect(button('Aggiungi POI')).toBeUndefined();
      newPlace!.choose([7.7, 45.07]);
      await settle(fixture);
      expect(newPlace!.mark).toBeNull();

      await touch(100, 500);
      expect(el().textContent).toContain("Ora tocca l'arrivo");
      await touch(102, 502);
      expect(el().textContent).toContain('troppo vicino alla partenza');
      await touch(200, 600);
      expect(touchTrack).toBeNull();
      await save();
      backend.expectOne(SEGMENTS).flush([activitySegment()]);
      await settle(fixture);
      expect(el().querySelector('app-segment-form')!.textContent).toContain('Segmento creato');

      await closeForm();
      expect(button('Crea segmento')).toBeDefined();
    });

    it('is chosen and created on the large map too', async () => {
      await ride();
      await press('Mappa a schermo intero');
      const form = () => el().querySelector('app-full-map app-segment-form');
      expect(form()).toBeNull();
      await press('Scegli un segmento sulla mappa');
      expect(form()).not.toBeNull();
      await touch(100);
      await touch(200);
      await save();
      expect(form()!.textContent).toContain('Segmento creato');
      await closeForm();
      expect(form()).toBeNull();
    });

    it('can be left, and goes on from the normal page to the large map', async () => {
      await ride();
      await press('Crea segmento');
      await touch(100);
      await press('Mappa a schermo intero');
      expect(el().textContent).toContain("Ora tocca l'arrivo");
      await touch(200);
      await press('Annulla');
      expect(el().querySelector('app-segment-form')).toBeNull();

      await press('Scegli un segmento sulla mappa');
      button('Scegli un segmento sulla mappa')!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
      await settle(fixture);
      expect(touchTrack).toBeNull();
    });

    it('is not offered for a sport without segments', async () => {
      await open('running', 'running');
      expect(button('Crea segmento')).toBeUndefined();
      expect(button('Scegli un segmento sulla mappa')).toBeUndefined();
    });
  });

  describe('a new point of interest', () => {
    const at = syntheticTrack().coordinates[0];
    const button = (name: string) =>
      [...el().querySelectorAll('button')].find(
        (b) => b.textContent!.trim() === name || b.getAttribute('aria-label') === name,
      );
    const field = () => el().querySelector<HTMLInputElement>('app-poi-form [name="poi-name"]');
    const press = async (name: string) => {
      button(name)!.click();
      await settle(fixture);
    };
    const choose = async (place: readonly [number, number]) => {
      newPlace!.choose(place);
      await settle(fixture);
    };

    const closeCard = async () => {
      el().querySelector<HTMLButtonElement>('app-poi-card [aria-label="Chiudi"]')!.click();
      await settle(fixture);
    };

    async function save(place: readonly [number, number]): Promise<void> {
      field()!.value = 'Synthetic bench';
      field()!.dispatchEvent(new Event('input'));
      await settle(fixture);
      el().querySelector('app-poi-form form')!.dispatchEvent(new Event('submit'));
      const request = backend.expectOne({ method: 'POST', url: '/api/poi' });
      expect(request.request.body).toMatchObject({
        name: 'Synthetic bench',
        lon: place[0],
        lat: place[1],
        altitude_m: 1234,
      });
      const saved = poi({ id: 9, name: 'Synthetic bench', lon: place[0], lat: place[1] });
      request.flush(saved);
      await settle(fixture);
      // Switched on to be seen: the others of the person come too
      backend.expectOne({ method: 'GET', url: '/api/poi' }).flush([saved]);
      await settle(fixture);
      backend.expectOne('/api/attachments/poi/9').flush({ photos: [], posts: [] });
      await settle(fixture);
    }

    it('is asked for with the right button or a long press, and confirmed', async () => {
      await open('running', 'running');
      expect(el().textContent).toContain('premi la mappa con il tasto destro');
      expect(newPlace).toMatchObject({ mark: null, choosing: false });

      await choose(at);
      expect(newPlace!.mark).toEqual(at);
      expect(field()).toBeNull();
      // Another place, before it is confirmed
      const other = [at[0] + 0.001, at[1]] as const;
      await choose(other);
      expect(newPlace!.mark).toEqual(other);

      await press('Salva un POI qui');
      expect(field()).not.toBeNull();
      await save(other);

      expect(el().querySelector('app-poi-card')!.textContent).toContain('Synthetic bench');
      expect(el().querySelector('app-add-poi-panel [role=status]')!.textContent).toContain(
        '«Synthetic bench» è tra i tuoi POI.',
      );
      expect(newPlace!.mark).toBeNull();
      expect(onMap.map((p) => p.name)).toEqual(['Synthetic bench']);
      expect(localStorage.getItem('zonedose.poi.activities')).toBe('["mine"]');
      await closeCard();
      expect(el().querySelector('app-add-poi-panel [role=status]')).toBeNull();
    });

    it('is asked for with the button of the map, and the next touch opens the form', async () => {
      await open('running', 'running');
      await press('Aggiungi POI');
      expect(newPlace!.choosing).toBe(true);
      expect(button('Aggiungi POI')!.getAttribute('aria-pressed')).toBe('true');
      expect(el().textContent).toContain('Tocca sulla mappa il punto da salvare.');

      await choose(at);
      expect(newPlace).toMatchObject({ mark: at, choosing: false });
      expect(field()).not.toBeNull();
    });

    it('can be left, in every step', async () => {
      await open('running', 'running');
      await press('Aggiungi POI');
      await press('Aggiungi POI');
      expect(newPlace!.choosing).toBe(false);

      await press('Aggiungi POI');
      button('Aggiungi POI')!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
      );
      await settle(fixture);
      expect(newPlace!.choosing).toBe(false);

      await choose(at);
      await press('Annulla');
      expect(newPlace!.mark).toBeNull();

      await choose(at);
      await press('Salva un POI qui');
      await press('Annulla');
      expect(newPlace!.mark).toBeNull();
      expect(field()).toBeNull();
    });

    it('keeps what is being written when the map is pressed elsewhere', async () => {
      await open('running', 'running');
      await choose(at);
      await press('Salva un POI qui');
      field()!.value = 'Synthetic';
      field()!.dispatchEvent(new Event('input'));
      await choose([at[0] + 0.01, at[1]]);
      expect(newPlace!.mark).toEqual(at);
      expect(field()!.value).toBe('Synthetic');
    });

    it('is on the map also away from the track, and says where it will be', async () => {
      await open('running', 'running');
      const far = [at[0] + 1, at[1]] as const;
      await choose(far);
      await press('Salva un POI qui');
      await save(far);
      expect(onMap.map((p) => p.name)).toEqual(['Synthetic bench']);
      expect(el().textContent).toContain('lo ritrovi nella Mappa dei POI');
      await closeCard();
      expect(onMap).toEqual([]);
    });

    it('can be added on the large map too', async () => {
      await open('running', 'running');
      await press('Mappa a schermo intero');
      await settle(fixture);
      expect(el().querySelector('app-full-map app-add-poi-panel')).toBeNull();
      await press('Aggiungi POI');
      expect(el().querySelector('app-full-map app-add-poi-panel')).not.toBeNull();
      await choose(at);
      await save(at);
      expect(el().querySelector('app-full-map app-poi-card')!.textContent).toContain(
        'Synthetic bench',
      );
    });

    it('is not there without a track', async () => {
      await open('other', 'padel', null);
      expect(button('Aggiungi POI')).toBeUndefined();
      expect(el().querySelector('app-add-poi-panel')).toBeNull();
    });
  });

  describe('the points of interest met', () => {
    const words = (node: Element | null) => node?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    const list = () => el().querySelector('app-met-list');
    const rows = () => [...el().querySelectorAll<HTMLButtonElement>('app-met-list li button')];
    /** On the first point of the track, and far from all of it. */
    const at = syntheticTrack().coordinates[0];
    const near = poi({ lon: at[0], lat: at[1] });
    const far = poi({ id: 2, name: 'Synthetic far place', lon: at[0] + 1, lat: at[1] });

    async function switchOn(mine: Poi[]): Promise<void> {
      el().querySelector<HTMLButtonElement>('[aria-label="Cosa mostra la mappa"]')!.click();
      await settle(fixture);
      el().querySelectorAll<HTMLInputElement>('#layers-panel input')[1].click();
      backend.expectOne('/api/poi').flush(mine);
      await settle(fixture);
    }

    it('shows none until switched on, whatever the routes show', async () => {
      localStorage.setItem('zonedose.poi', '["mine"]');
      await open('running', 'running');
      expect(list()).toBeNull();
      expect(onMap).toEqual([]);
    });

    it('lists and draws only those near the track, and remembers the choice apart', async () => {
      await open('running', 'running');
      await switchOn([near, far]);
      expect(onMap.map((p) => p.name)).toEqual(['Synthetic picnic place']);
      expect(words(list())).toContain('POI incrociati (1)');
      expect(words(rows()[0])).toMatch(
        /Synthetic picnic placeDestinazione · 1\.?200 mkm 0,0 · \d\d:\d\d/,
      );
      expect(localStorage.getItem('zonedose.poi.activities')).toBe('["mine"]');
      expect(localStorage.getItem('zonedose.poi')).toBeNull();
    });

    it('opens the card of one and centres it, and closes it when pressed again', async () => {
      await open('running', 'running');
      await switchOn([near]);
      rows()[0].click();
      await settle(fixture);
      // Those of the point, beside those of the activity
      backend
        .expectOne('/api/attachments/poi/1')
        .flush({ photos: [{ id: 7, caption: null }], posts: [] });
      await settle(fixture);
      expect(words(el().querySelector('app-poi-card'))).toContain('Foto e post (1)');
      expect(el().querySelectorAll('#photos-content img')).toHaveLength(0);
      expect(centred).toEqual(at);
      expect(words(el().querySelector('app-poi-card'))).toContain('Synthetic picnic place');
      expect(rows()[0].getAttribute('aria-pressed')).toBe('true');
      rows()[0].click();
      await settle(fixture);
      expect(el().querySelector('app-poi-card')).toBeNull();
      // From the map
      pick('mine:1');
      await settle(fixture);
      backend.expectOne('/api/attachments/poi/1').flush({ photos: [], posts: [] });
      await settle(fixture);
      expect(rows()[0].getAttribute('aria-pressed')).toBe('true');
    });

    it('says when none is near', async () => {
      await open('running', 'running');
      await switchOn([far]);
      expect(words(list())).toContain('Nessuno di quelli accesi è vicino al tracciato.');
    });
  });
});
