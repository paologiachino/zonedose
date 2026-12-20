import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { provideFakeSession, USERS } from '../../../testing/fake-session';
import { routes } from '../../app.routes';
import { Confirm } from '../../core/confirm';
import { GarminKeyStatus, GarminService } from './garmin.service';
import { GarminStatusStore } from './garmin-status.store';

const NOT_CONNECTED: GarminKeyStatus = {
  connected: false,
  created_at: null,
  updated_at: null,
  last_sync_at: null,
  last_sync_error: null,
  key_rejected: false,
};

const CONNECTED: GarminKeyStatus = {
  connected: true,
  created_at: '2026-11-01T10:00:00Z',
  updated_at: '2026-11-01T10:00:00Z',
  last_sync_at: '2026-12-05T08:15:00Z',
  last_sync_error: null,
  key_rejected: false,
};

async function settle(harness: RouterTestingHarness): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await Promise.resolve();
  }
  await harness.fixture.whenStable();
}

describe('GarminKey', () => {
  let backend: HttpTestingController;
  let harness: RouterTestingHarness;
  let confirmAnswer: boolean;

  beforeEach(() => {
    confirmAnswer = true;
    const [session] = provideFakeSession(USERS.active);
    TestBed.configureTestingModule({
      providers: [
        session,
        provideRouter(routes, withComponentInputBinding()),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Confirm, useValue: { ask: () => confirmAnswer } },
      ],
    });
    backend = TestBed.inject(HttpTestingController);
    // The sidebar frame asks the Garmin status itself: keep that request out of these tests
    vi.spyOn(TestBed.inject(GarminStatusStore), 'load').mockResolvedValue(undefined);
    // The sharing section has its own tests (garmin-sharing.spec.ts)
    vi.spyOn(TestBed.inject(GarminService), 'sharing').mockResolvedValue({
      consented_at: null,
      default_visibility: 'public',
    });
  });

  afterEach(() => backend.verify());

  async function open(status: GarminKeyStatus): Promise<HTMLElement> {
    harness = await RouterTestingHarness.create();
    const navigation = harness.navigateByUrl('/profile');
    await settle(harness);
    backend.expectOne('/api/garmin/key').flush(status);
    await navigation;
    await settle(harness);
    return harness.routeNativeElement as HTMLElement;
  }

  function button(page: HTMLElement, label: string): HTMLButtonElement {
    const found = [...page.querySelectorAll('button')].find((b) => b.textContent?.includes(label));
    if (!found) {
      throw new Error(`No "${label}" button`);
    }
    return found;
  }

  async function typeKey(page: HTMLElement, key: string): Promise<void> {
    const input = page.querySelector<HTMLInputElement>('#garmin-api-key')!;
    input.value = key;
    input.dispatchEvent(new Event('input'));
    await settle(harness);
  }

  it('is a titled section of the profile page', async () => {
    const page = await open(NOT_CONNECTED);
    expect(page.querySelectorAll('h1')).toHaveLength(1);
    expect(page.querySelector('app-page-header h1')?.textContent).toContain('Profilo');
    expect(page.querySelector('app-garmin-key h2')?.textContent).toContain('Garmin');
  });

  /** The section's own markup, without the sharing card (restyled on its own). */
  function own(page: HTMLElement): HTMLElement {
    const copy = page.querySelector('app-garmin-key')!.cloneNode(true) as HTMLElement;
    copy.querySelector('app-garmin-sharing')?.remove();
    return copy;
  }

  it('shows the connection in a card with a green status and the three buttons in their roles', async () => {
    const page = await open(CONNECTED);
    const title = page.querySelector('app-garmin-key h2')!;
    expect(title.classList).toContain('text-[22px]');
    expect(title.classList).toContain('font-bold');
    const status = [...page.querySelectorAll('app-garmin-key p')].find(
      (p) => p.textContent?.trim() === 'Collegato',
    )!;
    expect(status.closest('app-card')).not.toBeNull();
    expect(status.classList).toContain('text-ok');
    expect(status.querySelector('[aria-hidden="true"]')?.classList).toContain('bg-ok');
    expect(button(page, 'Sincronizza ora').classList).toContain('bg-navy');
    expect(button(page, 'Sostituisci chiave').classList).toContain('border-line');
    expect(button(page, 'Scollega').classList).toContain('text-danger');
    const link = [...page.querySelectorAll('a')].find((a) =>
      a.textContent?.includes('Vai alle attività'),
    )!;
    expect(link.classList).toContain('text-coral-deep');
  });

  it('shows only the rejection when the key was refused and the last sync failed', async () => {
    const page = await open({ ...CONNECTED, key_rejected: true, last_sync_error: 'refused' });
    const boxes = own(page).querySelectorAll('.bg-pearl');
    expect(boxes).toHaveLength(1);
    expect(boxes[0].textContent).toContain('Garmin ha rifiutato la chiave');
    expect(own(page).textContent).not.toContain('Garmin non rispondeva');
  });

  it('opens the key form in a card with the shared input', async () => {
    const page = await open(NOT_CONNECTED);
    const form = page.querySelector('app-garmin-key form')!;
    expect(form.closest('app-card')).not.toBeNull();
    const heading = form.closest('app-card')!.querySelector('h3')!;
    expect(heading.classList).toContain('text-lg');
    expect(heading.classList).toContain('font-bold');
    expect(page.querySelector('#garmin-api-key')?.classList).toContain('border-line');
    expect(button(page, 'Salva chiave').classList).toContain('bg-navy');
    const garmin = [...page.querySelectorAll('a')].find((a) =>
      a.textContent?.includes('Garmin Connect'),
    )!;
    expect(garmin.classList).toContain('text-coral-deep');
    expect(own(page).innerHTML).not.toMatch(/slate-|indigo-|red-|green-|amber-|font-display/);
  });

  it('replaces the key with a secondary cancel, hiding the replace button', async () => {
    const page = await open(CONNECTED);
    button(page, 'Sostituisci chiave').click();
    await settle(harness);
    expect(button(page, 'Annulla').classList).toContain('border-line');
    expect(
      [...page.querySelectorAll('button')].some((b) =>
        b.textContent?.includes('Sostituisci chiave'),
      ),
    ).toBe(false);
    expect(own(page).innerHTML).not.toMatch(/slate-|indigo-|red-|green-|amber-|font-display/);
  });

  it('explains how to create a key when not connected, in a password field', async () => {
    const page = await open(NOT_CONNECTED);

    expect(page.textContent).toContain('Collega il tuo account Garmin');
    expect(page.querySelector('a[href*="connect.garmin.com"]')).toBeTruthy();
    expect(page.querySelector<HTMLInputElement>('#garmin-api-key')!.type).toBe('password');
  });

  it('saves the key trimmed, then forgets it', async () => {
    const page = await open(NOT_CONNECTED);
    await typeKey(page, '  synthetic-key \n');

    button(page, 'Salva chiave').click();
    await settle(harness);
    const req = backend.expectOne('/api/garmin/key');
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({ api_key: 'synthetic-key' });
    req.flush({ ...CONNECTED, last_sync_at: null });
    await settle(harness);
    // The shared status (sidebar, dashboard) is reloaded after the save
    const reload = backend.expectOne('/api/garmin/key');
    expect(reload.request.method).toBe('GET');
    reload.flush({ ...CONNECTED, last_sync_at: null });
    await settle(harness);

    expect(page.querySelector('[role=status]')?.textContent).toContain('verificata con Garmin');
    expect(page.textContent).toContain('Collegato');
    expect(page.querySelector('#garmin-api-key')).toBeNull();
  });

  it('shows why Garmin refused the key, and keeps the form', async () => {
    const page = await open(NOT_CONNECTED);
    await typeKey(page, 'synthetic-wrong-key');

    button(page, 'Salva chiave').click();
    await settle(harness);
    backend
      .expectOne('/api/garmin/key')
      .flush({ detail: 'Garmin refused this key' }, { status: 422, statusText: 'Unprocessable' });
    await settle(harness);

    expect(page.querySelector('[role=alert]')?.textContent).toContain(
      'Garmin ha rifiutato la chiave',
    );
    expect(page.querySelector('#garmin-api-key')).toBeTruthy();
  });

  it('syncs now and reports what arrived', async () => {
    const page = await open(CONNECTED);

    button(page, 'Sincronizza ora').click();
    await settle(harness);
    backend.expectOne('/api/garmin/sync').flush({
      fetched: 3,
      added: 2,
      updated: 0,
      removed: 0,
      tracks_added: 1,
      synced_at: '2026-12-05T09:00:00Z',
    });
    await settle(harness);
    backend.expectOne('/api/garmin/key').flush(CONNECTED);
    await settle(harness);

    expect(page.querySelector('[role=status]')?.textContent).toContain(
      '2 nuove attività, 1 traccia GPS',
    );

    // Edits and deletions made on Garmin are reported only when there are some
    button(page, 'Sincronizza ora').click();
    await settle(harness);
    backend.expectOne('/api/garmin/sync').flush({
      fetched: 3,
      added: 0,
      updated: 1,
      removed: 2,
      tracks_added: 0,
      synced_at: '2026-12-05T10:00:00Z',
    });
    await settle(harness);
    backend.expectOne('/api/garmin/key').flush(CONNECTED);
    await settle(harness);

    expect(page.querySelector('[role=status]')?.textContent).toContain(
      '0 nuove attività, 1 aggiornata da Garmin, 2 cancellate su Garmin, 0 tracce GPS',
    );
  });

  it('asks for a new key when Garmin refused the saved one', async () => {
    const page = await open({ ...CONNECTED, key_rejected: true, last_sync_error: 'refused' });

    expect(page.textContent).toContain('sincronizzazione è sospesa');
    expect(button(page, 'Sincronizza ora').disabled).toBe(true);
  });

  it('disconnects only after confirmation', async () => {
    const page = await open(CONNECTED);
    confirmAnswer = false;
    button(page, 'Scollega').click();
    await settle(harness);
    backend.expectNone('/api/garmin/key');

    confirmAnswer = true;
    button(page, 'Scollega').click();
    await settle(harness);
    const req = backend.expectOne('/api/garmin/key');
    expect(req.request.method).toBe('DELETE');
    req.flush(null, { status: 204, statusText: 'No Content' });
    await settle(harness);
    backend.expectOne('/api/garmin/key').flush(NOT_CONNECTED);
    await settle(harness);

    expect(page.textContent).toContain('Garmin scollegato');
    expect(page.querySelector('#garmin-api-key')).toBeTruthy();
  });
  it('shows no sharing section before connecting', async () => {
    const page = await open(NOT_CONNECTED);
    expect(page.querySelector('app-garmin-sharing')).toBeNull();
  });

  it('shows the sharing section once connected', async () => {
    const page = await open(CONNECTED);
    expect(page.querySelector('app-garmin-sharing')).not.toBeNull();
  });
});
