import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { pass, segmentDetail } from '../../../testing/segments';
import { settle } from '../../../testing/settle';
import { ChartRenderer } from '../../shared/charts/chart-renderer';
import { FakeChartRenderer } from '../../shared/charts/fake-chart-renderer';
import { TrackMapRenderer } from '../activities/track-map';
import { GarminTrack } from '../garmin/garmin.service';
import { SegmentEnds } from './segment-ends';
import { SegmentDetail } from './segments.service';

/** 20 km, a point every 10 m and every second. */
const TRACK: GarminTrack = (() => {
  const range = Array.from({ length: 2001 }, (_, i) => i);
  const none = range.map(() => null);
  return {
    activity_id: 11,
    started_at: '2026-09-12T08:00:00Z',
    coordinates: range.map((i) => [7.68 + i * 0.000127, 45.07] as [number, number]),
    seconds: range,
    altitude_m: range.map((i) => 200 + i * 0.5),
    heart_rate: none,
    distance_m: range.map((i) => i * 10),
    speed_mps: none,
    power_w: none,
    cadence_rpm: none,
  };
})();

/** The stretch from 5 to 8 km of the track. */
const SEGMENT = segmentDetail({
  length_m: 3000,
  coordinates: TRACK.coordinates.slice(500, 801),
  distance_m: TRACK.distance_m.slice(500, 801).map((d) => d! - 5000),
  altitude_m: TRACK.altitude_m.slice(500, 801),
  ranking: [
    pass({ activity_id: 12, distance_m: 3040 }),
    pass({ activity_id: 11, distance_m: 3000, rank: 2 }),
  ],
});

describe('SegmentEnds', () => {
  let backend: HttpTestingController;
  let fixture: ComponentFixture<SegmentEnds>;
  let charts: FakeChartRenderer;
  let saved: SegmentDetail[];

  beforeEach(() => {
    charts = new FakeChartRenderer();
    saved = [];
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ChartRenderer, useValue: charts },
        { provide: TrackMapRenderer, useValue: { render: async () => null } },
      ],
    });
    backend = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(SegmentEnds);
    fixture.componentInstance.saved.subscribe((s) => saved.push(s));
  });

  afterEach(() => backend.verify());

  const el = () => fixture.nativeElement as HTMLElement;
  const button = (label: string) =>
    [...el().querySelectorAll('button')].find(
      (b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === label,
    )!;
  const band = () =>
    (
      charts.actions.filter((a) => a['type'] === 'brush').at(-1) as {
        areas: { coordRange: number[] }[];
      }
    ).areas[0].coordRange;

  async function press(label: string): Promise<void> {
    button(label).click();
    await settle(fixture);
  }

  async function open(segment = SEGMENT, track = TRACK): Promise<void> {
    fixture.componentRef.setInput('segment', segment);
    await settle(fixture);
    // The activity the segment was cut from: its pass is as long as the segment
    backend.expectOne('/api/garmin/activities/11/track').flush(track);
    await settle(fixture);
  }

  it('starts from the ends of today, with some road around them', async () => {
    await open();
    expect(band()).toEqual([5, 8]);
    const axis = charts.options.at(-1) as { xAxis: { min: number; max: number } };
    expect([axis.xAxis.min, axis.xAxis.max]).toEqual([3, 10]);
    expect(button('Salva').disabled).toBe(true);
  });

  it('finds the ends by the time of the pass when the points are not the same', async () => {
    const start = new Date(Date.parse(TRACK.started_at) + 510_000).toISOString();
    await open({
      ...SEGMENT,
      coordinates: SEGMENT.coordinates.map(([lon, lat]) => [lon, lat + 0.0001]),
      ranking: [pass({ activity_id: 11, start_time: start, seconds: 280, distance_m: 3000 })],
    });
    expect(band()).toEqual([5.1, 7.9]);
  });

  it('moves each end by 50 m and saves the new stretch', async () => {
    await open();
    await press("Sposta l'inizio 50 m avanti");
    await press("Sposta l'inizio 50 m avanti");
    await press('Sposta la fine 50 m indietro');
    expect(band()).toEqual([5.1, 7.95]);
    await press('Salva');
    const req = backend.expectOne({ method: 'PUT', url: '/api/garmin/segments/7/line' });
    expect(req.request.body).toEqual({ activity_id: 11, from: 510, to: 795 });
    const answer = segmentDetail({ length_m: 2850 });
    req.flush(answer);
    await settle(fixture);
    expect(saved).toEqual([answer]);
  });

  it('follows a stretch dragged on the profile, and goes back when it is cleared', async () => {
    await open();
    charts.fire('brushEnd', { areas: [{ coordRange: [4, 9] }] });
    await settle(fixture);
    expect(button('Salva').disabled).toBe(false);
    await press('Ripristina');
    expect(band()).toEqual([5, 8]);
    expect(button('Salva').disabled).toBe(true);
  });

  it('moves at least to the next point where they are far apart', async () => {
    // Smart recording: a point every 150 m
    const sparse = { ...TRACK, distance_m: TRACK.distance_m.map((d) => d! * 15) };
    await open(SEGMENT, sparse);
    await press("Sposta l'inizio 50 m avanti");
    await press('Sposta la fine 50 m indietro');
    await press('Salva');
    const req = backend.expectOne('/api/garmin/segments/7/line');
    expect(req.request.body).toEqual({ activity_id: 11, from: 501, to: 799 });
    req.flush(segmentDetail());
    await settle(fixture);
  });

  it('does not save less than 300 m', async () => {
    await open();
    charts.fire('brushEnd', { areas: [{ coordRange: [5, 5.2] }] });
    await settle(fixture);
    expect(button('Salva').disabled).toBe(true);
    expect(el().textContent).toContain('almeno 300 m');
  });

  it('keeps the change when it cannot be saved', async () => {
    await open();
    await press("Sposta l'inizio 50 m indietro");
    await press('Salva');
    backend
      .expectOne('/api/garmin/segments/7/line')
      .flush(null, { status: 500, statusText: 'Server Error' });
    await settle(fixture);
    expect(el().querySelector('[role=alert]')?.textContent).toContain('inizio e fine');
    expect(band()).toEqual([4.95, 8]);
    expect(button('Salva').disabled).toBe(false);
    expect(saved).toEqual([]);
  });

  it('says when there is no activity left to choose the ends on', async () => {
    fixture.componentRef.setInput('segment', { ...SEGMENT, ranking: [] });
    await settle(fixture);
    expect(el().textContent).toContain('Serve un');
    expect(button('Salva')).toBeUndefined();
  });

  it('uses the shared buttons', async () => {
    await open();
    expect(button("Sposta l'inizio 50 m avanti").classList).toContain('border-line');
    expect(button('Salva').classList).toContain('bg-navy');
    expect(button('Annulla').classList).toContain('border-line');
    await press("Sposta l'inizio 50 m avanti");
    await press('Salva');
    backend
      .expectOne({ method: 'PUT', url: '/api/garmin/segments/7/line' })
      .flush(null, { status: 500, statusText: 'Server Error' });
    await settle(fixture);
    expect(el().querySelector('[role=alert]')?.classList).toContain('text-danger');
    expect(el().innerHTML).not.toMatch(/slate-|red-/);
  });
});
