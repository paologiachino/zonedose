import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { provideFakeSession, USERS } from '../../../testing/fake-session';
import { routes } from '../../app.routes';
import type { GarminActivityDetail, GarminTrack, Sport } from '../garmin/garmin.service';
import { GarminStatusStore } from '../garmin/garmin-status.store';

/** A synthetic activity detail with zones and a power curve. */
function detail(id: number, start: string, sport: Sport = 'running'): GarminActivityDetail {
  return {
    activity: {
      id,
      name: `Synthetic loop ${id}`,
      type: sport === 'cycling' ? 'road_biking' : 'running',
      sport,
      start_time: start,
      duration_s: 3200 - id * 60,
      distance_m: 10_000,
      elevation_gain_m: 80,
      average_hr: 150 - id,
      max_hr: 172,
      calories: 600,
      start_lat: 45.07,
      start_lon: 7.68,
      has_track: true,
    },
    durations: { moving_s: 3150 - id * 60, elapsed_s: 3200 - id * 60 },
    elevation: { loss_m: 78, min_m: 230, max_m: 310 },
    speed: { average_mps: 3.3 - id * 0.05, max_mps: 4.8, grade_adjusted_mps: null },
    cadence: { run_average_spm: 172, run_max_spm: 190, bike_average_rpm: null, bike_max_rpm: null },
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
      curve: [{ seconds: 60, watts: 300 + id }],
    },
    training: {
      aerobic_effect: 3,
      anaerobic_effect: 1,
      effect_label: null,
      load: 120,
      vo2max: null,
    },
    hr_zones_s: [300, 900, 1200, 500, 100],
    power_zones_s: null,
    respiration_avg: null,
    body_battery_change: null,
  };
}

function track(id: number): GarminTrack {
  return {
    activity_id: id,
    started_at: '2026-11-01T06:30:00Z',
    coordinates: [
      [7.68, 45.07],
      [7.681, 45.071],
    ],
    seconds: [0, 60],
    altitude_m: [240, 242],
    heart_rate: [140, 150],
    distance_m: [0, 200],
    speed_mps: [3.3, 3.4],
    power_w: [null, null],
    cadence_rpm: [85, 86],
  };
}

async function settle(harness: RouterTestingHarness): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await Promise.resolve();
  }
  await harness.fixture.whenStable();
}

describe('comparison page', () => {
  let backend: HttpTestingController;
  let harness: RouterTestingHarness;
  const notFound = { status: 404, statusText: 'Not Found' };
  const NEWER = detail(2, '2026-11-08T07:00:00Z');
  const OLDER = detail(1, '2026-11-01T07:00:00Z');

  beforeEach(() => {
    harness = undefined!;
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
  });

  afterEach(() => backend.verify());

  async function open(url: string): Promise<HTMLElement> {
    harness ??= await RouterTestingHarness.create();
    void harness.navigateByUrl(url);
    await settle(harness);
    return harness.routeNativeElement as HTMLElement;
  }

  /** Answers the four requests of a comparison; null answers 404. */
  async function answer(
    a: GarminActivityDetail | null,
    b: GarminActivityDetail | null,
    ta: GarminTrack | null,
    tb: GarminTrack | null,
    ids = [2, 1],
  ): Promise<HTMLElement> {
    const reply = (url: string, body: object | null) => {
      const req = backend.expectOne(url);
      if (body) {
        req.flush(body);
      } else {
        req.flush({ detail: 'Not found' }, notFound);
      }
    };
    reply(`/api/garmin/activities/${ids[0]}`, a);
    reply(`/api/garmin/activities/${ids[1]}`, b);
    reply(`/api/garmin/activities/${ids[0]}/track`, ta);
    reply(`/api/garmin/activities/${ids[1]}/track`, tb);
    await settle(harness);
    await settle(harness);
    return harness.routeNativeElement as HTMLElement;
  }

  it('loads both activities and shows the summary side by side', async () => {
    await open('/activities/compare?a=2&b=1');
    const page = await answer(NEWER, OLDER, track(2), track(1));

    expect(page.querySelector('app-page-header h1')?.textContent).toContain('Confronto');
    expect(page.textContent).toContain('Synthetic loop 2');
    expect(page.textContent).toContain('Synthetic loop 1');
    expect(page.textContent).toContain('Riepilogo');
    expect(page.textContent).toContain('Valori minimi, medi, massimi');
    expect(page.textContent).toContain('Tempo nelle zone');
    expect(page.textContent).toContain('Curva di potenza');
    expect(page.textContent).toContain('Grafici');
    // 3080 s against 3140 s over the same distance: one minute faster, in green
    const duration = [...page.querySelectorAll('tr')].find((r) =>
      r.textContent?.includes('Durata'),
    )!;
    expect(duration.textContent).toContain('−1:00');
    expect(duration.querySelector('.text-emerald-700')).not.toBeNull();
  });

  it('asks for two different activities', async () => {
    const page = await open('/activities/compare?a=1&b=1');
    expect(page.textContent).toContain('Scegli due attività diverse');
  });

  it('says when an id is not a number or an activity is not found', async () => {
    let page = await open('/activities/compare?a=x&b=1');
    expect(page.textContent).toContain('Attività non trovata');

    await open('/activities/compare?a=2&b=1');
    page = await answer(NEWER, null, track(2), null);
    expect(page.textContent).toContain('Attività non trovata');
  });

  it('keeps the summary when a track is missing, without charts', async () => {
    await open('/activities/compare?a=2&b=1');
    const page = await answer(NEWER, OLDER, null, track(1));
    expect(page.textContent).toContain('Riepilogo');
    expect(page.textContent).toContain('Tempo nelle zone');
    expect(page.textContent).not.toContain('Grafici');
  });

  it('colours nothing across sports and says so', async () => {
    await open('/activities/compare?a=2&b=1');
    const page = await answer(NEWER, detail(1, '2026-11-01T07:00:00Z', 'cycling'), null, null);
    expect(page.textContent).toContain('Sport diversi: i valori non sono colorati');
    expect(page.querySelector('.text-emerald-700, .text-rose-700')).toBeNull();
  });

  it('swaps the two activities', async () => {
    await open('/activities/compare?a=2&b=1');
    const page = await answer(NEWER, OLDER, null, null);
    const swap = [...page.querySelectorAll('a')].find((l) => l.textContent?.includes('Scambia'))!;
    expect(swap.getAttribute('href')).toBe('/activities/compare?a=1&b=2');
  });
});
