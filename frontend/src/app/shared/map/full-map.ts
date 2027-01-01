import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  computed,
  contentChild,
  DestroyRef,
  ElementRef,
  inject,
  input,
  signal,
  TemplateRef,
  viewChild,
} from '@angular/core';

import { ChipGroup } from '../ui/chip-group';
import { FigureRow } from '../ui/figure-row';
import { FullMapView } from './full-map-view';
import { MapBox } from './map-box';

/** What covers a map at its edges, in pixels. */
export interface Margins {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** A chart to choose, by its key. */
export interface FullMapChart {
  value: string;
  label: string;
}

const DETAILS = 'details';

/**
 * A map as large as the window, as the one a route is planned on: from a tablet up one box at the
 * left with the details and one at the bottom with a chart at a time, over the map; on a phone one
 * panel under it. The map is the content; the rest comes as templates: `#details`, `#chart` (it
 * gets the key of the chart to draw) and `#touched`, for what was touched on the map.
 */
@Component({
  selector: 'app-full-map',
  imports: [ChipGroup, FigureRow, MapBox, NgTemplateOutlet],
  host: { class: 'block' },
  template: `
    <!-- --credits: the room of the credits of the map, and of the logo that some styles want, which
         nothing may cover -->
    <main
      #frame
      class="relative isolate flex h-[calc(100dvh-4.25rem-1px)] flex-col overflow-hidden [--credits:2rem] has-[img[alt=Maptoolkit]]:[--credits:4.5rem] md:h-[calc(100dvh-3.5rem-1px)]"
    >
      <div class="min-h-0 flex-1 md:absolute md:inset-0"><ng-content /></div>
      @if (wide()) {
        <div
          #left
          class="pointer-events-none absolute top-0 bottom-(--credits) left-0 flex w-90 flex-col px-3 pt-3"
        >
          <app-map-box [heading]="heading()" [main]="true">
            <ng-container action [ngTemplateOutlet]="close" />
            <ng-container [ngTemplateOutlet]="details()" />
          </app-map-box>
        </div>
        <div
          #bottom
          class="pointer-events-none absolute right-3 bottom-(--credits) left-90 flex max-h-[calc(100%-var(--credits)-7rem)] flex-col gap-2 overflow-y-auto"
        >
          <ng-container [ngTemplateOutlet]="touched()" />
          @if (shown(); as key) {
            <app-map-box class="shrink-0" heading="Grafici" [(open)]="open">
              <app-chip-group
                action
                class="py-2 pr-3"
                label="Grafico"
                [options]="charts()"
                [selected]="key"
                (selectedChange)="choose($any($event))"
              />
              <ng-container
                [ngTemplateOutlet]="chart()"
                [ngTemplateOutletContext]="{ $implicit: key }"
              />
            </app-map-box>
          }
        </div>
      } @else {
        <h1 class="sr-only">{{ heading() }}</h1>
        <div class="flex max-h-[50%] shrink-0 flex-col gap-2 overflow-y-auto p-2 empty:hidden">
          <ng-container [ngTemplateOutlet]="touched()" />
        </div>
        <section
          [attr.aria-label]="heading()"
          class="shrink-0 border-t border-line bg-white shadow-raised"
        >
          <div class="flex items-center gap-1 pr-2 pl-3.5">
            <button
              type="button"
              class="flex min-h-14 min-w-0 flex-1 cursor-pointer items-center gap-2 text-left text-sm font-bold focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-navy"
              aria-controls="full-map-panel"
              [attr.aria-expanded]="raised()"
              (click)="raised.set(!raised())"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 16 16"
                class="h-3.5 w-3.5 shrink-0"
                [class.rotate-180]="!raised()"
                fill="none"
              >
                <path d="m3 6 5 5 5-5" stroke="currentColor" stroke-width="2" />
              </svg>
              <app-figure-row [figures]="figures()" />
            </button>
            <ng-container [ngTemplateOutlet]="close" />
          </div>
          <div id="full-map-panel" [hidden]="!raised()">
            <app-chip-group
              class="px-3.5 pb-2"
              label="Parti del pannello"
              [options]="tabs()"
              [selected]="tab()"
              (selectedChange)="tab.set($any($event))"
            />
            <!-- Of one height, or the map would change with every tab -->
            <div class="h-[36dvh] overflow-y-auto px-3.5 pb-4">
              <div [hidden]="tab() !== '${DETAILS}'">
                <ng-container [ngTemplateOutlet]="details()" />
              </div>
              @if (raised() && tab() !== '${DETAILS}') {
                <ng-container
                  [ngTemplateOutlet]="chart()"
                  [ngTemplateOutletContext]="{ $implicit: tab() }"
                />
              }
            </div>
          </div>
        </section>
      }
      <ng-template #close>
        <button
          type="button"
          aria-label="Chiudi la mappa a schermo intero"
          title="Chiudi"
          class="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-2xl hover:bg-pearl focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-navy"
          (click)="view.toggle()"
        >
          <svg aria-hidden="true" viewBox="0 0 16 16" class="h-4 w-4" fill="none">
            <path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" stroke-width="1.8" />
          </svg>
        </button>
      </ng-template>
    </main>
  `,
})
export class FullMap {
  readonly heading = input.required<string>();
  /** The few figures always in sight on a phone. */
  readonly figures = input<readonly { label: string; value: string }[]>([]);
  readonly charts = input<readonly FullMapChart[]>([]);

  protected readonly view = inject(FullMapView);
  protected readonly details = contentChild.required<TemplateRef<unknown>>('details');
  protected readonly chart = contentChild.required<TemplateRef<unknown>>('chart');
  protected readonly touched = contentChild.required<TemplateRef<unknown>>('touched');

  /** From a tablet up the boxes are over the map: the same width as Tailwind's md. */
  protected readonly wide = signal(false);
  private readonly chosen = signal<string | null>(null);
  /** The first chart, where there is not the one chosen. */
  protected readonly shown = computed(() => {
    const keys = this.charts().map((c) => c.value);
    const chosen = this.chosen();
    return chosen !== null && keys.includes(chosen) ? chosen : keys[0];
  });
  protected readonly open = signal(true);
  /** The panel of a phone: down at first, to leave the map free. */
  protected readonly raised = signal(false);
  protected readonly tab = signal<string>(DETAILS);
  protected readonly tabs = computed(() => [
    { value: DETAILS, label: 'Dettagli' },
    ...this.charts(),
  ]);

  private readonly frame = viewChild.required<ElementRef<HTMLElement>>('frame');
  private readonly left = viewChild<ElementRef<HTMLElement>>('left');
  private readonly bottom = viewChild<ElementRef<HTMLElement>>('bottom');

  constructor() {
    const query = globalThis.matchMedia?.('(min-width: 48rem)');
    if (query) {
      const follow = () => this.wide.set(query.matches);
      follow();
      query.addEventListener('change', follow);
      inject(DestroyRef).onDestroy(() => query.removeEventListener('change', follow));
    }
  }

  protected choose(key: string): void {
    this.chosen.set(key);
    this.open.set(true);
  }

  /** What the boxes cover of the map now. */
  covered(): Margins {
    const [frame, left, bottom] = [this.frame(), this.left(), this.bottom()].map((box) =>
      box?.nativeElement.getBoundingClientRect(),
    );
    if (!frame || !left || !bottom) {
      return { top: 0, right: 0, bottom: 0, left: 0 };
    }
    return {
      top: 0,
      right: 0,
      bottom: Math.max(0, frame.bottom - bottom.top),
      left: Math.max(0, left.right - frame.left),
    };
  }
}
