import {
  Component,
  computed,
  effect,
  ElementRef,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';

import { Chart } from '../../shared/charts/chart';
import { FigureRow } from '../../shared/ui/figure-row';
import { button, chip } from '../../shared/ui/ui-classes';
import { GarminTrack } from '../garmin/garmin.service';
import {
  Band,
  dragBand,
  elevationOption,
  ElevationProfile,
  elevationProfile,
  Grip,
  ProfileMark,
  indexFromAxis,
  PROFILE_GRID,
  rangeFromAxis,
  selectionStats,
  TrackRange,
} from './elevation';
import { formatDistance, formatDuration, formatNumber } from './format';
import { SLOPES } from './slope';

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

/** At least this much of the middle moves the band, also when the band is narrower. */
const MOVE_PX = 24;
/** How wide the grip of each end is, and how much of it lies inside a wide band. */
const END_PX = 20;
const END_INSIDE_PX = 8;

/**
 * The grips, placed in the band by CSS alone, so they follow the page's size.
 * The middle goes from 8 px inside one end to 8 px inside the other, but never
 * below MOVE_PX; the ends lie beside it, mostly outside the band.
 */
const MIDDLE = `min(${END_INSIDE_PX}px, 50% - ${MOVE_PX / 2}px)`;
const BESIDE = `max(100% - ${END_INSIDE_PX}px, 50% + ${MOVE_PX / 2}px)`;
const GRIPS: { grip: Grip; cursor: string; left?: string; right?: string; width?: string }[] = [
  { grip: 'move', cursor: 'cursor-move', left: MIDDLE, right: MIDDLE },
  { grip: 'start', cursor: 'cursor-ew-resize', right: BESIDE, width: `${END_PX}px` },
  { grip: 'end', cursor: 'cursor-ew-resize', left: BESIDE, width: `${END_PX}px` },
];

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
  imports: [Chart, FigureRow],
  template: `
    @if (profile(); as p) {
      <figure
        [class]="
          bare() ? '' : 'rounded-2xl border border-hairline bg-white p-4 shadow-raised sm:p-5'
        "
      >
        <figcaption
          [class.sr-only]="bare() && !(selectable() && coarse)"
          class="mb-1 flex items-baseline justify-between gap-2 text-sm"
        >
          <span class="font-bold">Profilo altimetrico</span>
          @if (!selectable()) {
            <!-- Only to look at: nothing to explain or turn on -->
          } @else if (coarse) {
            <button
              type="button"
              [class]="chipClass(selecting())"
              [attr.aria-pressed]="selecting()"
              (click)="toggleSelecting()"
            >
              Seleziona tratto
            </button>
          } @else {
            <span class="text-xs text-muted">Trascina sul grafico per scegliere un tratto</span>
          }
        </figcaption>
        <div #area data-chart-area class="relative">
          <app-chart
            #chart
            [option]="option()"
            [label]="label()"
            [height]="bare() ? '8rem' : '12rem'"
            [group]="group()"
            [pointer]="pointerX()"
            [events]="['brushEnd', 'updateAxisPointer', 'globalout']"
            (chartEvent)="onChartEvent($event)"
            (ready)="onReady()"
          />
          @if (bandPlace(); as place) {
            <!-- Over the band: its ends and its middle, each wide enough to be
                 grabbed however narrow the band is -->
            <div
              class="absolute"
              [style.left]="place.left"
              [style.width]="place.width"
              [style.top.px]="grid.top"
              [style.bottom.px]="grid.bottom"
            >
              @for (g of grips; track g.grip) {
                <div
                  class="absolute inset-y-0 touch-none select-none"
                  [class]="g.cursor"
                  [attr.data-grip]="g.grip"
                  [style.left]="g.left"
                  [style.right]="g.right"
                  [style.width]="g.width"
                  (pointerdown)="grab($event, g.grip)"
                  (pointermove)="drag($event)"
                  (pointerup)="drop()"
                  (pointercancel)="drop()"
                  (pointerleave)="leave()"
                ></div>
              }
            </div>
          }
        </div>
        @if (steep()) {
          <ul
            aria-label="Colori della pendenza"
            class="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted"
          >
            <li aria-hidden="true">Pendenza</li>
            @for (s of slopes; track s.percent) {
              <li class="flex items-center gap-1 whitespace-nowrap">
                <span
                  aria-hidden="true"
                  class="h-2.5 w-2.5 rounded-full"
                  [style.background]="s.colour"
                ></span>
                {{ s.label }}
              </li>
            }
          </ul>
        }
        @if (stats(); as s) {
          <div class="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <app-figure-row [figures]="s" />
            <button type="button" class="ml-auto" [class]="secondaryButton" (click)="clear()">
              {{ clearLabel() }}
            </button>
          </div>
        }
      </figure>
    }
  `,
})
export class ElevationProfileView {
  protected readonly chipClass = chip;
  protected readonly secondaryButton = button('secondary');

