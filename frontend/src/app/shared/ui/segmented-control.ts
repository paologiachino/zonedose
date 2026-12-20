import { Component, input, model } from '@angular/core';

import type { OptionValue } from './chip-group';
import { segment } from './ui-classes';

/** A segmented control for navy bands: the chosen option coral with navy text. */
@Component({
  selector: 'app-segmented',
  template: `
    <div role="group" class="flex gap-1 rounded-lg bg-white/8 p-1" [attr.aria-label]="label()">
      @for (o of options(); track o.value) {
        <button
          type="button"
          [class]="segmentClass(o.value === selected())"
          [attr.aria-pressed]="o.value === selected()"
          (click)="selected.set(o.value)"
        >
          {{ o.label }}
        </button>
      }
    </div>
  `,
})
export class SegmentedControl {
  readonly label = input.required<string>();
  readonly options = input.required<readonly { value: OptionValue; label: string }[]>();
  readonly selected = model<OptionValue>(null);

  protected readonly segmentClass = segment;
}
