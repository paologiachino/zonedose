import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';

/**
 * One dashboard card: label with a badge on the right (`[badge]` slot), the
 * big value with its unit, a small chart (default slot) and one detail line.
 * The whole card opens its page: the link of the title covers it.
 */
@Component({
  selector: 'app-metric-card',
  imports: [RouterLink],
  host: { class: 'block' },
  template: `
    <article
      class="relative flex h-full flex-col rounded-2xl bg-white p-4 shadow-sm ring-1 ring-navy/5 hover:ring-navy/25"
    >
      <div class="flex items-center justify-between gap-2 text-xs text-navy/70">
        <h2 class="font-medium">
          <a
            [routerLink]="link()"
            class="after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-coral"
            >{{ label() }}</a
          >
        </h2>
        <ng-content select="[badge]" />
      </div>
      <p class="mt-2 font-display text-3xl text-navy">
        {{ value() }}
        @if (unit()) {
          <span class="ml-1 font-sans text-sm text-navy/60">{{ unit() }}</span>
        }
      </p>
      <div class="mt-2 min-h-8"><ng-content /></div>
      <p class="mt-2 text-xs text-navy/70">{{ detail() }}</p>
    </article>
  `,
})
export class MetricCard {
  readonly label = input.required<string>();
  readonly value = input.required<string>();
  readonly unit = input<string | null>(null);
  readonly detail = input('');
  /** The page the card opens. */
  readonly link = input.required<string[]>();
}
