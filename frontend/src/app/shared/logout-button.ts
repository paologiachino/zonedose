import { Component, computed, inject, input, signal } from '@angular/core';

import { SessionService } from '../core/session/session.service';

/** "Esci" button, used in the sidebar and on the waiting pages. */
@Component({
  selector: 'app-logout-button',
  template: `
    <button type="button" [class]="classes()" [disabled]="busy()" (click)="logout()">Esci</button>
  `,
})
export class LogoutButton {
  private readonly session = inject(SessionService);
  protected readonly busy = signal(false);

  /** `dark` is for navy backgrounds (the sidebar); `light` is the default. */
  readonly tone = input<'light' | 'dark'>('light');
  protected readonly classes = computed(() =>
    this.tone() === 'dark'
      ? 'rounded-md border border-white/30 px-3 py-1.5 text-sm text-white/60 hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral disabled:opacity-50'
      : 'rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-100 disabled:opacity-50',
  );

  protected async logout(): Promise<void> {
    this.busy.set(true);
    await this.session.logout();
    this.busy.set(false);
  }
}
