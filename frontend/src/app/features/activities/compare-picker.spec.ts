import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import type { GarminActivity, GarminSimilarActivity, GarminSport } from '../garmin/garmin.service';
import { SEARCH_DELAY_MS } from '../../shared/search';
import { ComparePicker } from './compare-picker';

function activity(
  id: number,
  start: string,
  sport: GarminActivity['sport'] = 'running',
): GarminActivity {
  return {
    id,
    name: `Synthetic run ${id}`,
    type: sport === 'cycling' ? 'road_biking' : 'running',
    sport,
    start_time: start,
    duration_s: 3000,
    distance_m: 10_000,
    elevation_gain_m: 80,
    average_hr: 150,
    max_hr: 170,
    calories: 600,
    start_lat: 45.07,
    start_lon: 7.68,
    has_track: true,
    visibility: 'private',
  };
}

const THIS = activity(5, '2026-11-05T07:00:00Z');
const SIMILAR: GarminSimilarActivity[] = [
  { ...activity(3, '2026-11-01T07:00:00Z'), same_route: true },
  { ...activity(8, '2026-11-09T07:00:00Z'), same_route: false },
];
const SPORTS: GarminSport[] = [
  { sport: 'running', count: 10, types: [] },
  { sport: 'cycling', count: 4, types: [] },
];

describe('ComparePicker', () => {
  let backend: HttpTestingController;
  let fixture: ComponentFixture<ComparePicker>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    backend = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ComparePicker);
    fixture.componentRef.setInput('activity', THIS);
  });

  afterEach(() => backend.verify());

  const el = () => fixture.nativeElement as HTMLElement;

  async function settle(): Promise<void> {
    for (let i = 0; i < 5; i++) {
      await Promise.resolve();
    }
    await fixture.whenStable();
  }

  async function openPanel(): Promise<void> {
    await fixture.whenStable();
    const button = [...el().querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Confronta con'),
    )!;
    button.click();
    await settle();
    backend.expectOne('/api/garmin/activities/5/similar?limit=20').flush(SIMILAR);
    backend.expectOne('/api/garmin/sports').flush(SPORTS);
    await settle();
  }

  const links = () => [...el().querySelectorAll<HTMLAnchorElement>('li a')];

  it('asks nothing until opened, then lists the suggestions with the same route marked', async () => {
    await fixture.whenStable();
    backend.expectNone(() => true);
    await openPanel();
    expect(links().map((l) => l.textContent)).toEqual([
      expect.stringContaining('Synthetic run 3'),
      expect.stringContaining('Synthetic run 8'),
    ]);
    expect(links()[0].textContent).toContain('stesso percorso');
    expect(links()[1].textContent).not.toContain('stesso percorso');
  });

  it('links to the list in compare mode to pick any other activity', async () => {
    await openPanel();
    const other = [...el().querySelectorAll('a')].find((a) =>
      a.textContent?.includes("Scegli un'altra attività"),
    )!;
    expect(other.getAttribute('href')).toBe('/activities?compare=5');
  });

  it('puts the newer activity as a', async () => {
    await openPanel();
    // 3 is older than 5, 8 is newer
    expect(links()[0].getAttribute('href')).toBe('/activities/compare?a=5&b=3');
    expect(links()[1].getAttribute('href')).toBe('/activities/compare?a=8&b=5');
  });

  it('searches any activity by name, without listing this one', async () => {
    await openPanel();
    const input = el().querySelector<HTMLInputElement>('input[type="search"]')!;
    input.value = 'lungo';
    input.dispatchEvent(new Event('input'));
    await new Promise((resolve) => setTimeout(resolve, SEARCH_DELAY_MS + 50));
    await settle();
    const req = backend.expectOne((r) => r.url === '/api/garmin/activities');
    expect(req.request.params.get('q')).toBe('lungo');
    req.flush([THIS, activity(9, '2026-10-01T07:00:00Z')]);
    await settle();
    expect(links().map((l) => l.textContent)).toEqual([expect.stringContaining('Synthetic run 9')]);
  });

  it('lists at most 20 activities', async () => {
    await openPanel();
    const chip = [...el().querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Ciclismo'),
    )!;
    chip.click();
    await settle();
    const many = Array.from({ length: 21 }, (_, i) =>
      activity(100 + i, '2026-09-01T07:00:00Z', 'cycling'),
    );
    backend.expectOne((r) => r.url === '/api/garmin/activities').flush(many);
    await settle();
    expect(links()).toHaveLength(20);
  });

  it('goes back to the suggestions with an empty search box', async () => {
    await openPanel();
    const input = el().querySelector<HTMLInputElement>('input[type="search"]')!;
    input.value = 'lungo';
    input.dispatchEvent(new Event('input'));
    await new Promise((resolve) => setTimeout(resolve, SEARCH_DELAY_MS + 50));
    await settle();
    backend.expectOne((r) => r.url === '/api/garmin/activities').flush([]);
    await settle();
    const suggested = [...el().querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Suggerite'),
    )!;
    expect(suggested.getAttribute('aria-pressed')).toBe('false');
    suggested.click();
    await settle();
    expect(input.value).toBe('');
    expect(suggested.getAttribute('aria-pressed')).toBe('true');
    expect(links()).toHaveLength(2);
  });

  it('filters by another sport', async () => {
    await openPanel();
    const chip = [...el().querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Ciclismo'),
    )!;
    chip.click();
    await settle();
    const req = backend.expectOne((r) => r.url === '/api/garmin/activities');
    expect(req.request.params.get('sport')).toBe('cycling');
    req.flush([activity(11, '2026-09-01T07:00:00Z', 'cycling')]);
    await settle();
    expect(links()[0].getAttribute('href')).toBe('/activities/compare?a=5&b=11');
  });

  it('opens from an on-navy button into a white card with the shared pieces', async () => {
    await openPanel();
    const toggle = [...el().querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Confronta con'),
    )!;
    expect(toggle.classList).toContain('border-white/16');
    const panel = toggle.nextElementSibling!;
    for (const name of panel.querySelectorAll('li a > span:first-child')) {
      expect(name.classList).toContain('min-w-0');
      expect(name.querySelector('.font-bold')?.classList).toContain('wrap-anywhere');
    }
    for (const c of ['bg-white', 'rounded-2xl', 'text-navy']) {
      expect(panel.classList).toContain(c);
    }
    const chips = [...panel.querySelectorAll('button[aria-pressed]')];
    expect(chips.find((b) => b.getAttribute('aria-pressed') === 'true')?.classList).toContain(
      'bg-navy',
    );
    expect(panel.querySelector('input[type=search]')?.classList).toContain('bg-paper');
    const sameRoute = [...panel.querySelectorAll('span')].find(
      (s) => s.textContent?.trim() === 'stesso percorso',
    );
    expect(sameRoute?.classList).toContain('bg-pearl');
    expect(el().innerHTML).not.toMatch(/slate-|indigo-|gray-|emerald-|red-/);
  });
});
