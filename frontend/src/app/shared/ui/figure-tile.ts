import { Component, computed, input } from '@angular/core';

/**
 * One figure: its label, the value with an optional unit, an optional detail
 * line. White and raised on paper, navy-raised inside a navy band.
 */
@Component({
  selector: 'app-figure-tile',
  host: { '[class]': 'tones().tile' },
  template: `
    <p data-part="label" class="text-[15px] font-bold" [class]="tones().label">{{ label() }}</p>
    <!-- One line: a line break would put spaces around the value. The number never breaks;
         the unit, after an ordinary space, may move under it when the tile is narrow.
         A number longer than "7h 30m" ("123h 45m") shrinks to the tile's width (19cqw)
         instead of spilling out; shorter ones keep their size. -->
    <!-- prettier-ignore -->
    <p data-part="value" class="mt-0.5 text-3xl font-bold tracking-tight sm:text-[34px]" [class]="tones().value"><span data-part="number" class="whitespace-nowrap" [class.text-[length:min(1em,19cqw)]]="long()">{{ value() }}</span>@if (unit(); as u) {<span data-part="unit" class="text-[15px] font-semibold tracking-normal" [class]="tones().soft"> {{ u }}</span>}</p>
    @if (detail(); as d) {
      <p class="text-[13px] font-medium" [class]="tones().soft">{{ d }}</p>
    }
  `,
})
export class FigureTile {
  readonly label = input.required<string>();
  readonly value = input.required<string>();
  readonly unit = input<string>();
  readonly detail = input<string>();
  readonly tone = input<'light' | 'dark'>('light');

  protected readonly long = computed(() => this.value().length > 6);

  protected readonly tones = computed(() =>
    this.tone() === 'dark'
      ? {
          tile: 'block @container rounded-2xl bg-navy-raised p-4 sm:p-5',
          label: 'text-muted-on-navy',
          value: 'text-white',
          soft: 'text-muted-on-navy',
        }
      : {
          tile: 'block @container rounded-2xl bg-white p-4 shadow-raised sm:p-5',
          label: 'text-navy',
          value: 'text-navy',
          soft: 'text-muted',
        },
  );
}