  readonly track = input.required<GarminTrack>();
  /** Charts of the same group move their pointers together. */
  readonly group = input<string | null>(null);
  /** Whether a stretch can be selected; false where there is nothing to do with one. */
  readonly selectable = input(true);
  /** Lower and without a card of its own, for one that is in another already. */
  readonly bare = input(false);
  /** A stretch chosen elsewhere, drawn here without being reported back; undefined where the chart alone chooses. */
  readonly selected = input<TrackRange | null | undefined>(undefined);
  /** On the button that takes the stretch away. */
  readonly clearLabel = input('Cancella selezione');
  /** Places of the track to tell apart, such as the points a route was drawn with. */
  readonly marks = input<readonly ProfileMark[]>([]);
  /** A point of the track pointed at elsewhere, as a full-track index. */
  readonly pointer = input<number | null>(null);
  readonly selection = output<TrackRange | null>();
  readonly hover = output<number | null>();

  /** Touch screens: a drag would fight page scrolling, so selecting is turned on by a button. */
  protected readonly coarse = globalThis.matchMedia?.('(pointer: coarse)').matches ?? false;

  protected readonly slopes = SLOPES;

  protected readonly profile = computed(() => elevationProfile(this.track()));
  protected readonly steep = computed(() => this.profile()?.slope.some((s) => s !== null) ?? false);
  protected readonly option = computed(() => {
    const p = this.profile();
    return p ? elevationOption(p, this.marks()) : {};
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

  protected readonly pointerX = computed(() => {
    const index = this.pointer();
    return index === null ? null : (this.profile()?.recorded[index] ?? null);
  });

  private readonly range = signal<TrackRange | null>(null);
  protected readonly selecting = signal(false);
  protected readonly stats = computed(() => {
    const r = this.range();
    // Only to look at: a stretch shown from elsewhere has its figures there
    if (!r || !this.selectable()) {
      return null;
    }
    const s = selectionStats(this.track(), r);
    return [
      { label: 'Distanza', value: formatDistance(s.distance_m) },
      { label: 'Tempo', value: formatDuration(s.seconds) },
      { label: 'D+', value: formatNumber(s.gain_m, 'm') },
      { label: 'D−', value: formatNumber(s.loss_m, 'm') },
    ];
  });

  private readonly chart = viewChild<Chart>('chart');
  private readonly area = viewChild<ElementRef<HTMLElement>>('area');

  protected readonly grid = PROFILE_GRID;
  protected readonly grips = GRIPS;
  /** The selected stretch as drawn, in axis values. */
  private readonly band = signal<Band | null>(null);
  private readonly limits = computed<Band>(() => {
    const values = this.profile()?.axis.values ?? [];
    return [values[0] ?? 0, values.at(-1) ?? 0];
  });
  /** Where the band is in the chart, as CSS; null while there is nothing to grab. */
  protected readonly bandPlace = computed(() => {
    const band = this.band();
    const [min, max] = this.limits();
    // On touch screens, with the selection off, a swipe on it scrolls the page
    if (!band || !this.selecting() || max <= min) {
      return null;
    }
    const plot = `(100% - ${PROFILE_GRID.left + PROFILE_GRID.right}px)`;
    return {
      left: `calc(${PROFILE_GRID.left}px + ${plot} * ${(band[0] - min) / (max - min)})`,
      width: `calc(${plot} * ${(band[1] - band[0]) / (max - min)})`,
    };
  });
  private dragging: { grip: Grip; x: number; band: Band; perPixel: number } | null = null;

  constructor() {
    effect(() => {
      const profile = this.profile();
      const range = this.selected();
      if (profile && range !== undefined) {
        untracked(() => this.place(profile, range));
      }
    });
  }

  protected onReady(): void {
    if (this.selectable() && !this.coarse) {
      this.startSelecting();
    }
    if (this.band()) {
      // Chosen before the chart was there
      this.drawBand();
    }
  }

  private place(profile: ElevationProfile, range: TrackRange | null): void {
    const last = this.range();
    if (range?.from === last?.from && range?.to === last?.to) {
      // What was just dragged here: the band stays exactly where it was left
      return;
    }
    this.range.set(range);
    this.band.set(range && [profile.recorded[range.from], profile.recorded[range.to]]);
    this.drawBand();
  }

  private drawBand(): void {
    const band = this.band();
    this.chart()?.dispatch({
      type: 'brush',
      areas: band ? [{ brushType: 'lineX', xAxisIndex: 0, coordRange: [...band] }] : [],
    });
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
      this.band.set(band ?? null);
      this.select(band ? rangeFromAxis(profile, band[0], band[1]) : null);
    } else if (event.type === 'updateAxisPointer') {
      const x = (event.params as AxisPointer).axesInfo?.[0]?.value;
      this.emitHover(x === undefined ? null : indexFromAxis(profile, x));
    } else if (event.type === 'globalout') {
      this.emitHover(null);
    }
  }

  protected clear(): void {
    this.band.set(null);
    this.drawBand();
    this.select(null);
  }

  protected grab(event: PointerEvent, grip: Grip): void {
    const band = this.band();
    const area = this.area()?.nativeElement.getBoundingClientRect();
    const plot = (area?.width ?? 0) - PROFILE_GRID.left - PROFILE_GRID.right;
    if (!band || event.button !== 0 || plot <= 0) {
      return;
    }
    // The grip keeps the pointer also when it leaves it, or the window
    (event.target as HTMLElement).setPointerCapture(event.pointerId);
    const [min, max] = this.limits();
    this.dragging = { grip, x: event.clientX, band, perPixel: (max - min) / plot };
  }

  protected drag(event: PointerEvent): void {
    const area = this.area()?.nativeElement.getBoundingClientRect();
    if (!area) {
      return;
    }
    const from = this.dragging;
    if (from) {
      const by = (event.clientX - from.x) * from.perPixel;
      const band = dragBand(from.band, from.grip, by, this.limits());
      this.band.set(band);
      this.drawBand();
    }
    // The grips cover the chart: it is told where the pointer is, with what
    // ECharts itself sends, so the linked charts show their values too
    this.chart()?.dispatch({
      type: 'updateAxisPointer',
      currTrigger: 'mousemove',
      x: event.clientX - area.left,
      y: event.clientY - area.top,
    });
  }

  protected drop(): void {
    const profile = this.profile();
    const band = this.band();
    const moved = this.dragging && this.dragging.band !== band;
    this.dragging = null;
    if (profile && band && moved) {
      const range = rangeFromAxis(profile, band[0], band[1]);
      const last = this.range();
      if (range.from !== last?.from || range.to !== last.to) {
        this.select(range);
      }
    }
  }

  protected leave(): void {
    if (!this.dragging) {
      this.chart()?.dispatch({ type: 'updateAxisPointer', currTrigger: 'leave' });
      this.emitHover(null);
    }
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
