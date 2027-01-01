import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { activitySegment } from '../../../testing/segments';
import { settle } from '../../../testing/settle';
import { ActivitySegments } from './activity-segments';
import { ActivitySegment } from './segments.service';

const URL = '/api/garmin/activities/5/segments';

describe('ActivitySegments', () => {
  let backend: HttpTestingController;
  let fixture: ComponentFixture<ActivitySegments>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    backend = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ActivitySegments);
    fixture.componentRef.setInput('activityId', 5);
  });

  afterEach(() => backend.verify());

  const el = () => fixture.nativeElement as HTMLElement;
  const rows = () =>
    [...el().querySelectorAll('li')].map((r) => r.textContent?.replace(/\s+/g, ' ').trim());

  async function open(passes: ActivitySegment[]): Promise<void> {
    await settle(fixture);
    backend.expectOne(URL).flush(passes);
    await settle(fixture);
  }

  it('shows each pass with its place and the gap from the best', async () => {
    await open([
      activitySegment(),
      activitySegment({ segment_id: 8, name: 'Synthetic flat', rank: 1, of: 3, behind_s: 0 }),
      activitySegment({ segment_id: 9, name: 'New one', rank: 1, of: 1, behind_s: 0 }),
    ]);
    const [second, best, only] = rows();
    expect(second).toContain('Synthetic climb');
    expect(second).toContain('3,20 km');
    expect(second).toContain('11:58');
    expect(second).toContain('+0:16 dal primo');
    expect(second).toContain('7 passaggi');
    expect(best).toContain('Miglior tempo');
    expect(best).not.toContain('dal primo');
    expect(only).toContain('Unico passaggio');
    const badges = [...el().querySelectorAll('li')].map((r) => r.querySelector('app-place-badge'));
    expect(badges.map((badge) => badge?.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
      '2ºposto 2 di 7',
      '1ºposto 1 di 3',
      // Nothing to be first among
      undefined,
    ]);
    expect(el().querySelector('li a')?.getAttribute('href')).toBe('/segments/7');
  });

  it('tells the laps apart', async () => {
    await open([
      activitySegment(),
      activitySegment({ number: 2 }),
      activitySegment({ segment_id: 8 }),
    ]);
    const [one, two, other] = rows();
    expect(one).toContain('giro 1');
    expect(two).toContain('giro 2');
    expect(other).not.toContain('giro');
  });

  it('says when there is none', async () => {
    await open([]);
    expect(el().textContent).toContain('Nessun segmento in questa attività');
  });

  it('says when they cannot be read', async () => {
    await settle(fixture);
    backend.expectOne(URL).flush(null, { status: 500, statusText: 'Server Error' });
    await settle(fixture);
    const alert = el().querySelector('[role=alert]');
    expect(alert?.textContent).toContain('caricare i segmenti');
    expect(alert?.classList).toContain('text-danger');
    expect(el().textContent).not.toContain('Nessun segmento');
  });

  it('reads them again when asked, dropping an older answer', async () => {
    await settle(fixture);
    const old = backend.expectOne(URL);
    void fixture.componentInstance.reload();
    backend.expectOne(URL).flush([activitySegment()]);
    await settle(fixture);
    old.flush([]);
    await settle(fixture);
    expect(rows()).toHaveLength(1);
  });

  it('uses the shared look', async () => {
    await open([
      activitySegment(),
      activitySegment({ segment_id: 8, name: 'Synthetic flat', rank: 1, of: 3, behind_s: 0 }),
    ]);
    const heading = el().querySelector('h2')!;
    expect(heading.classList).toContain('text-[22px]');
    expect(heading.classList).toContain('font-bold');
    const link = el().querySelector('li a')!;
    expect(link.classList).toContain('text-navy');
    expect(link.classList).toContain('wrap-anywhere');
    const best = [...el().querySelectorAll('p')].find(
      (p) => p.textContent?.trim() === 'Miglior tempo',
    );
    expect(best?.classList).toContain('text-ok');
    expect(el().querySelector('ul')?.classList).toContain('divide-hairline');
    expect(el().innerHTML).not.toMatch(/slate-|indigo-|emerald-|red-/);
  });
});
