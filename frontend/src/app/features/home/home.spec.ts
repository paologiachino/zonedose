import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { provideFakeSession, USERS } from '../../../testing/fake-session';
import { ChartRenderer } from '../../shared/charts/chart-renderer';
import { FakeChartRenderer } from '../../shared/charts/fake-chart-renderer';
import { GarminState, GarminStatusStore } from '../garmin/garmin-status.store';
import { GarminActivity, GarminDaily, GarminService, Sport } from '../garmin/garmin.service';
import { greeting, Home } from './home';
import { TrainingSummary } from './training-summary';

/** A day with nothing measured; tests fill in what they need. */
function day(date: string, values: Partial<GarminDaily> = {}): GarminDaily {
  return {
    date,
    resting_hr: null,
    stress_avg: null,
    body_battery_high: null,
    body_battery_low: null,
    body_battery_charged: null,
    body_battery_drained: null,
    steps: null,
    hrv_status: null,
    hrv_last_night: null,
    hrv_weekly_avg: null,
    hrv_balanced_low: null,
    hrv_balanced_high: null,
    sleep_score: null,
    sleep_quality: null,
    sleep_s: null,
    deep_sleep_s: null,
    light_sleep_s: null,
    rem_sleep_s: null,
    awake_s: null,
    vo2max: null,
    ...values,
  };
}

/** Synthetic week ending today (2026-12-07). */
const WEEK: GarminDaily[] = [
  ...['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'].map((d) =>
    day(d, { resting_hr: 50, hrv_last_night: 58, body_battery_high: 80 }),
  ),
  day('2026-12-06', {
    resting_hr: 50,
    hrv_last_night: 60,
    body_battery_high: 85,
    body_battery_low: 26,
    body_battery_drained: 58,
    stress_avg: 27,
    steps: 11482,
  }),
  day('2026-12-07', {
    resting_hr: 48,
    hrv_status: 'BALANCED',
    hrv_last_night: 62,
    hrv_weekly_avg: 58,
    hrv_balanced_low: 52,
    hrv_balanced_high: 68,
    sleep_score: 84,
    sleep_quality: 'GOOD',
    sleep_s: 27120,
    deep_sleep_s: 4860,
    light_sleep_s: 14100,
    rem_sleep_s: 6540,
    awake_s: 1620,
    body_battery_high: 88,
    body_battery_charged: 62,
    vo2max: 54,
    // Today's total is still partial: the chip must show the previous complete day instead
    steps: 1200,
  }),
];

function activity(id: number, values: Partial<GarminActivity> = {}): GarminActivity {
  return {
    id,
    name: `Uscita ${id}`,
    type: 'running',
    sport: 'running',
    start_time: '2026-12-06T12:00:00Z',
    duration_s: 3000,
    distance_m: 10000,
    elevation_gain_m: 120,
    average_hr: 145,
    max_hr: 170,
    calories: 600,
    start_lat: null,
    start_lon: null,
    has_track: false,
    visibility: 'private',
    ...values,
  };
}

const ACTIVITIES = [1, 2, 3, 4, 5].map((id) => activity(id));

const SPORTS = [
  { sport: 'cycling', count: 12, types: [] },
  { sport: 'running', count: 5, types: [] },
];

/** What the tests read of the dashboard's training state. */
interface TrainingState {
  sport: { set(sport: Sport | null): void };
  training(): TrainingSummary | null;
  trainingFailed(): boolean;
  latest(): GarminActivity[] | null;
}

/** A promise the test resolves when it chooses. */
function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

describe('greeting', () => {
  it.each([
    [4, 'Buonasera'],
    [5, 'Buongiorno'],
    [11, 'Buongiorno'],
    [12, 'Buon pomeriggio'],
    [17, 'Buon pomeriggio'],
    [18, 'Buonasera'],
  ])('greets at %i as %s', (hour, expected) => {
    expect(greeting(hour)).toBe(expected);
  });
});

