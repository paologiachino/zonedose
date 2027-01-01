import { Component, computed, input } from '@angular/core';

import { Chart } from '../../shared/charts/chart';
import { Zone, zoneBarsOption, zonesLabel } from './format';
import type { ZoneFigure } from './zone-figures';

/** Time in each zone as horizontal bars, one colour per zone, under the average and the maximum. */
@Component({
  selector: 'app-zone-bars',
  imports: [Chart],
  // In a grid: may get narrower than its chart, when a phone is turned
  host: { class: 'min-w-0' },
  template: `
    <div class="rounded-2xl border border-hairline bg-white p-4 shadow-raised sm:p-5">
      <h3 class="mb-2 text-[15px] font-bold">{{ title() }}</h3>
      @if (figures().length > 0) {
        <ul class="mb-2 flex flex-wrap gap-x-6 gap-y-1 text-sm">
          @for (f of figures(); track f.label) {
            <li class="flex items-center gap-1.5">
              <span class="text-muted">{{ f.label }}</span>&ngsp;
              <span class="font-medium tabular-nums">{{ f.text }}</span>&ngsp;
              @if (f.zone; as zone) {
                <span
                  class="ml-1 h-3 w-3 rounded-sm"
                  [style.background-color]="colours()[zone - 1]"
                ></span>
                <span class="font-medium">Z{{ zone }}</span>
              }
            </li>
          }
        </ul>
      }
      <app-chart [option]="option()" [label]="label()" [height]="height()" />
    </div>
  `,
})
export class ZoneBars {
  readonly title = input.required<string>();
  readonly zones = input.required<Zone[]>();
  readonly colours = input.required<readonly string[]>();
  readonly figures = input<ZoneFigure[]>([]);

  protected readonly option = computed(() => zoneBarsOption(this.zones(), this.colours()));
  protected readonly label = computed(() => zonesLabel(this.title(), this.zones()));
  /** About two lines of text per zone: 5 or 7 bars keep the same thickness. */
  protected readonly height = computed(() => `${this.zones().length * 2}rem`);
}
