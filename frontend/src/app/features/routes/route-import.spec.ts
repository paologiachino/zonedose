import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { plannedRouteDetail } from '../../../testing/routes';
import { settle } from '../../../testing/settle';
import { RouteImport } from './route-import';
import { PlannedRouteDetail } from './routes.service';

const GPX = '<gpx><trk><name>Sàlita</name></trk></gpx>';

describe('RouteImport', () => {
  let backend: HttpTestingController;
  let fixture: ComponentFixture<RouteImport>;
  let imported: PlannedRouteDetail[];

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    backend = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(RouteImport);
    imported = [];
    fixture.componentInstance.imported.subscribe((route) => imported.push(route));
    await settle(fixture);
  });

  afterEach(() => backend.verify());

  const el = () => fixture.nativeElement as HTMLElement;
  const button = (text: string) =>
    [...el().querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;
  const submit = () => el().querySelector<HTMLButtonElement>('button[type="submit"]')!;
  const alert = () => el().querySelector('[role="alert"]')?.textContent?.trim();

  /** Chooses a file as the browser does; jsdom cannot fill a file input by itself. */
  async function choose(file: File | null): Promise<HTMLInputElement> {
    const picker = el().querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(picker, 'files', { configurable: true, value: file ? [file] : [] });
    picker.dispatchEvent(new Event('change'));
    await settle(fixture);
    return picker;
  }

  async function sport(label: string): Promise<void> {
    button(label).click();
    await settle(fixture);
  }

  /** Presses the button and waits for the file to be read. */
  async function send() {
    submit().click();
    return vi.waitFor(() => backend.expectOne({ method: 'POST', url: '/api/routes' }));
  }

  it('sends the text of the file and the sport, and no name unless typed', async () => {
    await choose(new File([GPX], 'tour.gpx'));
    expect(el().textContent).toContain('tour.gpx');
    await sport('Altro');

    const req = await send();
    expect(req.request.body).toEqual({ gpx: GPX, sport: 'other' });
    req.flush(plannedRouteDetail());
    await settle(fixture);
    expect(imported.map((r) => r.id)).toEqual([3]);
  });

  it('sends the name typed, without spaces around it', async () => {
    await choose(new File([GPX], 'tour.gpx'));
    await sport('Ciclismo');
    const name = el().querySelector<HTMLInputElement>('input[type="text"]')!;
    name.value = '  Domenica ';
    name.dispatchEvent(new Event('input'));

    const req = await send();
    expect(req.request.body).toEqual({ gpx: GPX, sport: 'cycling', name: 'Domenica' });
    req.flush(plannedRouteDetail());
  });

  const types = () =>
    [...(el().querySelector('[aria-label="Tipo"]')?.querySelectorAll('button') ?? [])].map(
      (b) => `${b.textContent?.trim()}${b.getAttribute('aria-pressed') === 'true' ? '*' : ''}`,
    );

  it('offers the types of the sport, and none is needed', async () => {
    expect(types()).toEqual([]);
    await sport('Ciclismo');
    expect(types()).toEqual([
      'Non indicato*',
      'Bici da strada',
      'Gravel',
      'Mountain bike',
      'E-bike',
    ]);
    await sport('Sci di fondo');
    expect(types()).toEqual(['Non indicato*', 'Classico', 'Pattinato']);
    await sport('Escursionismo');
    expect(types()).toEqual([]);
    await sport('Altro');
    expect(types()).toEqual([
      'Non indicato*',
      'Corsa su strada',
      'Trail',
      'Camminata',
      'Ciaspole',
      'Scialpinismo',
    ]);
  });

  it('sends the type, unless the sport was changed after it', async () => {
    await choose(new File([GPX], 'tour.gpx'));
    await sport('Ciclismo');
    await sport('Bici da strada');
    // Pressed again: still the same sport
    await sport('Ciclismo');
    expect(types()).toContain('Bici da strada*');
    const req = await send();
    expect(req.request.body).toEqual({ gpx: GPX, sport: 'cycling', type: 'road_biking' });
    req.flush(null, { status: 500, statusText: 'Refused' });
    await settle(fixture);

    await sport('Sci di fondo');
    const again = await send();
    expect(again.request.body).toEqual({ gpx: GPX, sport: 'cross_country_skiing' });
    again.flush(plannedRouteDetail());
  });

  it('waits for both the file and the sport, and while sending', async () => {
    expect(submit().disabled).toBe(true);
    await choose(new File([GPX], 'tour.gpx'));
    expect(submit().disabled).toBe(true);
    await sport('Ciclismo');
    expect(submit().disabled).toBe(false);

    const req = await send();
    await settle(fixture);
    expect(submit().disabled).toBe(true);
    expect(fixture.componentInstance.busy()).toBe(true);
    req.flush(plannedRouteDetail());
    await settle(fixture);
    expect(fixture.componentInstance.busy()).toBe(false);
  });

  it('refuses a file too large without sending it', async () => {
    await sport('Ciclismo');
    await choose(new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'large.gpx'));
    expect(alert()).toContain('5 MB');
    expect(submit().disabled).toBe(true);

    await choose(new File([new Uint8Array(5 * 1024 * 1024)], 'just-right.gpx'));
    expect(alert()).toBeUndefined();
    expect(submit().disabled).toBe(false);
  });

  it.each([
    [422, 'GPX'],
    [413, '5 MB'],
    [500, 'Riprova'],
  ])('shows a refusal with %i, and the same file can be chosen again', async (status, words) => {
    const file = new File([GPX], 'tour.gpx');
    await choose(file);
    await sport('Ciclismo');
    (await send()).flush(null, { status, statusText: 'Refused' });
    await settle(fixture);
    expect(alert()).toContain(words);
    expect(imported).toEqual([]);

    // Emptied after each choice, or the browser would not see a change
    const picker = await choose(file);
    expect(picker.value).toBe('');
    expect(alert()).toBeUndefined();
    expect(submit().disabled).toBe(false);
  });

  it('keeps the file when the choice is cancelled', async () => {
    await choose(new File([GPX], 'tour.gpx'));
    await choose(null);
    expect(el().textContent).toContain('tour.gpx');
  });

  it('says so when the file cannot be read', async () => {
    const file = new File([GPX], 'gone.gpx');
    file.text = () => Promise.reject(new DOMException('gone', 'NotFoundError'));
    await choose(file);
    await sport('Ciclismo');
    submit().click();
    await settle(fixture);
    expect(alert()).toContain('leggere');
    expect(submit().disabled).toBe(false);
  });

  it('tells nobody once the page was left', async () => {
    await choose(new File([GPX], 'tour.gpx'));
    await sport('Ciclismo');
    const req = await send();
    fixture.destroy();
    req.flush(plannedRouteDetail());
    await Promise.resolve();
    expect(imported).toEqual([]);
  });
});
