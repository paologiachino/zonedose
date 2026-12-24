import { Component, computed, model } from '@angular/core';

import { ChipGroup, ChipOption, OptionValue } from '../../shared/ui/chip-group';
import { ROUTE_SPORT_LABELS, ROUTE_SPORTS, ROUTE_TYPES } from './routes.format';
import type { RouteSport } from './routes.service';

/** The sport of a route and, if the person wants to say it, which kind: a road bike, a gravel one. */
@Component({
  selector: 'app-route-sport',
  imports: [ChipGroup],
  host: { class: 'flex min-w-0 flex-col gap-4' },
  template: `
    <div class="flex min-w-0 flex-col gap-1.5">
      <p class="text-[13px] font-bold">Sport</p>
      <app-chip-group
        label="Sport"
        [options]="sports"
        [selected]="sport()"
        (selectedChange)="chooseSport($event)"
      />
    </div>
    @if (types().length > 0) {
      <div class="flex min-w-0 flex-col gap-1.5">
        <p class="text-[13px] font-bold">
          Tipo <span class="font-normal text-muted">(facoltativo)</span>
        </p>
        <app-chip-group
          label="Tipo"
          [options]="types()"
          [selected]="type()"
          (selectedChange)="chooseType($event)"
        />
      </div>
    }
  `,
})
export class RouteSportFields {
  readonly sport = model<RouteSport | null>(null);
  /** Null when not said. */
  readonly type = model<string | null>(null);

  protected readonly sports: readonly ChipOption[] = ROUTE_SPORTS.map((value) => ({
    value,
    label: ROUTE_SPORT_LABELS[value],
  }));
  protected readonly types = computed<readonly ChipOption[]>(() => {
    const sport = this.sport();
    const types = sport ? ROUTE_TYPES[sport] : [];
    return types.length > 0 ? [{ value: null, label: 'Non indicato' }, ...types] : [];
  });

  protected chooseSport(value: OptionValue): void {
    this.sport.set(value as RouteSport);
    // Those of another sport
    this.type.set(null);
  }

  protected chooseType(value: OptionValue): void {
    this.type.set(value as string | null);
  }
}
