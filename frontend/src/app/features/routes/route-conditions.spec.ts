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
});
