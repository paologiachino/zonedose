import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { measured, placeConditions, routeConditions } from '../../../testing/routes';
import { settle } from '../../../testing/settle';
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
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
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
    expect(text(places[0].querySelector('h3')!)).toBe('Partenza · 580 m');
    expect(text(places[0])).toContain('Stazione Synthetic station · a 2,1 km, 30 m più in alto');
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
    const buttons = [...el().querySelectorAll('button')];
    // Nothing more to say of the last one
    expect(buttons).toHaveLength(2);
    expect(buttons[0].getAttribute('aria-expanded')).toBe('false');
    expect(text(buttons[0])).toBe('Mostra di più');
    expect(text()).not.toContain('Umidità');

    buttons[0].click();
    await settle(fixture);
    expect(text()).toContain('Umidità 71%');
    expect(text()).not.toContain('Umidità 55%');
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
    el().querySelector('button')!.click();
    await settle(fixture);
    expect(text()).toContain('Stazione Synthetic station');
    expect(text()).toContain('Umidità 71%');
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

  it('names the place each button belongs to', async () => {
    await open(
      place(['start'], { humidity: value(71) }),
      place(['finish'], { humidity: value(55) }),
    );
    const described = [...el().querySelectorAll('button')].map((b) =>
      text(document.getElementById(b.getAttribute('aria-describedby')!)!),
    );
    expect(described).toEqual(['Partenza · 580 m', 'Arrivo · 580 m']);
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
      expect(text()).toContain('Umidità 60%');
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
      el().querySelector('button')!.click();
      await settle(fixture);
      expect(text()).toContain('4 °C · alle 22:00');

      await comeBack('2026-12-25T07:00:00Z');
      // Until the answer: the old value, as old as it is
      expect(text()).toContain('4 °C · ieri alle 22:00');
      expect(text()).not.toContain('Caricamento');
      const fresh = { ...at22, value: -2, measured_at: '2026-12-25T06:00:00Z' };
      backend
        .expectOne('/api/routes/3/conditions')
        .flush(routeConditions([place(['start'], { temperature: fresh, humidity: value(80) })]));
      await settle(fixture);
      expect(text()).toContain('-2 °C · alle 7:00');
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
