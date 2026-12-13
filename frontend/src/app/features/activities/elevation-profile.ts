import { Component, computed, input, output, signal, viewChild } from '@angular/core';

import { Chart } from '../../shared/charts/chart';
import { GarminTrack } from '../garmin/garmin.service';
import {
  elevationOption,
  elevationProfile,
  indexFromAxis,
  rangeFromAxis,
  selectionStats,
  TrackRange,
} from './elevation';
import { formatDistance, formatDuration, formatNumber } from './format';

/** The brush that selects along the distance (or time) axis. */
const SELECT_ALONG_X = {
  type: 'takeGlobalCursor',
  key: 'brush',
  brushOption: { brushType: 'lineX', brushMode: 'single' },
};

/** Hands the pointer back to the page: dragging no longer selects. */
const STOP_SELECTING = {
  type: 'takeGlobalCursor',
  key: 'brush',
  brushOption: { brushType: false },
};

/** What ECharts sends: the brushed band, and the axis value under the pointer. */
interface BrushEnd {
  areas?: { coordRange?: [number, number] }[];
}
interface AxisPointer {
  axesInfo?: { value?: number }[];
}

/**
 * The elevation profile of a track. Dragging across it selects a stretch,
 * which stays shaded; the stretch and the point under the pointer go out as
 * full-track indexes, for the map.
 */
@Component({
  selector: 'app-elevation-profile',
  imports: [Chart],
  template: `
    @if (profile(); as p) {
      <figure class="rounded-md border border-slate-200 bg-white p-3">
        <figcaption class="mb-1 flex items-baseline justify-between gap-2 text-sm">
          <span class="font-medium">Profilo altimetrico</span>
          @if (!selectable()) {
            <!-- Only to look at: nothing to explain or turn on -->
          } @else if (coarse) {
            <button
              type="button"
              class="rounded border border-slate-300 px-2 py-0.5 text-xs"
              [attr.aria-pressed]="selecting()"
              (click)="toggleSelecting()"
            >
              Seleziona tratto
            </button>
          } @else {
            <span class="text-xs text-slate-500">Trascina sul grafico per scegliere un tratto</span>
          }
        </figcaption>
        <app-chart
          #chart
          [option]="option()"
          [label]="label()"
          height="12rem"
          [group]="group()"
          [events]="['brushEnd', 'updateAxisPointer', 'globalout']"
          (chartEvent)="onChartEvent($event)"
          (ready)="onReady()"
        />
        @if (stats(); as s) {
          <div class="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <span><span class="text-slate-500">Distanza</span> {{ distance(s.distance_m) }}</span>
            <span><span class="text-slate-500">Tempo</span> {{ duration(s.seconds) }}</span>
            <span><span class="text-slate-500">D+</span> {{ number(s.gain_m, 'm') }}</span>
            <span><span class="text-slate-500">D−</span> {{ number(s.loss_m, 'm') }}</span>
            <button
              type="button"
              class="ml-auto rounded border border-slate-300 px-2 py-0.5 text-xs"
              (click)="clear()"
            >
              Cancella selezione
            </button>
          </div>
        }
      </figure>
    }
  `,
})
export class ElevationProfileView {
  readonly track = input.required<GarminTrack>();
  /** Charts of the same group move their pointers together. */
  readonly group = input<string | null>(null);
  /** Whether a stretch can be selected; false where there is nothing to do with one. */
  readonly selectable = input(true);
  readonly selection = output<TrackRange | null>();
  readonly hover = output<number | null>();

  /** Touch screens: a drag would fight page scrolling, so selecting is turned on by a button. */
  protected readonly coarse = globalThis.matchMedia?.('(pointer: coarse)').matches ?? false;

  protected readonly distance = formatDistance;
  protected readonly duration = formatDuration;
  protected readonly number = formatNumber;

  protected readonly profile = computed(() => elevationProfile(this.track()));
  protected readonly option = computed(() => {
    const p = this.profile();
    return p ? elevationOption(p) : {};
  });
  protected readonly label = computed(() => {
    const present = (this.profile()?.altitude ?? []).filter((a): a is number => a !== null);
    if (present.length === 0) {
      return 'Profilo altimetrico';
    }
    const low = formatNumber(Math.min(...present));
    const high = formatNumber(Math.max(...present));
    return `Profilo altimetrico, quota da ${low} a ${high} m`;
  });

  private readonly range = signal<TrackRange | null>(null);
  protected readonly selecting = signal(false);
  protected readonly stats = computed(() => {
    const r = this.range();
    return r ? selectionStats(this.track(), r) : null;
  });

  private readonly chart = viewChild<Chart>('chart');

  protected onReady(): void {
    if (this.selectable() && !this.coarse) {
      this.startSelecting();
    }
  }

  /** Touch screens: on to select a stretch, off again so a swipe scrolls the page. */
  protected toggleSelecting(): void {
    if (this.selecting()) {
      this.chart()?.dispatch(STOP_SELECTING);
      this.selecting.set(false);
    } else {
      this.startSelecting();
    }
  }

  protected startSelecting(): void {
    this.chart()?.dispatch(SELECT_ALONG_X);
    this.selecting.set(true);
  }

  protected onChartEvent(event: { type: string; params: unknown }): void {
    const profile = this.profile();
    if (!profile) {
      return;
    }
    if (event.type === 'brushEnd') {
      const band = (event.params as BrushEnd).areas?.[0]?.coordRange;
      this.select(band ? rangeFromAxis(profile, band[0], band[1]) : null);
    } else if (event.type === 'updateAxisPointer') {
      const x = (event.params as AxisPointer).axesInfo?.[0]?.value;
      this.emitHover(x === undefined ? null : indexFromAxis(profile, x));
    } else if (event.type === 'globalout') {
      this.emitHover(null);
    }
  }

  protected clear(): void {
    this.chart()?.dispatch({ type: 'brush', areas: [] });
    this.select(null);
  }

  private lastHover: number | null = null;

  /** Once per point: the pointer fires on every move, the map needs only changes. */
  private emitHover(index: number | null): void {
    if (index !== this.lastHover) {
      this.lastHover = index;
      this.hover.emit(index);
    }
  }

  private select(range: TrackRange | null): void {
    this.range.set(range);
    this.selection.emit(range);
  }
}
