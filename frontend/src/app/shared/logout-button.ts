import { Component, inject, signal } from '@angular/core';

import { SessionService } from '../core/session/session.service';

/** "Esci" button, used in the sidebar and on the waiting pages. */
@Component({
  selector: 'app-logout-button',
  template: `
    <button type="button" [class]="classes" [disabled]="busy()" (click)="logout()">Esci</button>
  `,
})
export class LogoutButton {
  private readonly session = inject(SessionService);
  protected readonly busy = signal(false);

  protected readonly classes =
    'rounded-lg border border-line bg-white px-3 py-1.5 text-sm font-semibold text-navy hover:bg-pearl-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy disabled:opacity-50';

  protected async logout(): Promise<void> {
    this.busy.set(true);
    await this.session.logout();
    this.busy.set(false);
  }
}
