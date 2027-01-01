import { Component, input } from '@angular/core';

/** A raised white card on paper, with an optional title. */
@Component({
  selector: 'app-card',
  host: { class: 'block rounded-2xl border border-hairline bg-white p-5 shadow-raised sm:p-6' },
  template: `
    @if (heading(); as h) {
      <h3 class="mb-3 text-lg font-bold">{{ h }}</h3>
    }
    <ng-content />
  `,
})
export class Card {
  readonly heading = input<string>();
}
