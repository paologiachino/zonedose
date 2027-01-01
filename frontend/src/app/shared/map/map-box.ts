import { NgTemplateOutlet } from '@angular/common';
import { Component, input, model } from '@angular/core';

import { FigureRow } from '../ui/figure-row';

/** A box over the map, that its title closes to leave the map free. */
@Component({
  selector: 'app-map-box',
  host: {
    class:
      'pointer-events-auto flex min-h-0 flex-col rounded-2xl border border-hairline bg-white shadow-raised',
  },
  template: `
    <div class="flex shrink-0 items-center">
      @if (main()) {
        <h1 class="min-w-0 flex-1" [class]="title">
          <ng-container [ngTemplateOutlet]="toggle" />
        </h1>
      } @else {
        <h2 class="min-w-0 flex-1" [class]="title">
          <ng-container [ngTemplateOutlet]="toggle" />
        </h2>
      }
      <!-- Beside the title, in sight also when the box is closed -->
      <ng-content select="[action]" />
    </div>
    <ng-template #toggle>
      <button
        type="button"
        class="flex w-full cursor-pointer items-center justify-between gap-2 rounded-2xl px-4 py-3 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-navy"
        [attr.aria-expanded]="open()"
        (click)="open.set(!open())"
      >
        <span class="transition-opacity" [class.opacity-50]="dimmed()">
          @if (figures(); as f) {
            <app-figure-row [figures]="f" />
          } @else {
            {{ heading() }}
          }
        </span>
        <svg
          aria-hidden="true"
          viewBox="0 0 16 16"
          class="h-3.5 w-3.5 shrink-0"
          [class.rotate-180]="open()"
          fill="none"
        >
          <path d="m3 6 5 5 5-5" stroke="currentColor" stroke-width="2" />
        </svg>
      </button>
    </ng-template>
    <!-- Hidden and not taken away: what is written or drawn in it stays -->
    <div class="min-h-0 overflow-y-auto px-4 pb-4" [class.hidden]="!open()">
      <div class="transition-opacity" [class.opacity-50]="dimmed()"><ng-content /></div>
    </div>
    <!-- In sight also when the rest scrolls -->
    <div class="shrink-0" [class.hidden]="!open()"><ng-content select="[foot]" /></div>
  `,
  imports: [FigureRow, NgTemplateOutlet],
})
export class MapBox {
  readonly heading = input.required<string>();
  /** In the place of the heading, where there are some. */
  readonly figures = input<readonly { label: string; value: string }[] | null>(null);
  /** The title is the one of the page. */
  readonly main = input(false);
  readonly open = model(true);
  /** What is in it is of before the last change; the map does not show through. */
  readonly dimmed = input(false);

  protected readonly title = 'font-bold tabular-nums';
}
