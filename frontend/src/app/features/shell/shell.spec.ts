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
  Array.from(el.querySelectorAll('header a')).map((a) => a.textContent?.trim());

describe('Shell', () => {
  it.each([
    ['/', 'Dashboard', 'Attività'],
    ['/activities/1', 'Attività', 'Dashboard'],
  ])('marks only the current entry active at %s', async (url, active, idle) => {
    const { fixture, el } = setup(USERS.active);
    await TestBed.inject(Router).navigateByUrl(url);
    fixture.detectChanges();
    const link = (label: string) =>
      Array.from(el.querySelectorAll('header nav a')).find((a) =>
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

  it('draws the menu across the top on pearl, without the coral dot, over paper content', () => {
    const { el } = setup(USERS.active);
    expect(el.querySelector('aside')).toBeNull();
    const header = el.querySelector('header') as HTMLElement;
    expect(header.classList).toContain('bg-pearl');
    // In sight while scrolling, as the side menu was; on phones it scrolls away
    expect(header.classList).toContain('md:sticky');
    expect(header.classList).not.toContain('sticky');
    expect(header.querySelectorAll('nav .bg-coral').length).toBe(0);
    expect(header.parentElement?.classList).toContain('bg-paper');
    expect(header.parentElement?.classList).toContain('min-h-screen');
  });

  it('shows the pages and the profile to a user, without administration', () => {
    const { el, garmin, pending } = setup(USERS.active);
    const header = el.querySelector('header') as HTMLElement;
    const hrefs = Array.from(header.querySelectorAll('a[href]')).map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual(expect.arrayContaining(['/', '/activities', '/segments', '/routes']));
    expect(header.textContent).toContain('Dashboard');
    expect(header.textContent).toContain('Attività');
    // In the menu of the person, still closed
    expect(hrefs).not.toContain('/profile');
    expect(header.textContent).not.toContain('Utenti');
    expect(header.textContent).not.toContain('Amministrazione');
    expect(garmin.loadCalls).toBe(1);
    expect(pending.refreshCalls).toBe(0);
  });

  it('shows Utenti with the pending badge to an admin', () => {
    const { fixture, el, pending } = setup(USERS.admin);
    const header = el.querySelector('header') as HTMLElement;
    expect(linkTexts(el).some((t) => t?.startsWith('Utenti'))).toBe(true);
    expect(pending.refreshCalls).toBe(1);
    expect(header.querySelector('[data-testid=pending-badge]')).toBeNull();

    pending.count.set(2);
    fixture.detectChanges();
    expect(header.querySelector('[data-testid=pending-badge]')?.textContent?.trim()).toBe(
      '2 in attesa',
    );
    // Coral with navy text, never white on coral
    expect(header.querySelector('[data-testid=pending-badge]')?.classList).toContain('bg-coral');
    expect(header.querySelector('[data-testid=pending-badge]')?.classList).toContain('text-navy');

    pending.count.set(0);
    fixture.detectChanges();
    expect(header.querySelector('[data-testid=pending-badge]')).toBeNull();
  });

  it('leaves the Garmin status to the profile, out of the menu', () => {
    const { fixture, el, garmin } = setup(USERS.active);
    garmin.status.set({
      connected: true,
      created_at: null,
      updated_at: null,
      last_sync_at: new Date().toISOString(),
      last_sync_error: null,
      key_rejected: false,
    });
    garmin.state.set('synced');
    fixture.detectChanges();
    const header = el.querySelector('header') as HTMLElement;
    expect(header.querySelector('app-garmin-status-box')).toBeNull();
    expect(header.textContent).not.toContain('Garmin');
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

  it('gives a long name two lines, and the whole of it on the pointer', () => {
    const { el } = setup(USERS.admin);
    const name = [...el.querySelectorAll<HTMLElement>('header span')].find(
      (s) => s.textContent?.trim() === 'Admin Example',
    )!;
    expect(name.classList).toContain('lg:line-clamp-2');
    expect(name.closest('button')?.title).toBe('Admin Example');
  });

  it('keeps the groups and their names in the drawer of the phones', () => {
    const { fixture, el } = setup(USERS.admin);
    (el.querySelector('button[aria-controls=mobile-nav]') as HTMLButtonElement).click();
    fixture.detectChanges();
    const drawer = el.querySelector('#mobile-nav') as HTMLElement;
    for (const text of ['Allenamento', 'Account', 'Profilo', 'Amministrazione', 'Utenti']) {
      expect(drawer.textContent).toContain(text);
    }
    // It is under the photo, which is beside the button of the drawer
    expect(drawer.querySelector('app-logout-button')).toBeNull();
    // Turned to a wide screen while open, it must not stay under the bar
    expect(drawer.classList).toContain('md:hidden');
  });

  it('shows a white Menu button on phones', () => {
    const { el } = setup(USERS.active);
    const menu = el.querySelector('button[aria-controls=mobile-nav]') as HTMLElement;
    for (const c of [
      'md:hidden',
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

  describe('the menu under the photo', () => {
    function open() {
      const page = setup(USERS.active);
      document.body.appendChild(page.el);
      const photo = page.el.querySelector('header app-user-avatar')!.closest('button')!;
      const menu = () => page.el.querySelector<HTMLElement>('#user-menu');
      const press = (target: HTMLElement) => {
        target.click();
        page.fixture.detectChanges();
      };
      press(photo);
      return { ...page, photo, menu, press };
    }
    afterEach(() => document.body.replaceChildren());

    it('has the profile and "Esci", which is nowhere else', () => {
      const { el, photo, menu, press } = open();
      expect(photo.textContent).toContain('Ada Example');
      expect(photo.querySelector('[data-testid=user-initial]')?.textContent?.trim()).toBe('A');
      expect(photo.getAttribute('aria-expanded')).toBe('true');
      expect(menu()?.querySelector('a')?.getAttribute('href')).toBe('/profile');
      expect(menu()?.querySelector('app-logout-button button')?.textContent?.trim()).toBe('Esci');
      // Each with its icon
      expect(menu()?.querySelectorAll('a svg, button svg')).toHaveLength(2);
      press(photo);
      expect(menu()).toBeNull();
      expect(photo.getAttribute('aria-expanded')).toBe('false');
      expect(el.querySelector('app-logout-button')).toBeNull();
    });

    it('closes when its profile is chosen, and marks it as the page', async () => {
      const { fixture, photo, menu, press } = open();
      press(menu()!.querySelector('a')!);
      await fixture.whenStable();
      fixture.detectChanges();
      expect(menu()).toBeNull();
      expect(TestBed.inject(Router).url).toBe('/profile');
      expect(photo.classList).toContain('bg-navy');
    });

    it('closes when something else is pressed, or with Escape, which goes back to the photo', () => {
      const { fixture, el, photo, menu, press } = open();
      press(el.querySelector('header')!);
      expect(menu()).toBeNull();
      expect(document.activeElement).not.toBe(photo);
      press(photo);
      menu()!.querySelector('a')!.focus();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      fixture.detectChanges();
      expect(menu()).toBeNull();
      expect(document.activeElement).toBe(photo);
    });
  });
});
