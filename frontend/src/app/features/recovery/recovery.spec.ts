import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { curve, daily, dayDetail } from '../../../testing/daily';
import { settle } from '../../../testing/settle';
import { ChartRenderer } from '../../shared/charts/chart-renderer';
import { FakeChartRenderer } from '../../shared/charts/fake-chart-renderer';
import { GarminCurve, GarminDayDetail, GarminService } from '../garmin/garmin.service';
import { Recovery } from './recovery';

const DAY = '2026-12-05';

const FULL: Partial<GarminDayDetail> = {
  resting_hr: 48,
  hr_min: 44,
  hr_max: 156,
  hrv_status: 'BALANCED',
  hrv_last_night: 52,
  hrv_weekly_avg: 49,
  hrv_balanced_low: 44,
  hrv_balanced_high: 60,
  hrv_5min_high: 78,
  sleep_score: 82,
  sleep_quality: 'GOOD',
  sleep_s: 25080,
  deep_sleep_s: 4680,
  light_sleep_s: 13920,
  rem_sleep_s: 6480,
  awake_s: 2520,
  sleep_start: '2026-12-04T23:10:00',
  sleep_end: '2026-12-05T06:50:00',
  awake_count: 2,
  sleep_respiration: 13.4,
  sleep_hr: 51,
  sleep_spo2_avg: 95,
  sleep_spo2_min: 89,
  sleep_scores: [
    { key: 'remPercentage', value: 27, quality: 'GOOD', optimal_low: 21, optimal_high: 31 },
    { key: 'somethingNew', value: 3, quality: 'FAIR', optimal_low: null, optimal_high: null },
  ],
  body_battery_high: 88,
  body_battery_low: 27,
  body_battery_charged: 61,
  body_battery_drained: 55,
};

