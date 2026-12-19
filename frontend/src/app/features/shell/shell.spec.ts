import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';

import { provideFakeSession, USERS } from '../../../testing/fake-session';
import { PendingUsersStore } from '../admin/pending-users.store';
import { GarminKeyStatus } from '../garmin/garmin.service';
import { GarminState, GarminStatusStore } from '../garmin/garmin-status.store';
import { Shell } from './shell';

class FakeGarminStatus {
  readonly status = signal<GarminKeyStatus | null>(null);
  readonly state = signal<GarminState>('loading');
  loadCalls = 0;
  load(): Promise<void> {
    this.loadCalls++;
    return Promise.resolve();
  }
}

class FakePending {
  readonly count = signal<number | null>(null);
  refreshCalls = 0;
  refresh(): Promise<void> {
    this.refreshCalls++;
    return Promise.resolve();
  }
}

function setup(user: typeof USERS.active | typeof USERS.admin) {
  const [session] = provideFakeSession(user);
  const garmin = new FakeGarminStatus();
  const pending = new FakePending();
  TestBed.configureTestingModule({
    providers: [
      session,
      provideRouter([{ path: '**', children: [] }]),
      { provide: GarminStatusStore, useValue: garmin },
      { provide: PendingUsersStore, useValue: pending },
    ],
  });
  const fixture = TestBed.createComponent(Shell);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  return { fixture, el, garmin, pending };
}

const linkTexts = (el: HTMLElement) =>
  Array.from(el.querySelectorAll('aside a')).map((a) => a.textContent?.trim());

