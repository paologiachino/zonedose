import { Component, effect, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { GarminActivity, GarminService, Visibility } from '../garmin/garmin.service';

/**
 * Public or private for one activity (decision 0004). Without the consent to
 * share, the choice is kept and a note says it counts once sharing is on.
 */
@Component({
  selector: 'app-visibility-switch',
  imports: [RouterLink],
  template: `
    <div class="flex flex-col gap-1">
      <div
        role="group"
        aria-label="Visibilità"
        class="inline-flex w-fit overflow-hidden rounded-md border border-slate-300 text-sm"
      >
        @for (option of options; track option.value) {
          <button
            type="button"
            class="px-3 py-1 disabled:opacity-50"
            [class]="
              visibility() === option.value
                ? 'bg-slate-900 text-white'
                : 'bg-white hover:bg-slate-100'
            "
            [attr.aria-pressed]="visibility() === option.value"
            [disabled]="busy()"
            (click)="set(option.value)"
          >
            {{ option.label }}
          </button>
        }
      </div>
      @if (consented() === false) {
        <p class="text-xs text-slate-500">
          Diventa visibile agli altri solo quando attivi la condivisione.
          <a routerLink="/profile" class="text-indigo-700 hover:underline"
            >Attiva la condivisione</a
          >
        </p>
      }
      @if (error(); as message) {
        <p role="alert" class="text-xs text-red-700">{{ message }}</p>
      }
    </div>
  `,
})
export class VisibilitySwitch {
  private readonly api = inject(GarminService);

  readonly activity = input.required<GarminActivity>();

  protected readonly options: { value: Visibility; label: string }[] = [
    { value: 'public', label: 'Pubblica' },
    { value: 'private', label: 'Privata' },
  ];
  protected readonly visibility = signal<Visibility>('private');
  /** Null until known: no note while the consent is being read, nor if it cannot be. */
  protected readonly consented = signal<boolean | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  constructor() {
    effect(() => this.visibility.set(this.activity().visibility));
    void this.api
      .sharing()
      .then((s) => this.consented.set(s.consented_at !== null))
      .catch(() => this.consented.set(null));
  }

  protected async set(visibility: Visibility): Promise<void> {
    if (visibility === this.visibility()) {
      return;
    }
    const before = this.visibility();
    this.visibility.set(visibility);
    this.busy.set(true);
    this.error.set(null);
    try {
      this.visibility.set(
        (await this.api.setVisibility(this.activity().id, visibility)).visibility,
      );
    } catch {
      this.visibility.set(before);
      this.error.set('Non è stato possibile salvare la visibilità. Riprova.');
    } finally {
      this.busy.set(false);
    }
  }
}
