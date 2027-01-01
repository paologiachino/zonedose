import { Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { button } from '../../shared/ui/ui-classes';
import type { TourKind } from './planner/similar';
import { RoutesService } from './routes.service';

/** "Pianifica tour simile": opens the planner with a tour already there, where one can be drawn. */
@Component({
  selector: 'app-plan-similar',
  imports: [RouterLink],
  template: `
    @if (canDraw()) {
      <a routerLink="/routes/new" [queryParams]="query()" [class]="look()">Pianifica tour simile</a>
    }
  `,
})
export class PlanSimilar {
  readonly kind = input.required<TourKind>();
  readonly tourId = input.required<number>();
  /** On the navy band of an activity. */
  readonly onNavy = input(false);

  protected readonly query = computed(() => ({ [this.kind()]: this.tourId() }));
  protected readonly look = computed(() => button(this.onNavy() ? 'on-navy' : 'secondary'));
  /** Without an answer there is no button, as for "Pianifica" among the routes. */
  protected readonly canDraw = signal(false);

  constructor() {
    inject(RoutesService)
      .planner()
      .then((can) => this.canDraw.set(can))
      .catch((error: unknown) => console.error('The planner did not answer', error));
  }
}
