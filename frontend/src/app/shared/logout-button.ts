import { Component, computed, inject, input, signal } from '@angular/core';

import { SessionService } from '../core/session/session.service';

/** "Esci" button, used in the menu of the person and on the waiting pages. */
@Component({
  selector: 'app-logout-button',
  host: { class: 'block' },
  template: `
    <button type="button" [class]="classes()" [disabled]="busy()" (click)="logout()">
      @if (inMenu()) {
        <svg aria-hidden="true" viewBox="0 0 20 20" class="h-5 w-5 shrink-0" fill="none">
          <path
            d="M12.500 6V3.500h-9v13h9V14M8 10h9.500M14.500 7l3 3-3 3"
            stroke="currentColor"
            stroke-width="1.6"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      }
      Esci
    </button>
  `,
})
export class LogoutButton {
  private readonly session = inject(SessionService);
  protected readonly busy = signal(false);

  /** One of the rows of a menu, and not a button on its own. */
  readonly inMenu = input(false);
  protected readonly classes = computed(() =>
    this.inMenu()
      ? 'flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-lg px-3 text-sm font-medium text-navy hover:bg-pearl-deep focus-visible:outline-2 focus-visible:outline-navy disabled:opacity-50'
      : 'rounded-lg border border-line bg-white px-3 py-1.5 text-sm font-semibold text-navy hover:bg-pearl-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy disabled:opacity-50',
  );

  protected async logout(): Promise<void> {
    this.busy.set(true);
    await this.session.logout();
    this.busy.set(false);
  }
}
