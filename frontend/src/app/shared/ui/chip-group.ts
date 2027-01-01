import { Component, input, model } from '@angular/core';

import type { Sport } from '../../features/garmin/garmin.service';
import type { RouteSport } from '../../features/routes/routes.service';
import type { SegmentTerrain } from '../../features/segments/segments.format';
import { TerrainIcon } from '../../features/segments/terrain-icon';
import { SportIcon } from './sport-icon';
import { chip } from './ui-classes';

/** A choice's value; `null` is a real choice, such as "Tutti". */
export type OptionValue = string | number | null;

export interface ChipOption {
  value: OptionValue;
  label: string;
  /** Shown after the label, e.g. how many activities a sport has. */
  count?: number;
  /** The sport it stands for, and which type of it, for the icon before the label. */
  sport?: Sport | RouteSport;
  type?: string;
  /** What segments it stands for, for the icon before the label. */
  terrain?: SegmentTerrain;
}

/**
 * A row of filter chips on paper, one chosen. On phones the row scrolls
 * sideways instead of wrapping; the page itself never does.
 */
@Component({
  selector: 'app-chip-group',
  imports: [SportIcon, TerrainIcon],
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
          class="inline-flex items-center gap-1.5"
          [class]="chipClass(o.value === selected())"
          [attr.aria-pressed]="o.value === selected()"
          (click)="selected.set(o.value)"
        >
          @if (o.sport; as sport) {
            <app-sport-icon class="h-5 w-5" [sport]="sport" [type]="o.type ?? null" />
          }
          @if (o.terrain; as terrain) {
            <app-terrain-icon class="h-4 w-4" [terrain]="terrain" />
          }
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
