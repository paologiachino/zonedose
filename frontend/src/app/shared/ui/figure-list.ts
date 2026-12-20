import { Component, input } from '@angular/core';

import { Card } from './card';

/**
 * Figures as label–value rows in a card: one column on phones, two from small
 * screens. Draws nothing without figures, so an empty card never shows.
 */
@Component({
  selector: 'app-figure-list',
  imports: [Card],
  host: { class: 'block empty:hidden' },
  template: `
    @if (figures().length > 0) {
      <app-card [heading]="heading()">
        <dl class="grid grid-cols-1 gap-x-8 sm:grid-cols-2">
          @for (f of figures(); track f.label) {
            <div class="flex items-baseline justify-between gap-4 border-b border-hairline py-2.5">
              <dt class="text-sm text-muted">{{ f.label }}</dt>
              <dd class="text-right text-[15px] font-bold tabular-nums">{{ f.value }}</dd>
            </div>
          }
        </dl>
      </app-card>
    }
  `,
})
export class FigureList {
  readonly figures = input.required<readonly { label: string; value: string }[]>();
  readonly heading = input<string>();
}
