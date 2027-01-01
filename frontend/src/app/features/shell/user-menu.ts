import { Component, ElementRef, inject, input, signal, viewChild } from '@angular/core';
import { isActive, Router, RouterLink } from '@angular/router';

import { LogoutButton } from '../../shared/logout-button';
import { UserAvatar } from '../../shared/user-avatar';

/**
 * The photo of the person in the top bar, and what opens under it: the profile and "Esci". A
 * button that shows some links, not an ARIA menu, which would want the arrow keys.
 */
@Component({
  selector: 'app-user-menu',
  imports: [LogoutButton, RouterLink, UserAvatar],
  host: {
    class: 'relative block min-w-0',
    '(document:click)': 'closeOutside($event)',
    '(document:keydown.escape)': 'closeOnEscape()',
  },
  template: `
    <button
      type="button"
      #toggle
      aria-controls="user-menu"
      [attr.aria-expanded]="open()"
      [title]="name()"
      [class]="inProfile() ? 'bg-navy text-white' : 'text-navy hover:bg-pearl-deep'"
      class="flex min-h-11 min-w-0 cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy"
      (click)="open.set(!open())"
    >
      <app-user-avatar class="h-8 w-8 shrink-0 text-sm" />
      <span class="sr-only">Menu di </span>
      <!-- Below a desktop the photo alone leaves room for the pages -->
      <span
        class="sr-only text-sm leading-tight font-medium wrap-anywhere lg:not-sr-only lg:line-clamp-2 lg:max-w-48"
        >{{ name() }}</span
      >
      <svg
        aria-hidden="true"
        viewBox="0 0 20 20"
        class="h-4 w-4 shrink-0"
        [class.rotate-180]="open()"
        fill="none"
      >
        <path
          d="m5 8 5 5 5-5"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    </button>
    @if (open()) {
      <div
        id="user-menu"
        class="absolute top-full right-0 z-10 mt-1.5 flex w-56 flex-col rounded-2xl border border-line bg-white p-1.5 text-navy shadow-raised"
      >
        <p class="px-3 py-2 text-sm font-semibold wrap-anywhere lg:hidden">{{ name() }}</p>
        <a
          routerLink="/profile"
          class="flex min-h-11 items-center gap-2.5 rounded-lg px-3 text-sm font-medium hover:bg-pearl-deep focus-visible:outline-2 focus-visible:outline-navy"
          (click)="open.set(false)"
        >
          <svg aria-hidden="true" viewBox="0 0 20 20" class="h-5 w-5 shrink-0" fill="none">
            <path
              d="M10 9.500a3.250 3.250 0 1 0 0-6.500 3.250 3.250 0 0 0 0 6.500zM3.500 17c.5-3 3-4.500 6.500-4.500s6 1.500 6.500 4.500"
              stroke="currentColor"
              stroke-width="1.6"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
          Profilo
        </a>
        <app-logout-button [inMenu]="true" />
      </div>
    }
  `,
})
export class UserMenu {
  readonly name = input.required<string | undefined>();

  protected readonly open = signal(false);
  protected readonly inProfile = isActive('/profile', inject(Router), {
    paths: 'subset',
    queryParams: 'ignored',
    fragment: 'ignored',
    matrixParams: 'ignored',
  });
  private readonly toggle = viewChild.required<ElementRef<HTMLButtonElement>>('toggle');
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);

  protected closeOutside(event: Event): void {
    // The path, not contains(): what was pressed may be gone from the page already
    if (this.open() && !event.composedPath().includes(this.element.nativeElement)) {
      this.open.set(false);
    }
  }

  protected closeOnEscape(): void {
    if (this.open()) {
      this.open.set(false);
      this.toggle().nativeElement.focus();
    }
  }
}
