import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter, Router } from '@angular/router';
import type { Mock } from 'vitest';

import { noPoi } from '../../../testing/poi';
import { fakeAttachments } from '../../../testing/attachments';
import { pass, segment, segmentDetail } from '../../../testing/segments';
import { settle } from '../../../testing/settle';
import { fakeWebcams } from '../../../testing/webcams';
import { Confirm } from '../../core/confirm';
import { ChartRenderer } from '../../shared/charts/chart-renderer';
import { FakeChartRenderer } from '../../shared/charts/fake-chart-renderer';
import { TrackMapRenderer } from '../activities/track-map';
import { SegmentDetailPage } from './segment-detail';
import { SegmentEnds } from './segment-ends';
import { SegmentDetail } from './segments.service';
import { RoutesService } from '../routes/routes.service';

describe('SegmentDetailPage', () => {
  let backend: HttpTestingController;
  let fixture: ComponentFixture<SegmentDetailPage>;
  let confirmed: boolean;
  let charts: FakeChartRenderer;
  let drawn: number;
  /** What a map that can be drawn is asked; null for a browser without one. */
  let handle: Record<string, Mock> | null;

  beforeEach(() => {
    confirmed = true;
    charts = new FakeChartRenderer();
    drawn = 0;
    handle = null;
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        fakeWebcams(),
        fakeAttachments(),
        provideRouter([{ path: '**', children: [] }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Confirm, useValue: { ask: () => confirmed } },
        { provide: ChartRenderer, useValue: charts },
        {
          provide: TrackMapRenderer,
          useValue: {
            render: async () => {
              drawn++;
              return (
                handle && {
                  setStyle: async () => true,
                  highlight: () => undefined,
                  position: () => undefined,
                  remove: () => undefined,
                  ...handle,
                }
              );
            },
          },
        },
      ],
    });
    backend = TestBed.inject(HttpTestingController);
    vi.spyOn(TestBed.inject(RoutesService), 'planner').mockResolvedValue(true);
    fixture = TestBed.createComponent(SegmentDetailPage);
  });

  afterEach(() => {
    noPoi(backend);
    backend.verify();
  });

  const el = () => fixture.nativeElement as HTMLElement;
  const text = (node: Element | null) => node?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const rows = () => [...el().querySelectorAll('tbody tr')];
  const button = (label: string) =>
    [...el().querySelectorAll('button')].find((b) => text(b) === label)!;

  async function open(detail: SegmentDetail = segmentDetail()): Promise<void> {
    fixture.componentRef.setInput('id', String(detail.id));
    await settle(fixture);
    backend.expectOne(`/api/garmin/segments/${detail.id}`).flush(detail);
    await settle(fixture);
  }

  it('shows the figures, the map, the profile and the times by date', async () => {
    await open();
    expect(text(el().querySelector('h1'))).toBe('Synthetic climb');
    expect(text(el().querySelector('dl'))).toContain('3,20 km');
    expect(text(el().querySelector('dl'))).toContain('6,1%');
    expect(drawn).toBe(1);
    const labels = [...el().querySelectorAll('[role=img]')].map((n) =>
      n.getAttribute('aria-label'),
    );
    expect(labels).toContain('Profilo altimetrico, quota da 300 a 495 m');
    expect(labels).toContain('Distacco dei 2 passaggi dal migliore, 11:42, in ordine di data');
    // The profile here is only to look at
    expect(charts.actions).toEqual([]);
  });

  it('has other segments, points of interest and weather in the menu of its map', async () => {
    handle = { segments: vi.fn(), places: vi.fn(), pois: vi.fn() };
    await open();
    await settle(fixture);
    el().querySelector<HTMLButtonElement>('[aria-label="Cosa mostra la mappa"]')!.click();
    await settle(fixture);
    const turnOn = async (label: string) => {
      const row = [...el().querySelectorAll('#layers-panel label')].find((l) => text(l) === label)!;
      const input = row.querySelector('input')!;
      expect(input.checked).toBe(false);
      input.click();
      await settle(fixture);
    };
    await turnOn('I miei segmenti');
    backend
      .expectOne('/api/garmin/segments')
      .flush([segment(), segment({ id: 8, name: 'Next one' })]);
    await turnOn('Dati meteo');
    const request = backend.expectOne('/api/routes/conditions');
    expect(request.request.body.points[0]).toMatchObject({ lon: 7.68, lat: 45.07 });
    request.flush(null, { status: 204, statusText: 'No Content' });
    backend
      .expectOne('/api/routes/stations')
      .flush(null, { status: 204, statusText: 'No Content' });
    await settle(fixture);
    expect(handle['segments'].mock.lastCall![0].map((s: { name: string }) => s.name)).toEqual([
      'Next one',
    ]);
    expect(text(el().querySelector('#layers-panel'))).toContain('Il meteo non è disponibile.');
  });

  it('opens the planner with a similar tour', async () => {
    await open();
    const link = [...el().querySelectorAll('a')].find((a) => text(a) === 'Pianifica tour simile');
    expect(link?.getAttribute('href')).toMatch(/^\/routes\/new\?segment=\d+$/);
  });

  it('ranks the passes, each with a link to its activity', async () => {
    await open();
    expect(rows()).toHaveLength(2);
    const [first, second] = rows().map(text);
    // The tests run without the app's Italian locale
    expect(first).toMatch(/12 \S+ 2026/);
    expect(first).toContain('11:42');
    expect(first).toContain('16,4 km/h');
    expect(first).toContain('268 W');
    expect(second).toContain('11:58');
    expect(second).toContain('11:51');
    expect(second).toContain('+0:16');
    expect(first).not.toContain('giro');
    expect(rows()[1].querySelector('a')?.getAttribute('href')).toBe('/activities/12');
  });

  it('tells the laps of one activity apart', async () => {
    await open(
      segmentDetail({
        ranking: [pass({ number: 2 }), pass({ number: 1, seconds: 720, rank: 2, behind_s: 18 })],
      }),
    );
    expect(rows().map(text)).toEqual([
      expect.stringContaining('giro 2'),
      expect.stringContaining('giro 1'),
    ]);
  });

  it('shows the pace of a hike, and no power column without a power meter', async () => {
    await open(
      segmentDetail({
        sport: 'hiking',
        ranking: [pass({ average_speed_mps: 1, average_power_w: null })],
      }),
    );
    const head = text(el().querySelector('thead'));
    expect(head).toContain('Passo');
    expect(head).not.toContain('Potenza');
    expect(text(rows()[0])).toContain('16:40 /km');
    // One pass is not a trend
    expect(text(el())).not.toContain('Tempi per data');
  });

  it('shows the technique of each ski pass', async () => {
    await open(
      segmentDetail({
        sport: 'cross_country_skiing',
        ranking: [pass({ activity_type: 'skate_skiing_ws' })],
      }),
    );
    expect(text(rows()[0])).toContain('Sci di fondo, pattinato');
  });

  it('says while the past is still being compared, and when there is no pass', async () => {
    await open(segmentDetail({ complete: false, passes: 0, best_s: null, ranking: [] }));
    expect(text(el().querySelector('[role=status]'))).toContain('attività passate');
    expect(text(el())).toContain('Nessun passaggio');
    expect(el().querySelector('table')).toBeNull();
  });

  it('renames the segment', async () => {
    await open();
    button('Rinomina').click();
    await settle(fixture);
    const input = el().querySelector<HTMLInputElement>('form input')!;
    expect(input.value).toBe('Synthetic climb');
    input.value = '  New name ';
    input.dispatchEvent(new Event('input'));
    await settle(fixture);
    button('Salva').click();
    button('Salva').click();
    const req = backend.expectOne({ method: 'PATCH', url: '/api/garmin/segments/7' });
    expect(req.request.body).toEqual({ name: 'New name' });
    req.flush(segment({ name: 'New name' }));
    await settle(fixture);
    expect(text(el().querySelector('h1'))).toBe('New name');
    expect(el().querySelector('form')).toBeNull();
    expect(rows()).toHaveLength(2);
  });

  it('keeps the form open when the name cannot be saved', async () => {
    await open();
    button('Rinomina').click();
    await settle(fixture);
    button('Salva').click();
    backend
      .expectOne({ method: 'PATCH', url: '/api/garmin/segments/7' })
      .flush(null, { status: 500, statusText: 'Server Error' });
    await settle(fixture);
    expect(text(el().querySelector('[role=alert]'))).toContain('rinominare');
    expect(el().querySelector('form')).not.toBeNull();
  });

  it('moves its ends, and says how many passes it has now', async () => {
    await open();
    button('Modifica inizio e fine').click();
    await settle(fixture);
    backend.expectOne('/api/garmin/activities/11/track');
    const ends = fixture.debugElement.query(By.directive(SegmentEnds));
    expect(ends.componentInstance.segment().id).toBe(7);
    expect(el().querySelector('app-elevation-profile')).toBeNull();

    ends.triggerEventHandler('saved', segmentDetail({ length_m: 3100, passes: 3 }));
    await settle(fixture);
    // Beside the map, where the eyes are after saving
    expect(text(el().querySelector('[aria-labelledby=track-title] [role=status]'))).toBe(
      'Segmento aggiornato: ora ha 3 passaggi, prima 2.',
    );
    expect(text(el().querySelector('dl'))).toContain('3,10 km');
    expect(el().querySelector('app-segment-ends')).toBeNull();
    expect(el().querySelector('app-elevation-profile')).not.toBeNull();
  });

  it('deletes only after a confirmation, then goes back to the list', async () => {
    await open();
    confirmed = false;
    button('Elimina').click();
    backend.expectNone({ method: 'DELETE' });
    confirmed = true;
    button('Elimina').click();
    backend.expectOne({ method: 'DELETE', url: '/api/garmin/segments/7' }).flush(null);
    await settle(fixture);
    expect(TestBed.inject(Router).url).toBe('/segments');
  });

  it('says when there is no such segment, without asking for a bad id', async () => {
    fixture.componentRef.setInput('id', '9');
    await settle(fixture);
    backend
      .expectOne('/api/garmin/segments/9')
      .flush(null, { status: 404, statusText: 'Not Found' });
    await settle(fixture);
    expect(text(el())).toContain("Non c'è un segmento con questo indirizzo");

    fixture.componentRef.setInput('id', 'abc');
    await settle(fixture);
    expect(text(el())).toContain("Non c'è un segmento con questo indirizzo");
  });

  it('drops the answer for a segment left in the meantime', async () => {
    fixture.componentRef.setInput('id', '7');
    await settle(fixture);
    const old = backend.expectOne('/api/garmin/segments/7');
    await open(segmentDetail({ id: 8, name: 'Second climb' }));
    old.flush(segmentDetail());
    await settle(fixture);
    expect(text(el().querySelector('h1'))).toBe('Second climb');
  });

  it('asks for an answer when it is a proposal', async () => {
    await open(segmentDetail({ status: 'proposed', kind: 'climb', name: '' }));
    expect(text(el().querySelector('h1'))).toBe('Salita di 3,2 km al 6%');
    expect(button('Rinomina')).toBeUndefined();
    expect(button('Elimina')).toBeUndefined();
    expect(button('Modifica inizio e fine')).toBeUndefined();
    button('Crea segmento').click();
    const request = backend.expectOne('/api/garmin/segments/7');
    expect(request.request.body).toEqual({ status: 'confirmed', name: 'Salita di 3,2 km al 6%' });
    request.flush(segment({ kind: 'climb', name: 'Salita di 3,2 km al 6%' }));
    await settle(fixture);
    expect(button('Crea segmento')).toBeUndefined();
    expect(button('Rinomina')).toBeDefined();
    expect(rows()).toHaveLength(2);
  });

  it('goes back to the list when the proposal is dismissed', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate');
    await open(segmentDetail({ status: 'proposed', kind: 'flat', name: '' }));
    button('Non mi interessa').click();
    backend.expectOne('/api/garmin/segments/7').flush(null);
    await settle(fixture);
    expect(navigate).toHaveBeenCalledWith(['/segments']);
  });

  describe('look', () => {
    const OLD = /slate-|indigo-|emerald-|amber-|red-/;

    it('has the shared buttons', async () => {
      await open();
      expect(button('Rinomina').classList).toContain('border-line');
      expect(button('Modifica inizio e fine').classList).toContain('border-line');
      expect(button('Elimina').classList).toContain('text-danger');
      button('Rinomina').click();
      await settle(fixture);
      expect(button('Salva').classList).toContain('bg-navy');
      expect(button('Annulla').classList).toContain('border-line');
      expect(el().querySelector('form input')?.classList).toContain('bg-paper');
    });

    it('shows its figures in one card', async () => {
      await open();
      const list = el().querySelector('app-figure-list')!;
      expect(list.querySelectorAll('dt')).toHaveLength(6);
      const badge = [...el().querySelectorAll('span')].find((b) => text(b) === 'Ciclismo');
      expect(badge?.classList).toContain('bg-pearl');
      expect(text(el().querySelector('app-terrain-icon')!.parentElement!)).toBe('Salita');
    });

    it('ranks the passes in a card, the first in coral', async () => {
      await open();
      const wrapper = el().querySelector('table')!.parentElement!;
      expect(wrapper.classList).toContain('rounded-2xl');
      expect(wrapper.classList).toContain('border-hairline');
      const place = (row: Element) => row.querySelector('td span')!;
      expect(place(rows()[0]).classList).toContain('bg-coral');
      expect(place(rows()[0]).classList).toContain('text-navy');
      expect(text(place(rows()[0]))).toBe('1');
      expect(place(rows()[1]).classList).toContain('bg-pearl');
      expect(rows()[0].querySelector('a')?.classList).toContain('text-navy');
      expect(el().querySelector('thead')?.classList).toContain('text-muted');
    });

    it('keeps notices and the chart in the shared look', async () => {
      await open(segmentDetail({ complete: false }));
      for (const h of el().querySelectorAll('h2')) {
        expect(h.classList).toContain('text-[22px]');
        expect(h.classList).toContain('font-bold');
      }
      expect(el().querySelector('[role=status]')?.classList).toContain('bg-pearl');
      const figure = el().querySelector('app-segment-times')!.closest('figure')!;
      expect(figure.classList).toContain('shadow-raised');
      expect(figure.classList).toContain('rounded-2xl');
      expect(el().innerHTML).not.toMatch(OLD);
    });

    it('puts a proposal in a pearl box', async () => {
      await open(segmentDetail({ status: 'proposed', kind: 'climb', name: '' }));
      expect(el().querySelector('section[aria-label="Proposta"]')?.classList).toContain('bg-pearl');
    });

    it('shows errors in the shared alert', async () => {
      fixture.componentRef.setInput('id', '9');
      await settle(fixture);
      backend.expectOne('/api/garmin/segments/9').flush(null, { status: 500, statusText: 'Error' });
      await settle(fixture);
      expect(el().querySelector('[role=alert]')?.classList).toContain('border-danger-line');
    });
  });

  it('has a map as large as the window, at its own address', async () => {
    handle = { segments: vi.fn(), places: vi.fn(), pois: vi.fn() };
    await open();
    await settle(fixture);
    el().querySelector<HTMLButtonElement>('[aria-label="Mappa a schermo intero"]')!.click();
    await settle(fixture);
    expect(TestBed.inject(Router).url).toBe('/?view=map');
    await settle(fixture);
    expect(el().querySelector('app-full-map h1')!.textContent).toContain('Synthetic climb');
    expect(text(el().querySelector('app-full-map'))).toContain('I tuoi passaggi');
    expect(el().querySelectorAll('app-full-map ol li')).toHaveLength(2);
    expect(button('Tempi per data')).toBeDefined();
    // What changes the segment stays on its page
    expect(button('Elimina')).toBeUndefined();
    expect(button('Modifica inizio e fine')).toBeUndefined();
  });
});
