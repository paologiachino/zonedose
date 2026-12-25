import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import {
  measured as measuredValue,
  placeConditions,
  routeConditions,
} from '../../../testing/routes';
import { activitySegment, segmentDetail } from '../../../testing/segments';
import { settle } from '../../../testing/settle';
import { syntheticTrack } from '../../../testing/track';
import { ChartRenderer } from '../../shared/charts/chart-renderer';
import { FakeChartRenderer } from '../../shared/charts/fake-chart-renderer';
import type {
  GarminActivityDetail,
  GarminMeasures,
  GarminTrack,
  Sport,
} from '../garmin/garmin.service';
import { ActivityDetail } from './activity-detail';
import type { RouteConditions } from '../routes/routes.service';
import { MapPlaces, TrackMapHandle, TrackMapRenderer } from './track-map';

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

  /** What the map was last asked to show. */
  let stations: MapPlaces | null;

  beforeEach(() => {
    stations = null;
    charts = new FakeChartRenderer();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ChartRenderer, useValue: charts },
        {
          provide: TrackMapRenderer,
          useValue: {
            render: async (): Promise<TrackMapHandle> => ({
              highlight: () => undefined,
              position: () => undefined,
              setMode: () => undefined,
              places: (shown) => (stations = shown),
              remove: () => undefined,
            }),
          },
        },
      ],
    });
    backend = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ActivityDetail);
  });

  afterEach(() => backend.verify());

  const el = () => fixture.nativeElement as HTMLElement;
  const SEGMENTS = '/api/garmin/activities/5/segments';

  async function open(
    sport: Sport,
    type: string,
    track: GarminTrack | null = syntheticTrack(),
    measures: GarminMeasures | 404 | 500 = 404,
    weather: RouteConditions | 503 | null = null,
  ): Promise<void> {
    fixture.componentRef.setInput('id', '5');
    await settle(fixture);
    backend.expectOne('/api/garmin/activities/5').flush(detail(sport, type));
    backend
      .expectOne('/api/garmin/activities/5/track')
      .flush(track, track ? undefined : { status: 404, statusText: 'Not Found' });
    await settle(fixture);
    if (track) {
      const request = backend.expectOne('/api/garmin/activities/5/conditions');
      if (weather === 503) {
        request.flush(null, { status: 503, statusText: 'Service Unavailable' });
      } else {
        request.flush(weather, weather ? undefined : { status: 204, statusText: 'No Content' });
      }
      await settle(fixture);
    }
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
    expect(el().textContent).not.toContain('Crea segmento');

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

  describe('the weather stations on the map', () => {
    const none = placeConditions();
    const temperature = { ...measuredValue(), value: 4, measured_at: new Date().toISOString() };
    const near = { ...none, current: { ...none.current, temperature } };
    const words = (node: Element) => node.textContent?.replace(/\s+/g, ' ').trim() ?? '';

    it('shows what each measures now, with its page and whose data they are', async () => {
      await open('running', 'running', syntheticTrack(), 404, routeConditions([near]));

      expect(stations?.places.map((p) => p.label)).toEqual(['Stazione meteo 1: Synthetic station']);
      expect(words(el())).toContain("condizioni di adesso, non quelle dell'attività");
      expect(words(el())).toContain('Synthetic source, CC BY 4.0');

      stations!.pick(1);
      await settle(fixture);
      expect(words(stations!.content)).toContain('Synthetic station');
      const link = [...stations!.content.querySelectorAll('a')].find((a) =>
        words(a).startsWith('Dettagli'),
      );
      expect(link?.href).toBe('https://weather-site.test/stazioni/1');
    });

    it('has no link without a website', async () => {
      const answer = { ...routeConditions([near]), site_url: null };
      await open('running', 'running', syntheticTrack(), 404, answer);
      stations!.pick(1);
      await settle(fixture);
      expect(words(stations!.content)).not.toContain('Dettagli');
    });

    it('keeps the page as it is when the service does not answer', async () => {
      await open('running', 'running', syntheticTrack(), 404, 503);
      expect(stations).toBeNull();
      expect(words(el())).not.toContain('stazioni meteo');
      expect(el().querySelector('app-track-map')).not.toBeNull();
    });
  });
});