describe('Shell', () => {
  it.each([
    ['/', 'Dashboard', 'Attività'],
    ['/activities/1', 'Attività', 'Dashboard'],
  ])('marks only the current entry active at %s', async (url, active, idle) => {
    const { fixture, el } = setup(USERS.active);
    await TestBed.inject(Router).navigateByUrl(url);
    fixture.detectChanges();
    const link = (label: string) =>
      Array.from(el.querySelectorAll('aside nav a')).find((a) =>
        a.textContent?.includes(label),
      ) as HTMLElement;
    const on = link(active);
    expect(on.classList).toContain('bg-navy');
    expect(on.classList).toContain('text-white');
    expect(on.classList).not.toContain('hover:bg-pearl-deep');
    const off = link(idle);
    expect(off.classList).not.toContain('bg-navy');
    expect(off.classList).toContain('text-navy');
  });

  it('draws the side menu on pearl, without the coral dot, next to paper content', () => {
    const { el } = setup(USERS.active);
    const aside = el.querySelector('aside') as HTMLElement;
    expect(aside.classList).toContain('bg-pearl');
    expect(aside.classList).not.toContain('bg-navy');
    expect(aside.querySelectorAll('nav .bg-coral').length).toBe(0);
    expect(el.querySelector('aside + div')?.classList).toContain('bg-paper');
    // On phones the wrapper is not a flex row, so the paper must fill the screen itself.
    expect(el.querySelector('aside + div')?.classList).toContain('min-h-screen');
  });

  it('shows the training and account groups to a user, without administration', () => {
    const { el, garmin, pending } = setup(USERS.active);
    const aside = el.querySelector('aside') as HTMLElement;
    const hrefs = Array.from(aside.querySelectorAll('a[href]')).map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual(expect.arrayContaining(['/', '/activities', '/segments', '/profile']));
    expect(aside.textContent).toContain('Dashboard');
    expect(aside.textContent).toContain('Attività');
    expect(aside.textContent).toContain('Profilo');
    expect(aside.textContent).not.toContain('Utenti');
    expect(aside.textContent).not.toContain('Amministrazione');
    expect(garmin.loadCalls).toBe(1);
    expect(pending.refreshCalls).toBe(0);
  });

  it('shows Utenti with the pending badge to an admin', () => {
    const { fixture, el, pending } = setup(USERS.admin);
    const aside = el.querySelector('aside') as HTMLElement;
    expect(linkTexts(el).some((t) => t?.startsWith('Utenti'))).toBe(true);
    expect(aside.textContent).toContain('Amministrazione');
    expect(pending.refreshCalls).toBe(1);
    expect(aside.querySelector('[data-testid=pending-badge]')).toBeNull();

    pending.count.set(2);
    fixture.detectChanges();
    expect(aside.querySelector('[data-testid=pending-badge]')?.textContent?.trim()).toBe(
      '2 in attesa',
    );

    pending.count.set(0);
    fixture.detectChanges();
    expect(aside.querySelector('[data-testid=pending-badge]')).toBeNull();
  });

  it.each([
    ['synced', 'Garmin sincronizzato'],
    ['error', 'Sincronizzazione non riuscita'],
    ['disconnected', 'Collega Garmin'],
  ] as const)('shows the Garmin box when %s', (state, text) => {
    const { fixture, el, garmin } = setup(USERS.active);
    garmin.status.set({
      connected: state !== 'disconnected',
      created_at: null,
      updated_at: null,
      last_sync_at: new Date().toISOString(),
      last_sync_error: null,
      key_rejected: false,
    });
    garmin.state.set(state);
    fixture.detectChanges();
    const box = el.querySelector('aside app-garmin-status-box') as HTMLElement;
    expect(box.textContent).toContain(text);
    const card = box.firstElementChild as HTMLElement;
    expect(card.classList).toContain('bg-white');
    expect(card.classList).not.toContain('text-white');
    if (state === 'synced') {
      expect(box.textContent).toContain('ultimo aggiornamento');
    } else {
      expect(box.querySelector('a')?.getAttribute('href')).toBe('/profile');
    }
  });

  it('says a key without a first sync is connected, not synced', () => {
    const { fixture, el, garmin } = setup(USERS.active);
    garmin.status.set({
      connected: true,
      created_at: null,
      updated_at: null,
      last_sync_at: null,
      last_sync_error: null,
      key_rejected: false,
    });
    garmin.state.set('synced');
    fixture.detectChanges();
    const text = el.querySelector('aside app-garmin-status-box')?.textContent;
    expect(text).toContain('Garmin collegato');
    expect(text).toContain('in attesa della prima sincronizzazione');
    expect(text).not.toContain('Garmin sincronizzato');
  });

  it('shows nothing in the Garmin box when the status is unavailable', () => {
    const { fixture, el, garmin } = setup(USERS.active);
    garmin.state.set('unavailable');
    fixture.detectChanges();
    expect(el.querySelector('aside app-garmin-status-box')?.textContent?.trim()).toBe('');
  });

  it('returns the focus to the Menu button when Escape closes the drawer', () => {
    const { fixture, el } = setup(USERS.active);
    document.body.appendChild(el);
    const menu = el.querySelector('button[aria-controls=mobile-nav]') as HTMLButtonElement;
    const escape = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

    escape();
    fixture.detectChanges();
    expect(document.activeElement).not.toBe(menu);

    menu.click();
    fixture.detectChanges();
    (el.querySelector('#mobile-nav a') as HTMLElement).focus();
    escape();
    fixture.detectChanges();
    expect(document.activeElement).toBe(menu);
    el.remove();
  });

  it('shows nothing in the Garmin box while loading', () => {
    const { el } = setup(USERS.active);
    expect(el.querySelector('aside app-garmin-status-box')?.textContent?.trim()).toBe('');
  });

  it('closes the drawer on navigation and Escape', async () => {
    const { fixture, el } = setup(USERS.active);
    const menu = el.querySelector('button[aria-controls=mobile-nav]') as HTMLButtonElement;
    expect(el.querySelector('#mobile-nav')).toBeNull();
    expect(menu.getAttribute('aria-expanded')).toBe('false');

    menu.click();
    fixture.detectChanges();
    expect(el.querySelector('#mobile-nav')).not.toBeNull();
    expect(menu.getAttribute('aria-expanded')).toBe('true');

    await TestBed.inject(Router).navigateByUrl('/activities');
    fixture.detectChanges();
    expect(el.querySelector('#mobile-nav')).toBeNull();

    menu.click();
    fixture.detectChanges();
    expect(el.querySelector('#mobile-nav')).not.toBeNull();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(el.querySelector('#mobile-nav')).toBeNull();
  });

  it('shows a pearl top bar with a white Menu button on phones', () => {
    const { el } = setup(USERS.active);
    const menu = el.querySelector('button[aria-controls=mobile-nav]') as HTMLElement;
    const bar = menu.closest('div.md\\:hidden') as HTMLElement;
    expect(bar.classList).toContain('bg-pearl');
    for (const c of [
      'bg-white',
      'border-line',
      'rounded-lg',
      'min-h-11',
      'text-navy',
      'hover:bg-pearl-deep',
    ]) {
      expect(menu.classList).toContain(c);
    }
  });

  it('opens the profile from the name and the photo', () => {
    const { el } = setup(USERS.active);
    const link = el.querySelector('aside app-user-avatar')?.closest('a');
    expect(link?.getAttribute('href')).toBe('/profile');
    expect(link?.textContent).toContain('Ada Example');
  });

  it('shows the user and the logout button', () => {
    const { el } = setup(USERS.active);
    const aside = el.querySelector('aside') as HTMLElement;
    expect(aside.textContent).toContain('Ada Example');
    expect(aside.querySelector('[data-testid=user-initial]')?.textContent?.trim()).toBe('A');
    expect(aside.querySelector('app-logout-button')).not.toBeNull();
  });
});
