import { NgTemplateOutlet } from '@angular/common';
import { Component, input } from '@angular/core';

import { Card } from './card';

/**
 * Figures as label–value rows in a card: one column on phones, two from small
 * screens. Draws nothing without figures, so an empty card never shows.
 */
@Component({
  selector: 'app-figure-list',
  imports: [Card, NgTemplateOutlet],
  host: { class: 'block empty:hidden' },
  template: `
    @if (figures().length > 0) {
      @if (bare()) {
        <ng-container [ngTemplateOutlet]="list" />
      } @else {
        <app-card [heading]="heading()"><ng-container [ngTemplateOutlet]="list" /></app-card>
      }
      <ng-template #list>
        <dl class="grid grid-cols-1 gap-x-8" [class.sm:grid-cols-2]="!bare()">
          @for (f of figures(); track f.label) {
            <div
              class="flex items-baseline justify-between gap-4 border-b border-hairline"
              [class]="bare() ? 'py-1.5 last:border-b-0' : 'py-2.5'"
            >
              <dt class="text-sm text-muted">{{ f.label }}</dt>
              <dd class="text-right text-[15px] font-bold tabular-nums">{{ f.value }}</dd>
            </div>
          }
        </dl>
      </ng-template>
    }
  `,
})
export class FigureList {
  readonly figures = input.required<readonly { label: string; value: string }[]>();
  readonly heading = input<string>();
  /** In one column and without a card of its own, for one that is in another already. */
  readonly bare = input(false);
}
