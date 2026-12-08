import { Component, computed, input } from '@angular/core';

import { Chart } from '../../shared/charts/chart';
import { Zone, zoneBarsOption, zonesLabel } from './format';

/** Time in each zone as horizontal bars, one colour per zone. */
@Component({
  selector: 'app-zone-bars',
  imports: [Chart],
  template: `
    <div class="rounded-md border border-slate-200 bg-white p-3">
      <h3 class="mb-2 text-sm font-medium">{{ title() }}</h3>
      <app-chart [option]="option()" [label]="label()" [height]="height()" />
    </div>
  `,
})
export class ZoneBars {
  readonly title = input.required<string>();
  readonly zones = input.required<Zone[]>();
  readonly colours = input.required<readonly string[]>();

  protected readonly option = computed(() => zoneBarsOption(this.zones(), this.colours()));
  protected readonly label = computed(() => zonesLabel(this.title(), this.zones()));
  /** About two lines of text per zone: 5 or 7 bars keep the same thickness. */
  protected readonly height = computed(() => `${this.zones().length * 2}rem`);
}
