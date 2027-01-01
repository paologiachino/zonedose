import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import type { GarminActivity, GarminSharing } from '../garmin/garmin.service';
import { VisibilitySwitch } from './visibility-switch';

const ACTIVITY: GarminActivity = {
  id: 5,
  name: 'Synthetic run',
  type: 'running',
  sport: 'running',
  start_time: '2026-11-05T07:00:00Z',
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
const NONE: GarminSharing = { consented_at: null, default_visibility: 'public' };
const GIVEN: GarminSharing = { consented_at: '2026-12-08T10:00:00Z', default_visibility: 'public' };

describe('VisibilitySwitch', () => {
  let backend: HttpTestingController;
  let fixture: ComponentFixture<VisibilitySwitch>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  const el = () => fixture.nativeElement as HTMLElement;
  const button = (text: string) =>
    [...el().querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;

  async function settle(): Promise<void> {
    for (let i = 0; i < 5; i++) {
      await Promise.resolve();
    }
    await fixture.whenStable();
  }

  async function open(sharing: GarminSharing, activity = ACTIVITY): Promise<void> {
    fixture = TestBed.createComponent(VisibilitySwitch);
    fixture.componentRef.setInput('activity', activity);
    await settle();
    backend.expectOne('/api/garmin/sharing').flush(sharing);
    await settle();
  }

  it('shows the stored visibility pressed', async () => {
    await open(GIVEN);
    expect(button('Privata').getAttribute('aria-pressed')).toBe('true');
    expect(button('Pubblica').getAttribute('aria-pressed')).toBe('false');
  });

  it('saves the other visibility', async () => {
    await open(GIVEN);
    button('Pubblica').click();
    await settle();
    const req = backend.expectOne({ method: 'PATCH', url: '/api/garmin/activities/5' });
    expect(req.request.body).toEqual({ visibility: 'public' });
    req.flush({ ...ACTIVITY, visibility: 'public' });
    await settle();
    expect(button('Pubblica').getAttribute('aria-pressed')).toBe('true');
    expect(el().querySelector('[role="alert"]')).toBeNull();
  });

  it('goes back to the stored value when saving fails', async () => {
    await open(GIVEN);
    button('Pubblica').click();
    await settle();
    backend
      .expectOne({ method: 'PATCH', url: '/api/garmin/activities/5' })
      .flush({ detail: 'Server error' }, { status: 500, statusText: 'Server Error' });
    await settle();
    expect(button('Privata').getAttribute('aria-pressed')).toBe('true');
    expect(el().querySelector('[role="alert"]')).not.toBeNull();
  });

  it('says a public activity is seen by nobody until sharing is on', async () => {
    await open(NONE, { ...ACTIVITY, visibility: 'public' });
    expect(el().textContent).toContain(
      'Diventa visibile agli altri solo quando attivi la condivisione',
    );
    const link = [...el().querySelectorAll('a')].find((a) =>
      a.textContent?.includes('Attiva la condivisione'),
    )!;
    expect(link.getAttribute('href')).toBe('/profile');
  });

  it('adds no note once sharing is on', async () => {
    await open(GIVEN);
    expect(el().textContent).not.toContain('Diventa visibile agli altri');
  });

  it('is a segmented control on navy, the chosen option coral with navy text', async () => {
    await open(GIVEN);
    expect(el().querySelector('[role=group]')?.classList).toContain('bg-white/8');
    expect(button('Privata').classList).toContain('bg-coral');
    expect(button('Privata').classList).toContain('text-navy');
    expect(button('Pubblica').classList).toContain('text-white');
    expect(el().innerHTML).not.toMatch(/slate-|indigo-|gray-|red-/);
  });

  it('writes its note and error for the navy band', async () => {
    await open(NONE, { ...ACTIVITY, visibility: 'public' });
    const note = [...el().querySelectorAll('p')].find((p) =>
      p.textContent?.includes('Diventa visibile'),
    )!;
    expect(note.classList).toContain('text-muted-on-navy');
    expect(note.querySelector('a')?.classList).toContain('text-coral');
    button('Privata').click();
    await settle();
    backend
      .expectOne({ method: 'PATCH', url: '/api/garmin/activities/5' })
      .flush({ detail: 'Server error' }, { status: 500, statusText: 'Server Error' });
    await settle();
    expect(el().querySelector('[role="alert"]')?.classList).toContain('text-coral-soft');
  });
});
