import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { measured, placeConditions, routeConditions } from '../../../testing/routes';
import { settle } from '../../../testing/settle';
import { ConditionsStore } from './conditions.store';
import { RouteConditionsView } from './route-conditions';
import type { CurrentValue, PlaceConditions } from './routes.service';

const value = (v: number): CurrentValue => ({
  ...measured(),
  value: v,
  measured_at: new Date().toISOString(),
});

function place(roles: PlaceConditions['roles'], values: Partial<PlaceConditions['current']> = {}) {
  const none = placeConditions();
  return { ...none, roles, current: { ...none.current, ...values } };
}

describe('RouteConditionsView', () => {
  let backend: HttpTestingController;
  let fixture: ComponentFixture<RouteConditionsView>;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    // The page provides it: here it lives and dies with the section
    TestBed.overrideComponent(RouteConditionsView, { add: { providers: [ConditionsStore] } });
    backend = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(RouteConditionsView);
  });

  afterEach(() => backend.verify());

  const el = () => fixture.nativeElement as HTMLElement;
  const text = (node: Element = el()) => node.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  async function ask(id = 3) {
    fixture.componentRef.setInput('routeId', id);
    await settle(fixture);
    return backend.expectOne(`/api/routes/${id}/conditions`);
  }

  async function open(...points: PlaceConditions[]): Promise<void> {
    (await ask()).flush(routeConditions(points));
    await settle(fixture);
  }

  it('shows each place with its station, its values and whose data they are', async () => {
    await open(place(['start'], { temperature: value(0) }), place(['highest', 'finish']));

    const places = [...el().querySelectorAll('li')];
    expect(places).toHaveLength(2);
    expect(text(places[0].querySelector('h3')!)).toBe('Partenza 580 m');
    expect(text(places[0])).toMatch(/Stazione Synthetic station ?a 2,1 km, 30 m più in alto/);
    expect(text(places[0])).toContain('0 °C');
    expect(text(places[1])).toContain('Nessun dato da stazioni vicine');
    expect(text()).toContain('Dati non validati: Synthetic source, CC BY 4.0');
    const source = el().querySelector('a')!;
    expect(source.getAttribute('href')).toBe('https://source.test/');
    expect(source.getAttribute('rel')).toBe('noopener');
  });

  it('opens the rest for one place at a time', async () => {
    await open(
      place(['start'], { temperature: value(4), humidity: value(71) }),
      place(['highest'], { temperature: value(1), humidity: value(55) }),
      place(['finish'], { temperature: value(3) }),
    );
    const buttons = [...el().querySelectorAll('li button')] as HTMLButtonElement[];
    // Nothing more to say of the last one
    expect(buttons).toHaveLength(2);
    expect(buttons[0].getAttribute('aria-expanded')).toBe('false');
    expect(text(buttons[0])).toBe('Mostra di più');
    expect(text()).not.toContain('Umidità');

    buttons[0].click();
    await settle(fixture);
    expect(text()).toMatch(/Umidità ?71%/);
    expect(text()).not.toMatch(/Umidità ?55%/);
    expect(buttons[0].getAttribute('aria-expanded')).toBe('true');
    expect(text(buttons[0])).toBe('Mostra di meno');

    buttons[0].click();
    await settle(fixture);
    expect(text()).not.toContain('Umidità');
  });

  it('does not say there is no data when there is some to open', async () => {
    await open(place(['start'], { humidity: value(71) }));
    expect(text()).not.toContain('Nessun dato');
    // Nor names a station with nothing beside it
    expect(text()).not.toContain('Stazione');
    el().querySelector<HTMLButtonElement>('li button')!.click();
    await settle(fixture);
    expect(text()).toContain('Stazione Synthetic station');
    expect(text()).toMatch(/Umidità ?71%/);
  });

  it('is not there without a weather service', async () => {
    const request = await ask();
    expect(text()).toContain('Caricamento…');
    request.flush(null, { status: 204, statusText: 'No Content' });
    await settle(fixture);
    expect(el().children).toHaveLength(0);
  });

  it('says so when the weather is not available', async () => {
    (await ask()).flush(null, { status: 503, statusText: 'Unavailable' });
    await settle(fixture);
    expect(text()).toContain('Il meteo non è disponibile in questo momento.');
    expect(text()).not.toContain('Caricamento');
  });

  it('drops the answer for a route left behind', async () => {
    const old = await ask(3);
    const latest = await ask(4);
    latest.flush(routeConditions([place(['start'], { temperature: value(4) })]));
    await settle(fixture);
    old.flush(routeConditions([place(['start'], { temperature: value(30) })]));
    await settle(fixture);
    expect(text()).toContain('4 °C');
    expect(text()).not.toContain('30 °C');
  });

  it('gives a station the hour of what is shown, not of what is still closed', async () => {
    const at = (v: number, hour: string) => ({ ...value(v), measured_at: `2026-01-08T${hour}Z` });
    await open(place(['start'], { temperature: at(4, '12:00:00'), humidity: at(71, '13:00:00') }));
    expect(text()).toContain("Misurato l'8/1 alle 13:00");
    el().querySelector<HTMLButtonElement>('li button')!.click();
    await settle(fixture);
    expect(text()).toContain("Misurato l'8/1 alle 14:00");
    expect(text()).toMatch(/4 °C ?l'8\/1 alle 13:00/);
  });

  it('names the place each button belongs to', async () => {
    await open(
      place(['start'], { humidity: value(71) }),
      place(['finish'], { humidity: value(55) }),
    );
    const described = [...el().querySelectorAll('li button')].map((b) =>
      text(document.getElementById(b.getAttribute('aria-describedby')!)!),
    );
    expect(described).toEqual(['Partenza 580 m', 'Arrivo 580 m']);
  });

  it('names the station of the values of a place only when they come from more than one station', async () => {
    const other = { ...measured().station, id: 2, name: 'Farther' };
    await open(
      place(['start'], { temperature: value(4), snow_depth: { ...value(10), station: other } }),
      place(['finish'], { temperature: value(3) }),
    );
    const [start, finish] = [...el().querySelectorAll('li')].map((li) => text(li));
    expect(start).toMatch(/4 °C ?Synthetic station ?Neve ?10 cm ?Farther/);
    expect(finish).toMatch(/3 °C ?Stazione Synthetic station/);
  });

  describe('as a table', () => {
    const chip = (label: string) =>
      [...el().querySelectorAll('button')].find((b) => text(b) === label)!;
    const cells = () =>
      [...el().querySelectorAll('tbody tr')].map((tr) => [...tr.children].map((c) => text(c)));

    it('compares the places, a value for each row', async () => {
      await open(
        place(['start'], { temperature: value(4), humidity: value(71) }),
        place(['highest'], { temperature: value(-8), snow_depth: value(84) }),
        place(['finish']),
      );
      expect(chip('Schede').getAttribute('aria-pressed')).toBe('true');
      expect(el().querySelector('table')).toBeNull();

      chip('Tabella').click();
      await settle(fixture);
      expect(chip('Tabella').getAttribute('aria-pressed')).toBe('true');
      expect(cells()).toEqual([
        ['Temperatura', '4 °C', '-8 °C', '—'],
        ['Neve', '—', '84 cm', '—'],
      ]);
      expect(text()).toContain('Stazione Synthetic station');

      chip('Mostra di più').click();
      await settle(fixture);
      expect(cells()[2]).toEqual(['Umidità', '71%', '—', '—']);
    });

    it('is remembered for the next route', async () => {
      await open(place(['start'], { temperature: value(4) }));
      chip('Tabella').click();
      fixture.destroy();
      fixture = TestBed.createComponent(RouteConditionsView);
      await open(place(['start'], { temperature: value(4) }));
      expect(el().querySelector('table')).not.toBeNull();
    });

    it('says when there is no data at all', async () => {
      await open(place(['start']), place(['finish']));
      chip('Tabella').click();
      await settle(fixture);
      expect(text()).toContain('Nessun dato da stazioni vicine');
    });
  });

  describe('the reading of a station', () => {
    const START = place(['start'], { temperature: value(4) });
    const READ = '/api/routes/stations/1/read';
    const buttons = () =>
      [...el().querySelectorAll('button')].filter((b) => text(b).startsWith('Aggiorna'));

    async function openToRead(...points: PlaceConditions[]): Promise<void> {
      (await ask()).flush(routeConditions(points, true));
      await settle(fixture);
    }

    async function click(index = 0) {
      buttons()[index].click();
      await settle(fixture);
      return backend.expectOne({ method: 'POST', url: READ });
    }

    it('is offered only where it can be done', async () => {
      await open(START);
      expect(buttons()).toHaveLength(0);
    });

    it('is offered for each station, by name', async () => {
      await openToRead(START, place(['highest']));
      expect(buttons()).toHaveLength(1);
      const described = buttons()[0].getAttribute('aria-describedby')!;
      expect(text(document.getElementById(described)!)).toContain('Stazione Synthetic station');
    });

    it('shows the new values, without closing what is open', async () => {
      await openToRead(place(['start'], { temperature: value(4), humidity: value(71) }));
      [...el().querySelectorAll('button')].find((b) => text(b) === 'Mostra di più')!.click();
      const request = await click();
      expect(text(buttons()[0])).toBe('Aggiornamento…');
      expect(buttons()[0].getAttribute('aria-disabled')).toBe('true');
      // One at a time
      buttons()[0].click();
      await settle(fixture);
      backend.expectNone(READ);

      request.flush({ read: true, read_at: '2026-12-24T14:20:00Z' });
      await settle(fixture);
      backend
        .expectOne('/api/routes/3/conditions')
        .flush(
          routeConditions([place(['start'], { temperature: value(9), humidity: value(60) })], true),
        );
      await settle(fixture);
      expect(text()).toContain('9 °C');
      expect(text()).toMatch(/Umidità ?60%/);
      expect(text(el().querySelector('[role=status]')!)).toBe('Aggiornata');
      expect(text(buttons()[0])).toBe('Aggiorna');
    });

    it('says it beside the button pressed, when a station is near two places', async () => {
      await openToRead(START, place(['finish'], { temperature: value(4) }));
      (await click(1)).flush({ read: false, read_at: '2026-12-24T14:20:00Z' });
      await settle(fixture);
      backend.expectOne('/api/routes/3/conditions').flush(routeConditions([START, START], true));
      await settle(fixture);
      const said = [...el().querySelectorAll('[role=status]')].map((s) => text(s));
      expect(said).toEqual(['', 'Già aggiornata']);
    });

    it.each([
      [429, "Troppi aggiornamenti nell'ultima ora: riprova più tardi"],
      [503, 'Non aggiornata: riprova più tardi'],
      [404, 'Non aggiornata: riprova più tardi'],
    ])('keeps the values when the answer is %d', async (status, message) => {
      await openToRead(START);
      (await click()).flush(null, { status, statusText: 'No' });
      await settle(fixture);
      expect(text()).toContain('4 °C');
      expect(text(el().querySelector('[role=status]')!)).toBe(message);
      expect(buttons()[0].getAttribute('aria-disabled')).toBeNull();
      // Nothing new to ask for
      backend.expectNone('/api/routes/3/conditions');
    });

    it('is forgotten on another route', async () => {
      await openToRead(START);
      const request = await click();
      (await ask(4)).flush(routeConditions([START], true));
      await settle(fixture);
      expect(text(buttons()[0])).toBe('Aggiorna');
      request.flush({ read: true, read_at: '2026-12-24T14:20:00Z' });
      await settle(fixture);
      expect(text(el().querySelector('[role=status]')!)).toBe('');
      backend.expectNone('/api/routes/4/conditions');
    });
  });

  describe('on a page left open', () => {
    const EVENING = '2026-12-24T21:10:00Z';
    let hidden: boolean;

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
      vi.setSystemTime(EVENING);
      // The one made before the clock was changed
      fixture.destroy();
      hidden = false;
      vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
      fixture = TestBed.createComponent(RouteConditionsView);
    });

    afterEach(() => {
      fixture.destroy();
      vi.restoreAllMocks();
      vi.useRealTimers();
    });

    const comeBack = async (at: string) => {
      vi.setSystemTime(at);
      document.dispatchEvent(new Event('visibilitychange'));
      await settle(fixture);
    };
    const at22 = { ...measured(), value: 4, measured_at: '2026-12-24T21:00:00Z' };

    it('asks again when the person comes back, without closing what is open', async () => {
      await open(place(['start'], { temperature: at22, humidity: value(71) }));
      el().querySelector<HTMLButtonElement>('li button')!.click();
      await settle(fixture);
      expect(text()).toMatch(/4 °C ?alle 22:00.*Misurato alle 22:10/);

      await comeBack('2026-12-25T07:00:00Z');
      // Until the answer: the old value, as old as it is
      expect(text()).toMatch(/4 °C ?ieri alle 22:00/);
      expect(text()).not.toContain('Caricamento');
      const fresh = { ...at22, value: -2, measured_at: '2026-12-25T06:00:00Z' };
      backend
        .expectOne('/api/routes/3/conditions')
        .flush(routeConditions([place(['start'], { temperature: fresh, humidity: value(80) })]));
      await settle(fixture);
      expect(text()).toMatch(/-2 °C ?alle 7:00/);
      expect(text()).toContain('80%');
      expect(text()).not.toContain('4 °C');
    });

    it('asks again also when it was never left, and not while it is hidden', async () => {
      await open(place(['start'], { temperature: at22 }));
      vi.advanceTimersByTime(14 * 60_000);
      await settle(fixture);
      backend.expectNone('/api/routes/3/conditions');
      hidden = true;
      vi.advanceTimersByTime(60 * 60_000);
      await settle(fixture);
      backend.expectNone('/api/routes/3/conditions');
      hidden = false;
      vi.advanceTimersByTime(60_000);
      await settle(fixture);
      backend
        .expectOne('/api/routes/3/conditions')
        .flush(null, { status: 503, statusText: 'Unavailable' });
      await settle(fixture);
      // Old values are not left there as if they were good
      expect(text()).toContain('Il meteo non è disponibile in questo momento.');
      expect(text()).not.toContain('4 °C');

      await comeBack('2026-12-25T07:00:00Z');
      backend.expectOne('/api/routes/3/conditions').flush(routeConditions([place(['start'])]));
      await settle(fixture);
      expect(text()).toContain('Nessun dato da stazioni vicine');
    });

    it('does not ask again where there is no weather service', async () => {
      (await ask()).flush(null, { status: 204, statusText: 'No Content' });
      await settle(fixture);
      await comeBack('2026-12-25T07:00:00Z');
      backend.expectNone('/api/routes/3/conditions');
    });

    it('stops when the person leaves the page', async () => {
      await open(place(['start'], { temperature: at22 }));
      fixture.destroy();
      vi.advanceTimersByTime(60 * 60_000);
      vi.setSystemTime('2026-12-25T07:00:00Z');
      document.dispatchEvent(new Event('visibilitychange'));
      backend.expectNone('/api/routes/3/conditions');
    });
  });
});
