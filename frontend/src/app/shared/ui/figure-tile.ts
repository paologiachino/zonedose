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
    <!-- One line: a line break would put spaces around the value -->
    <!-- prettier-ignore -->
    <p data-part="value" class="mt-0.5 text-3xl font-bold tracking-tight sm:text-[34px]" [class]="tones().value">{{ value() }}@if (unit(); as u) {<span class="text-[15px] font-semibold tracking-normal" [class]="tones().soft">&nbsp;{{ u }}</span>}</p>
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

  protected readonly tones = computed(() =>
    this.tone() === 'dark'
      ? {
          tile: 'block rounded-2xl bg-navy-raised p-4 sm:p-5',
          label: 'text-muted-on-navy',
          value: 'text-white',
          soft: 'text-muted-on-navy',
        }
      : {
          tile: 'block rounded-2xl bg-white p-4 shadow-raised sm:p-5',
          label: 'text-navy',
          value: 'text-navy',
          soft: 'text-muted',
        },
  );
}
