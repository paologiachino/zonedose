import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  computed,
  DestroyRef,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';

import { SessionService } from '../../core/session/session.service';
import { Logo } from '../../shared/logo';
import { LogoutButton } from '../../shared/logout-button';
import { PendingUsersStore } from '../admin/pending-users.store';
import { GarminStatusStore } from '../garmin/garmin-status.store';
import { GarminStatusBox } from './garmin-status-box';

interface NavItem {
  label: string;
  link: string;
  exact: boolean;
  adminOnly?: boolean;
}

const NAV: readonly { label: string; items: readonly NavItem[] }[] = [
  {
    label: 'Allenamento',
    items: [
      { label: 'Dashboard', link: '/', exact: true },
      { label: 'Attività', link: '/activities', exact: false },
      { label: 'Segmenti', link: '/segments', exact: false },
    ],
  },
  { label: 'Account', items: [{ label: 'Garmin', link: '/garmin', exact: false }] },
  {
    label: 'Amministrazione',
    items: [{ label: 'Utenti', link: '/admin/users', exact: false, adminOnly: true }],
  },
];

/**
 * Frame of the signed-in site: a navy sidebar on desktop, a top bar with a
 * drawer below the md breakpoint. The same template (`sidebarBody`) fills both.
 */
@Component({
  selector: 'app-shell',
  imports: [
    NgTemplateOutlet,
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    Logo,
    LogoutButton,
    GarminStatusBox,
  ],
  templateUrl: './shell.html',
  host: { '(document:keydown.escape)': 'closeOnEscape()' },
})
export class Shell {
  private readonly session = inject(SessionService);
  private readonly garminStatus = inject(GarminStatusStore);
  protected readonly pending = inject(PendingUsersStore);

  protected readonly isAdmin = this.session.isAdmin;
  // Colours are chosen per state, never stacked: two utilities for the same property
  // would be decided by Tailwind's CSS order, and a hover variant would beat bg-pearl.
  protected readonly activeClasses = 'bg-pearl text-navy';
  protected readonly idleClasses = 'text-white/80 hover:bg-white/10';
  protected readonly menuOpen = signal(false);
  private readonly menuButton = viewChild<ElementRef<HTMLButtonElement>>('menuButton');
  protected readonly name = computed(() => {
    const user = this.session.user();
    return user?.display_name || user?.email;
  });
  protected readonly initial = computed(() => (this.name() ?? '?').charAt(0).toUpperCase());
  /** The navigation without the groups the user cannot see. */
  protected readonly groups = computed(() =>
    NAV.map((group) => ({
      label: group.label,
      items: group.items.filter((item) => !item.adminOnly || this.isAdmin()),
    })).filter((group) => group.items.length > 0),
  );

  /** Escape closes an open drawer and gives the focus back to the Menu button. */
  protected closeOnEscape(): void {
    if (!this.menuOpen()) {
      return;
    }
    this.menuOpen.set(false);
    this.menuButton()?.nativeElement.focus();
  }

  constructor() {
    void this.garminStatus.load();
    if (this.isAdmin()) {
      void this.pending.refresh();
    }
    // The drawer does not trap focus: it simply closes when the page changes.
    inject(Router)
      .events.pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(inject(DestroyRef)),
      )
      .subscribe(() => this.menuOpen.set(false));
  }
}
