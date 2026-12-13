import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { proposal, segment } from '../../../testing/segments';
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

  const PROPOSED = '/api/garmin/segments?status=proposed';
  const cards = () => [...el().querySelectorAll<HTMLElement>('app-proposal-answer')];
  const text = (node: Element | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim();
  const press = (card: HTMLElement, label: string) =>
    [...card.querySelectorAll('button')].find((b) => text(b) === label)!.click();

  async function open(
    list: Segment[],
    url = '/segments',
    proposals: Segment[] = [],
  ): Promise<void> {
    harness = await RouterTestingHarness.create(url);
    backend.expectOne('/api/garmin/segments').flush(list);
    backend.expectOne(PROPOSED).flush(proposals);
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

  it('shows the proposals above the segments', async () => {
    const flat = proposal({ id: 21, kind: 'flat', length_m: 4000, average_grade: 0.2, gain_m: 8 });
    await open([RIDE], '/segments', [proposal(), flat]);
    const [climb, plain] = [...el().querySelectorAll('section li')].map(text);
    expect(climb).toContain('Salita di 3,2 km');
    expect(climb).toContain('6,1%');
    expect(climb).toContain('D+ 200 m');
    expect(climb).toContain('7 passaggi');
    expect(climb).toContain('migliore 11:42');
    expect(plain).toContain('Tratto in piano di 4 km');
    expect(cards().map((c) => c.querySelector('input')?.value)).toEqual([
      'Salita di 3,2 km al 6%',
      'Tratto in piano di 4 km',
    ]);
    expect(el().querySelector('section a[href="/segments/20"]')).not.toBeNull();
  });

  it('turns a proposal into a segment with the name typed', async () => {
    await open([RIDE], '/segments', [proposal(), proposal({ id: 21 })]);
    const typing = cards()[1].querySelector('input')!;
    typing.value = 'Half typed';
    typing.dispatchEvent(new Event('input'));
    const input = cards()[0].querySelector('input')!;
    input.value = '  Synthetic pass ';
    input.dispatchEvent(new Event('input'));
    press(cards()[0], 'Crea segmento');
    const request = backend.expectOne('/api/garmin/segments/20');
    expect(request.request.body).toEqual({ status: 'confirmed', name: 'Synthetic pass' });
    request.flush(segment({ id: 20, name: 'Synthetic pass', kind: 'climb' }));
    await settle(harness.fixture);
    // One more takes its place
    backend.expectOne(PROPOSED).flush([proposal({ id: 21 }), proposal({ id: 22 })]);
    await settle(harness.fixture);

    expect(cards()).toHaveLength(2);
    expect(cards()[0].querySelector('input')?.value).toBe('Half typed');
    expect(text(el().querySelector('[role=status]'))).toContain('Synthetic pass');
    expect(el().querySelectorAll('a[href="/segments/20"]')).toHaveLength(2);
    expect(document.activeElement?.textContent).toContain('Proposti');
  });

  it('dismisses a proposal', async () => {
    await open([], '/segments', [proposal()]);
    expect(el().textContent).not.toContain('Non hai ancora segmenti');
    press(cards()[0], 'Non mi interessa');
    const request = backend.expectOne('/api/garmin/segments/20');
    expect(request.request.body).toEqual({ status: 'dismissed' });
    request.flush(null);
    await settle(harness.fixture);
    backend.expectOne(PROPOSED).flush([]);
    await settle(harness.fixture);
    expect(cards()).toHaveLength(0);
    expect(el().textContent).toContain('Non hai ancora segmenti');
  });

  it('keeps a proposal whose answer failed', async () => {
    await open([], '/segments', [proposal()]);
    press(cards()[0], 'Crea segmento');
    backend
      .expectOne('/api/garmin/segments/20')
      .flush(null, { status: 500, statusText: 'Server Error' });
    await settle(harness.fixture);
    expect(text(cards()[0].querySelector('[role=alert]'))).toContain('Non è stato possibile');
    expect(cards()[0].querySelector('button')?.disabled).toBe(false);
  });

  it('shows the segments even without the proposals', async () => {
    harness = await RouterTestingHarness.create('/segments');
    backend.expectOne('/api/garmin/segments').flush([RIDE]);
    backend.expectOne(PROPOSED).flush(null, { status: 500, statusText: 'Server Error' });
    await settle(harness.fixture);
    expect(rows()).toHaveLength(1);
    expect(el().querySelector('[role=alert]')).toBeNull();
  });

  it('says when the list cannot be read', async () => {
    harness = await RouterTestingHarness.create('/segments');
    backend
      .expectOne('/api/garmin/segments')
      .flush(null, { status: 500, statusText: 'Server Error' });
    backend.expectOne(PROPOSED).flush([]);
    await settle(harness.fixture);
    expect(el().querySelector('[role=alert]')?.textContent).toContain(
      'Non è stato possibile caricare',
    );
    expect(el().textContent).not.toContain('Crea segmento');
  });
});
