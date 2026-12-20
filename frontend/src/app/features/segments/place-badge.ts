import { Component, computed, input } from '@angular/core';

const MEDALS = ['gold', 'silver', 'bronze'] as const;

/** The colours of a place: the first coral with navy text, every other pearl. */
export function placeClasses(rank: number): string {
  return rank === 1 ? 'bg-coral text-navy' : 'bg-pearl text-navy';
}

/** The place of a pass on its segment as a round badge: the first coral, a ribbon for the first three. */
@Component({
  selector: 'app-place-badge',
  host: { class: 'relative inline-flex shrink-0' },
  template: `
    @if (medal(); as m) {
      <!-- The ribbon, behind the medal -->
      <svg
        [attr.data-medal]="m"
        aria-hidden="true"
        viewBox="0 0 40 20"
        class="absolute top-6 left-0 w-10 fill-coral"
      >
        <path d="M10 0 6 20l7-4 5 4 2-12z" />
        <path d="M30 0l4 20-7-4-5 4-2-12z" />
      </svg>
    }
    <span
      class="relative flex size-10 items-center justify-center rounded-full border-2 border-white text-sm font-bold tabular-nums {{
        colours()
      }}"
    >
      <span aria-hidden="true">{{ rank() }}º</span>
      <span class="sr-only">posto {{ rank() }} di {{ of() }}</span>
    </span>
  `,
})
export class PlaceBadge {
  readonly rank = input.required<number>();
  /** How many passes the segment has. */
  readonly of = input.required<number>();

  protected readonly medal = computed(() => MEDALS[this.rank() - 1] ?? null);
  protected readonly colours = computed(() => placeClasses(this.rank()));
}
