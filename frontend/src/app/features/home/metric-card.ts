import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';

/**
 * One recovery card on the navy band: a badge (`[badge]` slot) on its own
 * line, a coral dot and the label, the big value with its unit, one detail
 * line and a small chart (default slot) at the bottom.
 * The whole card opens its page: the link of the title covers it.
 */
@Component({
  selector: 'app-metric-card',
  imports: [RouterLink],
  host: { class: 'block' },
  template: `
    <article
      class="relative flex h-full min-h-44 flex-col gap-1.5 rounded-2xl bg-navy-raised p-4 text-white sm:p-5 shadow-[inset_0_1px_0_rgb(255_255_255/6%)] hover:ring-1 hover:ring-white/20"
    >
      <div class="flex min-h-5 items-start"><ng-content select="[badge]" /></div>
      <h3 class="flex min-w-0 items-center gap-2 text-[15px] font-bold">
        <span class="h-2.5 w-2.5 shrink-0 rounded-full bg-coral" aria-hidden="true"></span>
        <a
          [routerLink]="link()"
          class="after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-white"
          >{{ label() }}</a
        >
      </h3>
      <p class="flex flex-wrap items-baseline gap-x-1.5">
        <span class="text-4xl font-bold tracking-tight">{{ value() }}</span>
        @if (unit()) {
          <span class="text-[15px] font-semibold text-muted-on-navy">{{ unit() }}</span>
        }
      </p>
      <p class="text-[13px] font-medium text-muted-on-navy">{{ detail() }}</p>
      <div class="mt-auto pt-1"><ng-content /></div>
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
