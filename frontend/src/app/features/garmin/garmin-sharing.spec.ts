import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { Confirm } from '../../core/confirm';
import { GarminSharing as SharingChoice } from './garmin.service';
import { GarminSharing } from './garmin-sharing';

const NONE: SharingChoice = { consented_at: null, default_visibility: 'public' };
const GIVEN: SharingChoice = { consented_at: '2026-12-08T10:00:00Z', default_visibility: 'public' };

describe('GarminSharing', () => {
  let backend: HttpTestingController;
  let fixture: ComponentFixture<GarminSharing>;
  let confirmAnswer: boolean;
  let asked: string[];

  beforeEach(() => {
    confirmAnswer = true;
    asked = [];
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: Confirm,
          useValue: {
            ask: (text: string) => {
              asked.push(text);
              return confirmAnswer;
            },
          },
        },
      ],
    });
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  const el = () => fixture.nativeElement as HTMLElement;
  const radio = (value: string) =>
    el().querySelector<HTMLInputElement>(`input[type="radio"][value="${value}"]`)!;
  const button = (text: string) =>
    [...el().querySelectorAll('button')].find((b) => b.textContent?.includes(text));

  async function settle(): Promise<void> {
    for (let i = 0; i < 5; i++) {
      await Promise.resolve();
    }
    await fixture.whenStable();
  }

  async function open(choice: SharingChoice): Promise<void> {
    fixture = TestBed.createComponent(GarminSharing);
    await settle();
    backend.expectOne('/api/garmin/sharing').flush(choice);
    await settle();
  }

  it('explains what others see and starts with the consent unticked', async () => {
    await open(NONE);
    expect(el().textContent).toContain('Condivisione');
    expect(el().textContent).toContain('senza i primi e gli ultimi 200 metri');
    expect(el().textContent).toContain('Non vedranno mai la frequenza cardiaca');
    expect(el().textContent).toContain('dinamiche di corsa');
    const box = el().querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    expect(box.checked).toBe(false);
    expect(button('Rendi pubbliche')).toBeUndefined();
  });

  it('explains the sharing in a pearl box inside a card', async () => {
    await open(NONE);
    const card = el().querySelector('app-card')!;
    expect(card).not.toBeNull();
    const heading = card.querySelector('h3')!;
    expect(heading.textContent).toContain('Condivisione');
    expect(heading.classList).toContain('text-lg');
    expect(heading.classList).toContain('font-bold');
    const explanation = [...card.querySelectorAll('p')].find((p) =>
      p.textContent?.includes('Non vedranno mai la frequenza cardiaca'),
    )!;
    expect(explanation.classList).toContain('bg-pearl');
  });

  it('asks for consent with a navy checkbox and a primary save', async () => {
    await open(NONE);
    expect(el().querySelector('input[type="checkbox"]')?.classList).toContain('accent-navy');
    expect(button('Salva')?.classList).toContain('bg-navy');
    expect(el().querySelector('input[type="radio"]')).toBeNull();
    expect(button('Ritira il consenso')).toBeUndefined();
    expect(el().innerHTML).not.toMatch(/slate-|indigo-|red-|green-|amber-|font-display/);
  });

  it('after consent: navy radios, a secondary publish and a danger withdraw', async () => {
    await open(GIVEN);
    expect(radio('public').classList).toContain('accent-navy');
    expect(radio('private').classList).toContain('accent-navy');
    const date = [...el().querySelectorAll('p')].find((p) =>
      p.textContent?.includes('Consenso dato'),
    )!;
    expect(date.classList).toContain('text-ok');
    expect(button('Rendi pubbliche')?.classList).toContain('border-line');
    // A long label: on a phone it wraps rather than widening the page
    expect(button('Rendi pubbliche')?.classList).toContain('whitespace-normal!');
    expect(button('Ritira il consenso')?.classList).toContain('text-danger');
    expect(el().innerHTML).not.toMatch(/slate-|indigo-|red-|green-|amber-|font-display/);
  });

  it('sends the consent only once ticked', async () => {
    await open(NONE);
    button('Salva')!.click();
    await settle();
    backend.expectNone('/api/garmin/sharing');
    expect(el().querySelector('[role="alert"]')?.textContent).toContain('Spunta');

    const box = el().querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    box.click();
    await settle();
    button('Salva')!.click();
    await settle();
    const req = backend.expectOne({ method: 'PUT', url: '/api/garmin/sharing' });
    expect(req.request.body).toEqual({ consent: true, default_visibility: 'public' });
    req.flush(GIVEN);
    await settle();
    expect(el().textContent).toContain('Consenso dato il');
  });

  it('withdraws the consent', async () => {
    await open(GIVEN);
    button('Ritira il consenso')!.click();
    await settle();
    const req = backend.expectOne({ method: 'PUT', url: '/api/garmin/sharing' });
    expect(req.request.body).toEqual({ consent: false, default_visibility: 'public' });
    req.flush(NONE);
    await settle();
    expect(el().querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(false);
  });

  it('changes the visibility of new activities keeping the consent', async () => {
    await open(GIVEN);
    const priv = el().querySelector<HTMLInputElement>('input[type="radio"][value="private"]')!;
    priv.click();
    await settle();
    // The consent is read again first: a preference never grants it by itself
    backend.expectOne({ method: 'GET', url: '/api/garmin/sharing' }).flush(GIVEN);
    await settle();
    const req = backend.expectOne({ method: 'PUT', url: '/api/garmin/sharing' });
    expect(req.request.body).toEqual({ consent: true, default_visibility: 'private' });
    req.flush({ ...GIVEN, default_visibility: 'private' });
    await settle();
    expect(radio('private').checked).toBe(true);
  });

  it('puts the radio back when saving the preference fails', async () => {
    await open(GIVEN);
    radio('private').click();
    await settle();
    backend.expectOne({ method: 'GET', url: '/api/garmin/sharing' }).flush(GIVEN);
    await settle();
    backend
      .expectOne({ method: 'PUT', url: '/api/garmin/sharing' })
      .flush({ detail: 'Server error' }, { status: 500, statusText: 'Server Error' });
    await settle();
    expect(el().querySelector('[role="alert"]')).not.toBeNull();
    expect(radio('public').checked).toBe(true);
    expect(radio('private').checked).toBe(false);
  });

  it('never gives the consent again through the preference', async () => {
    await open(GIVEN);
    radio('private').click();
    await settle();
    // Withdrawn meanwhile, for example in another tab
    backend.expectOne({ method: 'GET', url: '/api/garmin/sharing' }).flush(NONE);
    await settle();
    backend.expectNone({ method: 'PUT', url: '/api/garmin/sharing' });
    expect(el().querySelector('[role="alert"]')?.textContent).toContain('ritirato');
    expect(el().querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(false);
  });

  it('asks before publishing the past activities', async () => {
    await open(GIVEN);
    confirmAnswer = false;
    button('Rendi pubbliche')!.click();
    await settle();
    backend.expectNone('/api/garmin/sharing/publish-all');
    expect(asked[0]).toContain('tranne quelle che hai reso private a mano');

    confirmAnswer = true;
    button('Rendi pubbliche')!.click();
    await settle();
    backend
      .expectOne({ method: 'POST', url: '/api/garmin/sharing/publish-all' })
      .flush({ changed: 3 });
    await settle();
    expect(el().querySelector('[role="status"]')?.textContent).toContain(
      '3 attività rese pubbliche',
    );
  });

  it('says so when saving fails', async () => {
    await open(GIVEN);
    button('Ritira il consenso')!.click();
    await settle();
    backend
      .expectOne({ method: 'PUT', url: '/api/garmin/sharing' })
      .flush({ detail: 'Server error' }, { status: 500, statusText: 'Server Error' });
    await settle();
    expect(el().querySelector('[role="alert"]')).not.toBeNull();
    expect(el().textContent).toContain('Consenso dato il');
  });
});