describe('Recovery', () => {
  let api: {
    day: ReturnType<typeof vi.fn>;
    curve: ReturnType<typeof vi.fn>;
    daily: ReturnType<typeof vi.fn>;
  };
  let charts: FakeChartRenderer;
  let harness: RouterTestingHarness;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 7, 9, 0));
    api = {
      day: vi.fn((date: string) => Promise.resolve(dayDetail(date, FULL))),
      curve: vi.fn((date: string) =>
        Promise.resolve(
          curve(date, { times: [`${date}T01:00:00`, `${date}T01:05:00`], values: [48, 56] }),
        ),
      ),
      daily: vi
        .fn()
        .mockResolvedValue([
          daily('2026-11-28', { resting_hr: 60 }),
          daily('2026-12-03', { resting_hr: 46, hrv_last_night: 50 }),
          daily(DAY, { resting_hr: 49, hrv_last_night: 52 }),
          daily('2026-12-06', { resting_hr: 70 }),
        ]),
    };
    charts = new FakeChartRenderer();
    TestBed.configureTestingModule({
      providers: [
        provideRouter(
          [
            { path: 'recovery/:metric/:date', component: Recovery },
            { path: '**', children: [] },
          ],
          withComponentInputBinding(),
        ),
        { provide: GarminService, useValue: api },
        { provide: ChartRenderer, useValue: charts },
      ],
    });
  });

  afterEach(() => vi.useRealTimers());

  async function open(path: string): Promise<HTMLElement> {
    harness ??= await RouterTestingHarness.create();
    await harness.navigateByUrl(path);
    await settle(harness.fixture);
    return harness.routeNativeElement as HTMLElement;
  }

  beforeEach(() => (harness = undefined as unknown as RouterTestingHarness));

  /** The band's figures, tiles and chips, by label; a no-break space reads as a space. */
  function figures(page: HTMLElement): Record<string, string> {
    const values = page.querySelector('[aria-label="Valori del giorno"]');
    const read = (node: Element, part: string) =>
      node.querySelector(`[data-part="${part}"]`)!.textContent!.replace(/\s+/g, ' ').trim();
    return Object.fromEntries(
      [...(values?.querySelectorAll('app-figure-tile, [data-test="figure-chip"]') ?? [])].map(
        (f) => [read(f, 'label'), read(f, 'value')],
      ),
    );
  }

  function href(page: HTMLElement, label: string): string | null | undefined {
    return page.querySelector(`a[aria-label="${label}"]`)?.getAttribute('href');
  }

  it('shows the night of the HRV with its figures and readings', async () => {
    const page = await open(`/recovery/hrv/${DAY}`);

    expect(page.querySelector('h1')?.textContent).toContain('HRV');
    expect(page.querySelector('app-page-header')?.textContent).toContain(
      'Notte tra venerdì 4 e sabato 5 dicembre 2026',
    );
    expect(figures(page)).toEqual({
      'Media della notte': '52 ms',
      'Media 7 giorni': '49 ms',
      'Massimo su 5 minuti': '78 ms',
      'Fascia equilibrata': '44–60 ms',
    });
    expect(api.curve).toHaveBeenCalledExactlyOnceWith(DAY, 'hrv');
    expect(page.querySelector('app-day-curve [role="img"]')?.getAttribute('aria-label')).toBe(
      'HRV nella notte: da 48 a 56 ms',
    );
  });

  it('shows the composition of the sleep without asking for a curve', async () => {
    const page = await open(`/recovery/sleep/${DAY}`);

    expect(figures(page)).toEqual({
      Punteggio: '82 /100',
      Durata: '6h 58m',
      'Inizio sonno': '23:10',
      Sveglia: '06:50',
      Risvegli: '2',
      Respirazione: '13,4 /min',
      'Battito medio': '51 bpm',
      Ossigenazione: '95 % · minima 89 %',
    });
    const phases = page.querySelector('[aria-label="Fasi del sonno"]')!.textContent!;
    for (const text of ['Profondo', '1h 18m', 'Leggero', '3h 52m', 'REM', '1h 48m', 'Sveglio']) {
      expect(phases).toContain(text);
    }
    // Garmin's names for the components are not documented: only the known ones are shown
    const scores = page.querySelector('[aria-label="Componenti del punteggio"]')!.textContent!;
    expect(scores).toContain('Sonno REM');
    expect(scores).toContain('27 %');
    expect(scores).toContain('ideale 21–31 %');
    expect(scores).not.toContain('somethingNew');
    expect(api.curve).not.toHaveBeenCalled();
  });

  it('shows what charged and drained the Body Battery', async () => {
    api.curve.mockResolvedValue(
      curve(DAY, {
        curve: 'body-battery',
        times: [`${DAY}T00:00:00`, `${DAY}T07:00:00`],
        values: [40, 88],
        events: [
          { type: 'SLEEP', start: `${DAY}T00:30:00`, duration_s: 23400, impact: 48 },
          { type: 'ACTIVITY', start: `${DAY}T17:00:00`, duration_s: 3600, impact: -22 },
        ],
      }),
    );
    const page = await open(`/recovery/body-battery/${DAY}`);

    expect(figures(page)).toEqual({
      Massimo: '88',
      Minimo: '27',
      Caricata: '+61',
      Consumata: '−55',
    });
    const events = [...page.querySelectorAll('[aria-label="Cosa ha inciso"] li')].map((li) =>
      [...li.children].map((c) => c.textContent!.trim()).join(' '),
    );
    expect(events).toEqual(['Sonno 00:30 · 6h 30m +48', 'Attività 17:00 · 1h 0m −22']);
  });

  it('shows the heart rate of the day with the average of the week before it', async () => {
    const page = await open(`/recovery/heart-rate/${DAY}`);

    // 46 and 49: 28 November is seven days back, 6 December comes after
    expect(figures(page)).toEqual({
      'A riposo': '48 bpm',
      'Media 7 giorni': '48 bpm',
      Minimo: '44 bpm',
      Massimo: '156 bpm',
    });
    expect(api.curve).toHaveBeenCalledExactlyOnceWith(DAY, 'heart-rate');
  });

  it('moves between days and measures through the address', async () => {
    let page = await open(`/recovery/hrv/${DAY}`);
    expect(href(page, 'Giorno precedente')).toBe('/recovery/hrv/2026-12-04');
    expect(href(page, 'Giorno successivo')).toBe('/recovery/hrv/2026-12-06');
    const tabs = [...page.querySelectorAll('nav[aria-label="Misure"] a')];
    expect(tabs.map((a) => a.getAttribute('href'))).toEqual(
      ['hrv', 'sleep', 'body-battery', 'heart-rate'].map((m) => `/recovery/${m}/${DAY}`),
    );
    expect(tabs.map((a) => a.getAttribute('aria-current'))).toEqual(['page', null, null, null]);

    const input = page.querySelector<HTMLInputElement>('input[type="date"]')!;
    expect([input.value, input.max]).toEqual([DAY, '2026-12-07']);
    input.value = '2026-12-01';
    input.dispatchEvent(new Event('change'));
    await settle(harness.fixture);
    expect(TestBed.inject(Router).url).toBe('/recovery/hrv/2026-12-01');

    page = await open('/recovery/hrv/2026-12-07');
    // Today: there is no next day yet
    expect(href(page, 'Giorno successivo')).toBeUndefined();
  });

  it('opens a day from the chart of the last 30 days, asking for them once', async () => {
    await open(`/recovery/hrv/${DAY}`);
    // Six more days before the first, for its average of 7
    expect(api.daily).toHaveBeenCalledExactlyOnceWith('2026-11-02', '2026-12-07');

    charts.fire('click', { dataIndex: 25 });
    await settle(harness.fixture);

    expect(TestBed.inject(Router).url).toBe('/recovery/hrv/2026-12-03');
    expect(api.daily).toHaveBeenCalledTimes(1);
  });

  it('moves the 30 days when the day is further back', async () => {
    const page = await open('/recovery/hrv/2026-09-10');
    expect(api.daily).toHaveBeenCalledExactlyOnceWith('2026-08-06', '2026-09-10');
    expect(page.textContent).toContain('30 giorni fino al 10 settembre 2026');
  });

  it.each([
    [502, 'Garmin non risponde in questo momento'],
    [409, 'Garmin ha rifiutato la chiave salvata'],
    [404, 'Collega Garmin per scaricare'],
  ])('keeps the figures when the curve fails with %i', async (status, message) => {
    api.curve.mockRejectedValue(new HttpErrorResponse({ status }));
    const page = await open(`/recovery/hrv/${DAY}`);
    expect(page.querySelector('[role="alert"]')?.textContent).toContain(message);
    expect(figures(page)['Media della notte']).toBe('52 ms');
  });

  it('says when there are no readings and no figures', async () => {
    api.day.mockResolvedValue(dayDetail(DAY));
    api.curve.mockResolvedValue(curve(DAY));
    const page = await open(`/recovery/hrv/${DAY}`);
    expect(page.textContent).toContain('Garmin non ha letture per questo giorno');
    expect(figures(page)['Media della notte']).toBe('—');
  });

  it('says when the day cannot be read', async () => {
    api.day.mockRejectedValue(new HttpErrorResponse({ status: 500 }));
    const page = await open(`/recovery/sleep/${DAY}`);
    expect(page.querySelector('[role="alert"]')?.textContent).toContain(
      'Non riesco a leggere i dati di questo giorno',
    );
  });

  it('drops the answer for a day left meanwhile', async () => {
    let late!: (value: GarminCurve) => void;
    api.curve.mockReturnValueOnce(new Promise<GarminCurve>((resolve) => (late = resolve)));
    await open(`/recovery/hrv/${DAY}`);
    const page = await open('/recovery/hrv/2026-12-04');

    late(curve(DAY, { times: [`${DAY}T01:00:00`], values: [99] }));
    await settle(harness.fixture);

    expect(page.querySelector('app-day-curve [role="img"]')?.getAttribute('aria-label')).toBe(
      'HRV nella notte: da 48 a 56 ms',
    );
  });

  it.each(['/recovery/steps/2026-12-05', '/recovery/hrv/2026-02-30', '/recovery/hrv/2026-12-08'])(
    'offers today for %s, which has no page',
    async (path) => {
      const page = await open(path);
      expect(page.textContent).toContain('Pagina non trovata');
      expect(page.querySelector('a[href="/recovery/hrv/2026-12-07"]')).not.toBeNull();
      expect(api.day).not.toHaveBeenCalled();
      expect(api.curve).not.toHaveBeenCalled();
    },
  );

  describe('band', () => {
    const band = (page: HTMLElement) => page.querySelector('app-page-band')!;

    it('opens with a navy band', async () => {
      const page = await open(`/recovery/hrv/${DAY}`);
      const b = band(page);
      expect(b.querySelector('h1')?.textContent).toContain('HRV');
      expect(b.textContent).toContain('Notte tra venerdì 4 e sabato 5 dicembre 2026');
      expect(b.querySelector('a[aria-label="Giorno precedente"]')?.classList).toContain(
        'bg-white/8',
      );
      expect(b.querySelector('a[aria-label="Giorno successivo"]')?.classList).toContain(
        'bg-white/8',
      );
      expect(b.querySelector('input[type="date"]')).not.toBeNull();
      const current = b.querySelector('nav[aria-label="Misure"] a[aria-current="page"]')!;
      expect(current.classList).toContain('bg-coral');
      expect(current.classList).toContain('text-navy');
      expect(b.querySelector('[aria-label="Valori del giorno"]')).not.toBeNull();
    });

    it('puts the first four figures in tiles and the rest in chips', async () => {
      let page = await open(`/recovery/sleep/${DAY}`);
      const label = (n: Element) => n.querySelector('[data-part="label"]')!.textContent!.trim();
      expect([...band(page).querySelectorAll('app-figure-tile')].map(label)).toEqual([
        'Punteggio',
        'Durata',
        'Inizio sonno',
        'Sveglia',
      ]);
      expect([...band(page).querySelectorAll('[data-test="figure-chip"]')].map(label)).toEqual([
        'Risvegli',
        'Respirazione',
        'Battito medio',
        'Ossigenazione',
      ]);
      page = await open(`/recovery/heart-rate/${DAY}`);
      expect(band(page).querySelectorAll('app-figure-tile')).toHaveLength(4);
      expect(band(page).querySelector('[data-test="figure-chips"]')).toBeNull();
    });

    it('puts the sleep quality under the score', async () => {
      const page = await open(`/recovery/sleep/${DAY}`);
      const score = band(page).querySelector('app-figure-tile')!;
      expect(score.textContent).toContain('Buono');
      expect(score.querySelector('[data-part="value"]')?.textContent).not.toContain('Buono');
    });

    it('shows the HRV status as a badge above the tiles', async () => {
      let page = await open(`/recovery/hrv/${DAY}`);
      const badge = band(page).querySelector('[data-test="status"]')!;
      expect(badge.textContent?.trim()).toBe('Bilanciato');
      expect(badge.classList).toContain('text-ok-on-navy');
      api.day.mockResolvedValue(dayDetail(DAY, { ...FULL, hrv_status: null }));
      page = await open(`/recovery/hrv/2026-12-04`);
      expect(band(page).querySelector('[data-test="status"]')).toBeNull();
      expect(page.textContent).not.toContain('Stato');
    });

    it('keeps the band when the day cannot be read', async () => {
      api.day.mockRejectedValue(new HttpErrorResponse({ status: 500 }));
      const page = await open(`/recovery/sleep/${DAY}`);
      expect(band(page).querySelector('a[aria-label="Giorno precedente"]')).not.toBeNull();
      const alert = page.querySelector('[role="alert"]')!;
      expect(alert.closest('app-page-band')).toBeNull();
      expect(alert.classList).toContain('border-danger-line');
    });

    it('leaves the next day inert on today', async () => {
      const page = await open('/recovery/hrv/2026-12-07');
      const next = [...band(page).querySelectorAll('[bandActions] *')].find(
        (n) => n.textContent?.trim() === '›',
      )!;
      expect(next.tagName).toBe('SPAN');
      expect(next.getAttribute('aria-hidden')).toBe('true');
    });

    it('shows no chips for a night without data', async () => {
      api.day.mockResolvedValue(dayDetail(DAY));
      const page = await open(`/recovery/sleep/${DAY}`);
      expect(band(page).querySelectorAll('app-figure-tile')).toHaveLength(4);
      expect(band(page).querySelector('[data-test="figure-chips"]')).toBeNull();
    });

    it('shows dashes for a day without data', async () => {
      api.day.mockResolvedValue(dayDetail(DAY));
      const page = await open(`/recovery/heart-rate/${DAY}`);
      // The 7-day average comes from the days around it, not from this one
      expect(figures(page)).toEqual({
        'A riposo': '—',
        'Media 7 giorni': '48 bpm',
        Minimo: '—',
        Massimo: '—',
      });
      expect(band(page).querySelector('[data-test="figure-chips"]')).toBeNull();
      expect(band(page).querySelector('[data-test="status"]')).toBeNull();
    });
  });

  describe('cards', () => {
    it("draws the sleep stages in the dashboard's colours, each named", async () => {
      const page = await open(`/recovery/sleep/${DAY}`);
      const phases = page.querySelector('[aria-label="Fasi del sonno"]')!;
      const bar = phases.querySelector('[aria-hidden="true"]')!;
      expect(bar.classList).toContain('gap-0.5');
      expect([...bar.children].map((c) => c.className)).toEqual([
        'bg-coral',
        'bg-coral-soft',
        'bg-sleep-rem',
        'bg-sleep-awake',
      ]);
      const items = [...phases.querySelectorAll('li')].map((li) =>
        li.textContent!.replace(/\s+/g, ' ').trim(),
      );
      expect(items[0]).toContain('Profondo');
      expect(items[0]).toContain('1h 18m');
      expect(items[3]).toContain('Sveglio');
    });

    it('marks an excellent component in green', async () => {
      api.day.mockResolvedValue(
        dayDetail(DAY, {
          ...FULL,
          sleep_scores: [
            {
              key: 'deepPercentage',
              value: 20,
              quality: 'EXCELLENT',
              optimal_low: 16,
              optimal_high: 33,
            },
            { key: 'remPercentage', value: 27, quality: 'GOOD', optimal_low: 21, optimal_high: 31 },
          ],
        }),
      );
      const page = await open(`/recovery/sleep/${DAY}`);
      const qualities = [...page.querySelectorAll('[aria-label="Componenti del punteggio"] li b')];
      expect(qualities.map((q) => q.textContent?.trim())).toEqual(['Ottimo', 'Buono']);
      expect(qualities[0].classList).toContain('text-ok');
      expect(qualities[1].classList).not.toContain('text-ok');
    });

    it('puts the detail and the trend in shared cards', async () => {
      const page = await open(`/recovery/sleep/${DAY}`);
      for (const label of ['Fasi del sonno', 'Componenti del punteggio', 'Andamento']) {
        expect(page.querySelector(`[aria-label="${label}"]`)?.closest('app-card')).not.toBeNull();
      }
      for (const h of page.querySelectorAll('app-card h2')) {
        expect(h.classList).toContain('text-lg');
        expect(h.classList).toContain('font-bold');
      }
      expect(page.querySelector('a[href="/"]')?.classList).toContain('text-coral-deep');
      expect(page.innerHTML).not.toMatch(/ring-navy|bg-navy\/35|bg-navy\/70/);
    });

    it('puts the readings and what charged the Body Battery in cards', async () => {
      const page = await open(`/recovery/hrv/${DAY}`);
      expect(page.querySelector('app-day-curve')?.closest('app-card')).not.toBeNull();
    });

    it('explains a missing key in a pearl box', async () => {
      api.curve.mockRejectedValue(new HttpErrorResponse({ status: 404 }));
      const page = await open(`/recovery/hrv/${DAY}`);
      const alert = page.querySelector('[role="alert"]')!;
      expect(alert.classList).toContain('bg-pearl');
      expect(alert.querySelector('a[href="/profile"]')?.classList).toContain('text-coral-deep');
    });

    it('shows the missing page in a card', async () => {
      const page = await open('/recovery/steps/2026-12-05');
      const card = page.querySelector('app-card')!;
      expect(card.textContent).toContain('Pagina non trovata');
      expect(card.querySelector('a')?.classList).toContain('text-coral-deep');
    });
  });
});