describe('Home', () => {
  let api: {
    daily: ReturnType<typeof vi.fn>;
    activities: ReturnType<typeof vi.fn>;
    sports: ReturnType<typeof vi.fn>;
  };
  let state: ReturnType<typeof signal<GarminState>>;
  let fixture: ComponentFixture<Home>;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 7, 9, 0));
    api = {
      daily: vi.fn().mockResolvedValue(WEEK),
      activities: vi.fn().mockResolvedValue(ACTIVITIES),
      sports: vi.fn().mockResolvedValue(SPORTS),
    };
    state = signal<GarminState>('synced');
    const [session] = provideFakeSession(USERS.active);
    TestBed.configureTestingModule({
      providers: [
        session,
        provideRouter([]),
        { provide: GarminService, useValue: api },
        { provide: GarminStatusStore, useValue: { state, load: vi.fn() } },
        { provide: ChartRenderer, useValue: new FakeChartRenderer() },
      ],
    });
  });

  afterEach(() => vi.useRealTimers());

  async function settle(): Promise<void> {
    for (let i = 0; i < 5; i++) {
      await Promise.resolve();
    }
    await fixture.whenStable();
  }

  async function render(): Promise<HTMLElement> {
    fixture = TestBed.createComponent(Home);
    await settle();
    return fixture.nativeElement as HTMLElement;
  }

  function button(page: HTMLElement, label: string): HTMLButtonElement {
    const found = [...page.querySelectorAll('button')].find((b) => b.textContent?.includes(label));
    if (!found) {
      throw new Error(`No "${label}" button`);
    }
    return found;
  }

  function cards(page: HTMLElement): HTMLElement[] {
    return [...page.querySelectorAll<HTMLElement>('app-metric-card')];
  }

  it('greets the user by first name in the page header', async () => {
    const page = await render();
    expect(page.querySelector('app-page-header h1')?.textContent).toContain('Buongiorno, Ada');
    expect(page.textContent).toContain('Recupero e allenamento degli ultimi 7 giorni');
  });

  it('asks for the chosen period', async () => {
    const page = await render();
    expect(api.daily).toHaveBeenCalledTimes(1);
    expect(api.daily).toHaveBeenCalledWith('2026-12-01', '2026-12-07');
    expect(button(page, '7 giorni').getAttribute('aria-pressed')).toBe('true');

    button(page, '30 giorni').click();
    await settle();

    expect(api.daily).toHaveBeenLastCalledWith('2026-11-08', '2026-12-07');
    expect(button(page, '30 giorni').getAttribute('aria-pressed')).toBe('true');
    expect(button(page, '7 giorni').getAttribute('aria-pressed')).toBe('false');
    expect(page.textContent).toContain('Recupero e allenamento degli ultimi 30 giorni');
    // the latest five are asked once; the training block again for 30 days
    expect(api.activities.mock.calls.filter(([limit]) => limit === 5)).toHaveLength(1);
    expect(api.activities).toHaveBeenLastCalledWith(200, undefined, {
      from: '2026-11-08',
      to: '2026-12-07',
    });
  });

  it('ignores a stale period response', async () => {
    const week = deferred<GarminDaily[]>();
    const month = deferred<GarminDaily[]>();
    api.daily.mockReturnValueOnce(week.promise).mockReturnValueOnce(month.promise);
    const page = await render();

    button(page, '30 giorni').click();
    await settle();
    month.resolve(WEEK);
    await settle();
    week.resolve([day('2026-12-07', { hrv_last_night: 99 })]);
    await settle();

    expect(cards(page)[0].textContent).toContain('62');
    expect(page.textContent).not.toContain('99');
  });

  it('keeps the previous values, faded, while another period loads', async () => {
    const month = deferred<GarminDaily[]>();
    const page = await render();
    api.daily.mockReturnValueOnce(month.promise);

    button(page, '90 giorni').click();
    await settle();

    expect(cards(page)[0].textContent).toContain('62');
    expect(page.querySelector('.opacity-60')).toBeTruthy();
    month.resolve(WEEK);
    await settle();
    expect(page.querySelector('.opacity-60')).toBeNull();
  });

  it('shows the four cards with values and badges', async () => {
    const page = await render();
    const [hrv, sleep, battery, resting] = cards(page);

    expect(hrv.textContent).toContain('62');
    expect(hrv.textContent).toContain('Bilanciato');
    expect(hrv.textContent).toContain('media 7g 58 · fascia 52–68');
    expect(hrv.textContent).toContain('oggi');
    expect(sleep.textContent).toContain('84');
    expect(sleep.textContent).toContain('Buono');
    expect(sleep.textContent).toContain('7h 32m · profondo 1h 21m · REM 1h 49m');
    expect(battery.textContent).toContain('88');
    expect(battery.textContent).toContain('+62 notte');
    expect(battery.textContent).toContain('minimo 26 · consumata 58 · ieri');
    expect(resting.textContent).toContain('48');
    expect(resting.textContent).toContain('↓ 2');
    expect(resting.textContent).toContain('media 7g 50');
    expect(page.textContent).toContain('Stress medio');
    expect(page.textContent).toContain('11.482');
    expect(page.textContent).not.toContain('1.200');
    expect(page.textContent).not.toContain('1200');
    expect(page.textContent).toContain('VO2max');
    expect(page.textContent).toContain('HRV notturno');
    expect(page.textContent).toContain('Sonno per notte');
    expect(page.textContent).not.toContain('Nessun dato nel periodo');
  });

  it('opens the page of each measure on the day its value comes from', async () => {
    const page = await render();
    expect(cards(page).map((c) => c.querySelector('a')?.getAttribute('href'))).toEqual([
      '/recovery/hrv/2026-12-07',
      '/recovery/sleep/2026-12-07',
      '/recovery/body-battery/2026-12-07',
      '/recovery/heart-rate/2026-12-07',
    ]);
    expect(cards(page)[0].querySelector('a')?.textContent).toContain('HRV notte');
  });

  it('shows dashes without data', async () => {
    api.daily.mockResolvedValue([]);
    const page = await render();

    expect(cards(page)).toHaveLength(4);
    for (const card of cards(page)) {
      expect(card.querySelector('p')?.textContent?.trim()).toBe('—');
    }
    const steps = [...page.querySelectorAll('section[aria-label="Altri valori"] > div')].find((c) =>
      c.textContent?.includes('Passi'),
    );
    expect(steps?.querySelector('b')?.textContent?.trim()).toBe('—');
    expect(page.textContent).not.toContain('NaN');
    expect(page.textContent).toContain('Nessun dato nel periodo');
    expect(page.textContent).not.toContain('Bilanciato');
  });

  it('says so when the daily metrics cannot be read', async () => {
    api.daily.mockRejectedValue(new Error('offline'));
    const page = await render();

    expect(page.textContent).toContain('Non riesco a leggere i dati di salute. Riprova più tardi.');
    expect(page.textContent).toContain('Uscita 1');
  });

  it('lists the last five activities as rows that open them', async () => {
    const page = await render();

    expect(api.activities).toHaveBeenCalledWith(5, undefined, {});
    const latest = page.querySelector('[data-testid=latest]') as HTMLElement;
    const rows = [...latest.querySelectorAll<HTMLAnchorElement>('a[href^="/activities/"]')];
    expect(rows.map((a) => a.getAttribute('href'))).toEqual([
      '/activities/1',
      '/activities/2',
      '/activities/3',
      '/activities/4',
      '/activities/5',
    ]);
    const row = rows[0].textContent!;
    expect(row).toContain('Uscita 1');
    expect(row).toContain('ieri');
    expect(row).toContain('10,00 km');
    expect(row).toContain('145 bpm');
    expect(row).toContain('120 m');
    expect(span(page, 'Corsa').classList).toContain('bg-pearl');
    const all = page.querySelector('a[href="/activities"]') as HTMLElement;
    expect(all.textContent).toContain('Tutte le attività →');
    expect(all.classList).toContain('text-coral-deep');
    expect(page.querySelector('table')).toBeNull();
  });

  it('names an untitled activity by its type and dashes missing figures', async () => {
    api.activities.mockImplementation((limit: number) =>
      Promise.resolve(
        limit === 5
          ? [activity(9, { name: '', distance_m: null, average_hr: null, elevation_gain_m: null })]
          : ACTIVITIES,
      ),
    );
    const page = await render();

    const row = page.querySelector('[data-testid=latest] a[href="/activities/9"]')!.textContent!;
    expect(row).toContain('Corsa');
    expect(row.match(/—/g)).toHaveLength(3);
  });

  it('says when there are no activities, or they cannot be read', async () => {
    api.activities.mockImplementation((limit: number) =>
      Promise.resolve(limit === 5 ? [] : ACTIVITIES),
    );
    let page = await render();
    expect(page.textContent).toContain('Nessuna attività ancora');

    fixture.destroy();
    api.activities.mockImplementation((limit: number) =>
      limit === 5 ? Promise.reject(new Error('offline')) : Promise.resolve(ACTIVITIES),
    );
    page = await render();
    expect(page.textContent).toContain('Non riesco a leggere le attività.');
    expect(page.textContent).toContain('62');
  });

  it('asks to connect Garmin when disconnected', async () => {
    state.set('disconnected');
    const page = await render();

    expect(page.textContent).toContain('Collega il tuo Garmin per vedere recupero e attività');
    expect(page.querySelector('a[href="/profile"]')?.textContent).toContain('Collega Garmin');
    expect(cards(page)).toHaveLength(0);
    expect(api.daily).not.toHaveBeenCalled();
    expect(api.activities).not.toHaveBeenCalled();
  });

  it('shows the data and no connect card when the Garmin status cannot be read', async () => {
    state.set('unavailable');
    const page = await render();

    expect(page.textContent).not.toContain('Collega il tuo Garmin');
    expect(page.querySelector('[role=alert]')).toBeNull();
    expect(api.daily).toHaveBeenCalledTimes(1);
    expect(api.activities).toHaveBeenCalledTimes(2);
    expect(cards(page)[0].textContent).toContain('62');
  });

  it('warns when the Garmin sync failed but still shows data', async () => {
    state.set('error');
    const page = await render();

    const banner = page.querySelector('[role=alert]');
    expect(banner?.textContent).toContain('Sincronizzazione Garmin non riuscita');
    expect(banner?.querySelector('a[href="/profile"]')).toBeTruthy();
    expect(cards(page)[0].textContent).toContain('62');
  });

  it('shows skeletons while the Garmin status loads', async () => {
    state.set('loading');
    const page = await render();

    expect(page.textContent).not.toContain('Collega il tuo Garmin');
    expect(page.querySelector('[aria-busy=true]')).toBeTruthy();
    expect(api.daily).not.toHaveBeenCalled();

    state.set('synced');
    await settle();
    expect(api.daily).toHaveBeenCalledTimes(1);
    expect(api.activities).toHaveBeenCalledTimes(2);
    expect(cards(page)[0].textContent).toContain('62');
  });

  function band(page: HTMLElement): HTMLElement {
    return page.querySelector('[data-testid=recovery-band]') as HTMLElement;
  }

  function span(page: HTMLElement, text: string): HTMLElement {
    const found = [...page.querySelectorAll('span')].find((e) => e.textContent?.trim() === text);
    if (!found) {
      throw new Error(`No "${text}" span`);
    }
    return found;
  }

  it('puts the recovery block in a navy band, the activities outside it', async () => {
    const page = await render();
    const b = band(page);
    expect(b.classList).toContain('bg-navy');
    expect(b.classList).toContain('rounded-band-sm');
    expect(b.querySelector('app-page-header h1')?.classList).toContain('text-white');
    expect(b.querySelector('h2')?.textContent).toContain('Recupero');
    expect(b.querySelectorAll('app-metric-card')).toHaveLength(4);
    expect(b.textContent).toContain('Stress medio');
    expect(b.textContent).toContain('HRV notturno');
    expect(b.textContent).toContain('Sonno per notte');
    expect(b.textContent).toContain('fascia normale 52–68 ms');
    expect(b.contains(page.querySelector('a[href="/activities"]'))).toBe(false);
  });

  it('marks the chosen period in coral with navy text', async () => {
    const page = await render();
    expect(button(page, '7 giorni').classList).toContain('bg-coral');
    expect(button(page, '7 giorni').classList).toContain('text-navy');
    expect(button(page, '30 giorni').classList).toContain('text-white');
    expect(button(page, '30 giorni').classList).not.toContain('bg-coral');
    // On a 360 px phone the three buttons must not break "giorni" onto a second line
    expect(button(page, '90 giorni').classList).toContain('whitespace-nowrap');
  });

  it('colours the badges for the navy band', async () => {
    const page = await render();
    expect(span(page, 'Bilanciato').classList).toContain('text-ok-on-navy');
    expect(span(page, 'Buono').classList).toContain('bg-white/10');
    expect(span(page, '+62 notte').classList).toContain('bg-white/10');
    expect(span(page, '↓ 2').classList).toContain('text-ok-on-navy');
  });

  it('keeps the connect card and the error message inside the band, in white', async () => {
    state.set('disconnected');
    let page = await render();
    const connect = band(page).querySelector('section') as HTMLElement;
    expect(connect.textContent).toContain('Collega il tuo Garmin');
    expect(connect.classList).toContain('text-white');

    state.set('synced');
    api.daily.mockRejectedValue(new Error('down'));
    page = await render();
    const failed = [...band(page).querySelectorAll('p')].find((p) =>
      p.textContent?.includes('Non riesco a leggere i dati di salute'),
    );
    expect(failed?.classList).toContain('text-white');
  });

  const WEEK_RANGE = { from: '2026-12-01', to: '2026-12-07' };
  /** One millisecond after a start_time: the next page then also holds its ties. */
  const after = (time: string) => new Date(Date.parse(time) + 1).toISOString();
  const home = () => fixture.componentInstance as unknown as TrainingState;

  it("asks the period's activities for the training block and the user's sports", async () => {
    await render();
    expect(api.activities).toHaveBeenCalledWith(200, undefined, WEEK_RANGE);
    expect(api.sports).toHaveBeenCalledTimes(1);
    expect(home().training()?.count).toBe(5);
  });

  it('pages through a busy period with before', async () => {
    const full = Array.from({ length: 200 }, (_, i) =>
      activity(100 + i, { start_time: `2026-12-06T${String(i % 24).padStart(2, '0')}:00:00Z` }),
    );
    const rest = [activity(400), activity(401), activity(402)];
    api.activities.mockImplementation((limit: number, before?: string) =>
      Promise.resolve(limit === 200 ? (before ? [full[199], ...rest] : full) : ACTIVITIES),
    );
    await render();
    await settle();
    expect(api.activities).toHaveBeenCalledWith(200, after(full[199].start_time), WEEK_RANGE);
    expect(home().training()?.count).toBe(203);
  });

  it('asks again by sport, for the totals and for the latest five', async () => {
    await render();
    home().sport.set('cycling');
    await settle();
    expect(api.activities).toHaveBeenCalledWith(200, undefined, {
      ...WEEK_RANGE,
      sport: 'cycling',
    });
    expect(api.activities).toHaveBeenCalledWith(5, undefined, { sport: 'cycling' });
  });

  it('ignores a slow answer for a sport no longer chosen', async () => {
    const slow = deferred<GarminActivity[]>();
    api.activities.mockImplementation(
      (limit: number, _before?: string, filter?: { sport?: Sport }) => {
        if (limit === 200 && !filter?.sport) {
          return slow.promise;
        }
        return Promise.resolve(limit === 200 ? [activity(7, { sport: 'cycling' })] : ACTIVITIES);
      },
    );
    await render();
    home().sport.set('cycling');
    await settle();
    expect(home().training()?.count).toBe(1);
    slow.resolve(ACTIVITIES);
    await settle();
    expect(home().training()?.count).toBe(1);
  });

  it('keeps the recovery cards when the training activities cannot be read', async () => {
    api.activities.mockImplementation((limit: number) =>
      limit === 200 ? Promise.reject(new Error('offline')) : Promise.resolve(ACTIVITIES),
    );
    const page = await render();
    expect(home().trainingFailed()).toBe(true);
    expect(cards(page)[0].textContent).toContain('62');
  });

  function training(page: HTMLElement): HTMLElement {
    return page.querySelector('[data-testid=training]') as HTMLElement;
  }

  it('shows the training block below the band: heading, sport filter and totals', async () => {
    const page = await render();
    const t = training(page);
    expect(band(page).contains(t)).toBe(false);
    expect(t.querySelector('h2')?.textContent).toContain('Allenamento');
    const filter = t.querySelector('[role=group][aria-label=Sport]') as HTMLElement;
    const buttons = [...filter.querySelectorAll('button')];
    expect(buttons.map((b) => b.textContent?.trim())).toEqual([
      'Tutti gli sport',
      'Ciclismo',
      'Corsa',
    ]);
    expect(buttons[0].getAttribute('aria-pressed')).toBe('true');
    expect(buttons[0].classList).toContain('bg-navy');
    expect(buttons[1].classList).toContain('border-line');
    const totals = t.querySelector('[data-testid=training-totals]')!.textContent!;
    for (const text of [
      '50 km',
      'in 5 uscite',
      '600 m',
      'positivo',
      '4h 10m',
      'in 1 giorno su 7',
    ]) {
      expect(totals).toContain(text);
    }
  });

  it('draws the distance per day, today in coral, with a summary for screen readers', async () => {
    const page = await render();
    const chart = page.querySelector('[data-testid=distance-bars]') as HTMLElement;
    expect(chart.getAttribute('role')).toBe('img');
    expect(chart.getAttribute('aria-label')).toContain('50 km');
    const bars = [...chart.querySelectorAll('[data-testid=bar]')];
    expect(bars).toHaveLength(7);
    expect(bars.at(-1)?.classList).toContain('bg-coral');
    expect(bars.slice(0, -1).every((b) => b.classList.contains('bg-navy'))).toBe(true);
  });

  it('draws one bar per week at 30 days and says so', async () => {
    const page = await render();
    button(page, '30 giorni').click();
    await settle();
    const t = training(page);
    expect(t.textContent).toContain('per settimana');
    expect(t.querySelectorAll('[data-testid=distance-bars] [data-testid=bar]')).toHaveLength(6);
  });

  it('lists the time per sport', async () => {
    const page = await render();
    const times = page.querySelector('[data-testid=sport-times]')!.textContent!;
    expect(times).toContain('Corsa');
    expect(times).toContain('4h 10m');
  });

  it('filters the block by the sport pressed', async () => {
    const page = await render();
    button(page, 'Corsa').click();
    await settle();
    expect(button(page, 'Corsa').getAttribute('aria-pressed')).toBe('true');
    expect(api.activities).toHaveBeenCalledWith(200, undefined, {
      ...WEEK_RANGE,
      sport: 'running',
    });
  });

  it('says when the period has no activities, with zero totals', async () => {
    api.activities.mockImplementation((limit: number) =>
      Promise.resolve(limit === 200 ? [] : ACTIVITIES),
    );
    const page = await render();
    const t = training(page);
    expect(t.textContent).toContain('Nessuna attività nel periodo');
    expect(t.querySelector('[data-testid=training-totals]')?.textContent).toContain('0 km');
    expect(t.textContent).not.toContain('NaN');
  });

  it('says when the training activities cannot be read', async () => {
    api.activities.mockImplementation((limit: number) =>
      limit === 200 ? Promise.reject(new Error('offline')) : Promise.resolve(ACTIVITIES),
    );
    const page = await render();
    expect(training(page).textContent).toContain('Non riesco a leggere le attività del periodo.');
  });

  it('keeps an activity that ties with the last of a full page', async () => {
    const last = '2026-12-06T10:00:00Z';
    const full = Array.from({ length: 200 }, (_, i) =>
      activity(100 + i, { start_time: i === 199 ? last : '2026-12-06T12:00:00Z' }),
    );
    const tied = activity(999, { start_time: last });
    api.activities.mockImplementation((limit: number, before?: string) => {
      if (limit !== 200) {
        return Promise.resolve(ACTIVITIES);
      }
      if (!before) {
        return Promise.resolve(full);
      }
      // The API answers strictly before `before`
      const page = [full[199], tied, activity(400, { start_time: '2026-12-05T10:00:00Z' })];
      return Promise.resolve(page.filter((a) => Date.parse(a.start_time) < Date.parse(before)));
    });
    await render();
    await settle();
    expect(home().training()?.count).toBe(202);
  });

  it('fades the training figures while another sport loads', async () => {
    const page = await render();
    const slow = deferred<GarminActivity[]>();
    api.activities.mockImplementation((limit: number) =>
      limit === 200 ? slow.promise : Promise.resolve(ACTIVITIES),
    );
    button(page, 'Corsa').click();
    await settle();
    const figures = page.querySelector('[data-testid=training-figures]') as HTMLElement;
    expect(figures.classList).toContain('opacity-60');
    slow.resolve(ACTIVITIES);
    await settle();
    expect(figures.classList).not.toContain('opacity-60');
  });

  it('leaves room above the sport row for the focus ring on phones', async () => {
    const page = await render();
    expect(page.querySelector('[role=group][aria-label=Sport]')?.classList).toContain(
      'max-sm:pt-1',
    );
  });

  it('drops a later page of a request no longer current', async () => {
    const secondPage = deferred<GarminActivity[]>();
    const full = Array.from({ length: 200 }, (_, i) => activity(100 + i));
    api.activities.mockImplementation(
      (limit: number, before?: string, filter?: { sport?: Sport }) => {
        if (limit !== 200) {
          return Promise.resolve(ACTIVITIES);
        }
        if (filter?.sport) {
          return Promise.resolve([activity(7, { sport: 'cycling' })]);
        }
        return before ? secondPage.promise : Promise.resolve(full);
      },
    );
    await render();
    home().sport.set('cycling');
    await settle();
    expect(home().training()?.count).toBe(1);
    secondPage.resolve([activity(500)]);
    await settle();
    expect(home().training()?.count).toBe(1);
  });

  it('ignores a slow latest-five answer for a sport no longer chosen', async () => {
    const slow = deferred<GarminActivity[]>();
    api.activities.mockImplementation(
      (limit: number, _before?: string, filter?: { sport?: Sport }) => {
        if (limit === 5 && !filter?.sport) {
          return slow.promise;
        }
        return Promise.resolve(limit === 5 ? [activity(7, { sport: 'cycling' })] : ACTIVITIES);
      },
    );
    await render();
    home().sport.set('cycling');
    await settle();
    expect(
      home()
        .latest()
        ?.map((a) => a.id),
    ).toEqual([7]);
    slow.resolve(ACTIVITIES);
    await settle();
    expect(
      home()
        .latest()
        ?.map((a) => a.id),
    ).toEqual([7]);
  });

  it('clears the training error once a later request succeeds', async () => {
    api.activities.mockImplementation((limit: number) =>
      limit === 200 ? Promise.reject(new Error('offline')) : Promise.resolve(ACTIVITIES),
    );
    await render();
    expect(home().trainingFailed()).toBe(true);
    api.activities.mockResolvedValue(ACTIVITIES);
    home().sport.set('running');
    await settle();
    expect(home().trainingFailed()).toBe(false);
    expect(home().training()?.count).toBe(5);
  });

  it('draws its recovery band, period, sport filter and totals with the shared pieces', async () => {
    const page = await render();
    await settle();
    expect(page.querySelector('[data-testid=recovery-band]')?.tagName).toBe('APP-PAGE-BAND');
    expect(page.querySelector('app-segmented [role=group]')?.getAttribute('aria-label')).toBe(
      'Periodo',
    );
    expect(page.querySelector('app-chip-group [role=group]')?.getAttribute('aria-label')).toBe(
      'Sport',
    );
    expect(page.querySelectorAll('[data-testid=training-totals] app-figure-tile')).toHaveLength(4);
  });
});
