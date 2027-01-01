import { Component, computed, input, model } from '@angular/core';

import { SWITCH, SWITCH_ON_NAVY } from '../../shared/ui/ui-classes';
import { formatDuration } from './format';

/** Leaves the warm-up out of the figures and of the charts of an activity, and says whose they are. */
@Component({
  selector: 'app-warmup-switch',
  host: { class: 'block' },
  template: `
    <label class="flex w-fit cursor-pointer items-center gap-2.5 text-[15px] font-bold">
      <input
        type="checkbox"
        role="switch"
        [class]="onNavy() ? navySwitch : paperSwitch"
        [checked]="on()"
        (change)="on.set($any($event.target).checked)"
      />
      Senza riscaldamento
    </label>
    @if (on()) {
      <p
        role="status"
        class="mt-1 text-sm"
        [class]="onNavy() ? 'text-muted-on-navy' : 'text-muted'"
      >
        Dati calcolati da Zonedose senza i primi {{ time() }}: possono differire di poco da quelli
        di Garmin.
      </p>
    }
  `,
})
export class WarmupSwitch {
  readonly on = model.required<boolean>();
  /** How long the warm-up is. */
  readonly seconds = input.required<number>();
  readonly onNavy = input(false);

  protected readonly time = computed(() => formatDuration(this.seconds()));
  protected readonly navySwitch = SWITCH_ON_NAVY;
  protected readonly paperSwitch = SWITCH;
}
