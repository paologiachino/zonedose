import { Component, input, model } from '@angular/core';

import { chip } from './ui-classes';

/** A choice's value; `null` is a real choice, such as "Tutti". */
export type OptionValue = string | number | null;

export interface ChipOption {
  value: OptionValue;
  label: string;
  /** Shown after the label, e.g. how many activities a sport has. */
  count?: number;
}

/**
 * A row of filter chips on paper, one chosen. On phones the row scrolls
 * sideways instead of wrapping; the page itself never does.
 */
@Component({
  selector: 'app-chip-group',
  host: { class: 'block min-w-0' },
  template: `
    <!-- On phones one row that scrolls sideways, with room above for the focus ring -->
    <div
      role="group"
      class="-mx-3.5 flex max-w-[calc(100%+1.75rem)] gap-2 overflow-x-auto px-3.5 pb-1 max-sm:pt-1 sm:mx-0 sm:max-w-full sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0"
      [attr.aria-label]="label()"
    >
      @for (o of options(); track o.value) {
        <button
          type="button"
          [class]="chipClass(o.value === selected())"
          [attr.aria-pressed]="o.value === selected()"
          (click)="selected.set(o.value)"
        >
          {{ o.label }}
          @if (o.count !== undefined) {
            <span
              class="font-semibold"
              [class]="o.value === selected() ? 'text-muted-on-navy' : 'text-muted'"
              >{{ o.count }}</span
            >
          }
        </button>
      }
    </div>
  `,
})
export class ChipGroup {
  readonly label = input.required<string>();
  readonly options = input.required<readonly ChipOption[]>();
  readonly selected = model<OptionValue>(null);

  protected readonly chipClass = chip;
}
