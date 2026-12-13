import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { segment } from '../../../testing/segments';
import { settle } from '../../../testing/settle';
import { Segment } from './segments.service';
import { Segments } from './segments';

const RIDE = segment();
const HIKE = segment({
  id: 8,
  sport: 'hiking',
  name: 'Synthetic trail',
  passes: 0,
  best_s: null,
  last_pass_at: null,
});

describe('Segments', () => {
  let backend: HttpTestingController;
  let harness: RouterTestingHarness;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'segments', component: Segments }], withComponentInputBinding()),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  const el = () => harness.routeNativeElement as HTMLElement;
  const rows = () => [...el().querySelectorAll<HTMLAnchorElement>('li a')];
  const chip = (text: string) =>
    [...el().querySelectorAll('button')].find((b) => b.textContent?.includes(text));

  async function open(list: Segment[], url = '/segments'): Promise<void> {
    harness = await RouterTestingHarness.create(url);
    backend.expectOne('/api/garmin/segments').flush(list);
    await settle(harness.fixture);
  }

  it('lists each segment with its figures and a link', async () => {
    await open([RIDE]);
    const [row] = rows();
    expect(row.getAttribute('href')).toBe('/segments/7');
    const text = row.textContent?.replace(/\s+/g, ' ');
    expect(text).toContain('Synthetic climb');
    expect(text).toContain('Ciclismo');
    expect(text).toContain('3,20 km');
    expect(text).toContain('6,1%');
    expect(text).toContain('200 m');
    expect(text).toContain('2 passaggi');
    expect(text).toContain('11:42');
    // One sport: nothing to filter
    expect(chip('Tutti')).toBeUndefined();
  });

  it('says when a segment has no pass', async () => {
    await open([HIKE]);
    expect(rows()[0].textContent).toContain('Nessun passaggio');
  });

  it('filters by sport and keeps the choice in the address', async () => {
    await open([RIDE, HIKE]);
    expect(rows()).toHaveLength(2);
    chip('Escursionismo')!.click();
    await settle(harness.fixture);
    expect(TestBed.inject(Router).url).toBe('/segments?sport=hiking');
    expect(rows().map((r) => r.getAttribute('href'))).toEqual(['/segments/8']);
    expect(chip('Escursionismo')!.getAttribute('aria-pressed')).toBe('true');
    chip('Tutti')!.click();
    await settle(harness.fixture);
    expect(TestBed.inject(Router).url).toBe('/segments');
    expect(rows()).toHaveLength(2);
  });

  it('ignores a sport in the address that has no segments', async () => {
    await open([RIDE], '/segments?sport=hiking');
    expect(rows()).toHaveLength(1);
  });

  it('explains how to create one when there are none', async () => {
    await open([]);
    expect(el().textContent).toContain('Crea segmento');
    expect(el().querySelector('a[href="/activities"]')).not.toBeNull();
  });

  it('says when the list cannot be read', async () => {
    harness = await RouterTestingHarness.create('/segments');
    backend
      .expectOne('/api/garmin/segments')
      .flush(null, { status: 500, statusText: 'Server Error' });
    await settle(harness.fixture);
    expect(el().querySelector('[role=alert]')?.textContent).toContain(
      'Non è stato possibile caricare',
    );
    expect(el().textContent).not.toContain('Crea segmento');
  });
});
