import { Component, inject, input } from '@angular/core';

import { button } from '../../shared/ui/ui-classes';
import { ConditionsStore } from './conditions.store';

/** The button that has a station read now, and what came of it. */
@Component({
  selector: 'app-station-refresh',
  host: { class: 'block empty:hidden' },
  template: `
    @if (store.canRead()) {
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
        <!-- Not disabled, which would lose the focus -->
        <button
          type="button"
          [class]="secondary"
          [attr.aria-disabled]="store.reading() !== null ? true : null"
          [attr.aria-describedby]="describedBy()"
          (click)="store.read(at(), station())"
        >
          {{ store.reading() === at() ? 'Aggiornamento…' : 'Aggiorna' }}
        </button>
        <p role="status" class="text-sm text-muted">
          {{ store.outcome()?.at === at() ? store.outcome()?.text : '' }}
        </p>
      </div>
    }
  `,
})
export class StationRefresh {
  readonly station = input.required<number>();
  /** Which button this is: a station can have more than one on the page. */
  readonly at = input.required<string>();
  /** The id of the element with the station's name. */
  readonly describedBy = input.required<string>();

  protected readonly store = inject(ConditionsStore);
  protected readonly secondary = button('secondary') + ' aria-disabled:opacity-50';
}
