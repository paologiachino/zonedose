import { Component, computed, input, output, signal } from '@angular/core';

import { button, chip } from '../../shared/ui/ui-classes';
import type { ProfileMark, TrackRange } from './elevation';
import type { Axis, Series } from './format';
import { LineChart } from './line-chart';

/** What the charts along a track draw. */
export interface TrackChartsData {
  axis: Axis;
  series: Series[];
  indexes: number[];
  xRange: { min: number; max: number };
}

/** How the person left the charts, kept in this browser for the next activity. */
interface View {
  single: boolean;
  /** The chart shown alone. */
  key: Series['key'] | null;
}

const VIEW_KEY = 'zonedose.track-charts';

/** The height of a chart in the grid. */
const GRID_HEIGHT = '10rem';
/** Alone: what two rows of the grid take on a computer, never more than the screen of a phone. */
const SINGLE_HEIGHT = 'min(24rem, 60vh)';

/**
 * The measures along a track: all at once in a grid, or one at a time in the
 * same space, with buttons to go from one to another.
 */
@Component({
  selector: 'app-track-charts',
  imports: [LineChart],
  template: `
    <div class="flex flex-col gap-3">
      @if (charts().series.length > 1) {
        <div class="flex flex-wrap items-center justify-between gap-2">
          @if (single()) {
            <div class="flex flex-wrap items-center gap-2" role="group" aria-label="Grafico">
              @for (s of charts().series; track s.key) {
                <button
                  type="button"
                  [class]="chipClass(s.key === chosen().key)"
                  [attr.aria-pressed]="s.key === chosen().key"
                  (click)="change({ key: s.key })"
                >
                  {{ s.label }}
                </button>
              }
            </div>
          }
          <div class="ml-auto flex items-center gap-2">
            @if (single()) {
              <button
                type="button"
                aria-label="Grafico precedente"
                [class]="arrowClasses"
                (click)="step(-1)"
              >
                <svg aria-hidden="true" viewBox="0 0 16 16" class="h-4 w-4" fill="none">
                  <path d="M10 3 5 8l5 5" stroke="currentColor" stroke-width="1.8" />
                </svg>
              </button>
              <button
                type="button"
                aria-label="Grafico successivo"
                [class]="arrowClasses"
                (click)="step(1)"
              >
                <svg aria-hidden="true" viewBox="0 0 16 16" class="h-4 w-4" fill="none">
                  <path d="m6 3 5 5-5 5" stroke="currentColor" stroke-width="1.8" />
                </svg>
              </button>
            }
            <button type="button" [class]="secondaryButton" (click)="change({ single: !single() })">
              <!-- The view it goes to -->
              <svg aria-hidden="true" viewBox="0 0 16 16" class="h-4 w-4" fill="currentColor">
                @if (single()) {
                  <path d="M1 1h6v6H1zM9 1h6v6H9zM1 9h6v6H1zM9 9h6v6H9z" />
                } @else {
                  <path d="M1 2h14v12H1zM3 4v8h10V4z" fill-rule="evenodd" />
                }
              </svg>
              {{ single() ? 'Tutti i grafici' : 'Grafico singolo' }}
            </button>
          </div>
        </div>
      }
      <div class="grid gap-3" [class.sm:grid-cols-2]="!single()">
        @for (s of shown(); track s.key; let first = $first) {
          <!-- One chart is told where the pointer is: the others of the group follow it -->
          <app-line-chart
            [axis]="charts().axis"
            [series]="s"
            [group]="group()"
            [indexes]="charts().indexes"
            [selection]="selection()"
            [xRange]="charts().xRange"
            [marks]="marks()"
            [warmupEnd]="warmupEnd()"
            [height]="single() ? singleHeight : gridHeight"
            [pointer]="first ? pointer() : null"
            (hover)="hover.emit($event)"
          />
        }
      </div>
    </div>
  `,
})
export class TrackCharts {
  readonly charts = input.required<TrackChartsData>();
  readonly group = input<string | null>(null);
  readonly selection = input<TrackRange | null>(null);
  /** Where the laps begin. */
  readonly marks = input<readonly ProfileMark[]>([]);
  /** The point where the warm-up ends, as a full-track index. */
  readonly warmupEnd = input<number | null>(null);
  /** A point of the track pointed at on the map, as a full-track index. */
  readonly pointer = input<number | null>(null);
  readonly hover = output<number | null>();

  protected readonly gridHeight = GRID_HEIGHT;
  protected readonly singleHeight = SINGLE_HEIGHT;
  protected readonly arrowClasses =
    'flex h-8 w-8 items-center justify-center rounded-full border border-line bg-white text-navy hover:bg-pearl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-navy';
  protected readonly chipClass = chip;
  protected readonly secondaryButton = button('secondary');

  private readonly view = signal<View>(readView());
  /** With one measure there is nothing to switch. */
  protected readonly single = computed(() => this.view().single && this.charts().series.length > 1);
  /** The chart shown alone: the first one where this activity lacks the one last chosen. */
  protected readonly chosen = computed(() => {
    const { series } = this.charts();
    return series.find((s) => s.key === this.view().key) ?? series[0];
  });
  protected readonly shown = computed(() =>
    this.single() ? [this.chosen()] : this.charts().series,
  );

  protected change(view: Partial<View>): void {
    this.view.update((last) => ({ ...last, ...view }));
    writeView(this.view());
  }

  /** The next chart or the previous one; after the last comes the first. */
  protected step(by: 1 | -1): void {
    const { series } = this.charts();
    const at = series.indexOf(this.chosen());
    this.change({ key: series[(at + by + series.length) % series.length].key });
  }
}

// localStorage can be unavailable (private mode, blocked storage): the view is
// then the grid again at the next activity.
function readView(): View {
  try {
    const view = JSON.parse(globalThis.localStorage?.getItem(VIEW_KEY) ?? 'null') as View | null;
    return { single: view?.single === true, key: view?.key ?? null };
  } catch {
    return { single: false, key: null };
  }
}

function writeView(view: View): void {
  try {
    globalThis.localStorage?.setItem(VIEW_KEY, JSON.stringify(view));
  } catch {
    // see readView
  }
}
