import {
  afterRenderEffect,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  viewChild,
} from '@angular/core';
import { Router } from '@angular/router';

import { Chart } from '../../shared/charts/chart';
import { ChartOption } from '../../shared/charts/chart-renderer';
import { CORAL, NAVY, withAlpha } from '../../shared/charts/palette';
import { formatDuration } from '../activities/format';
import type { SegmentPass } from './segments.service';

/** Room for a column with its date and its time, and for what stands beside the plot. */
const COLUMN_PX = 48;
const GRID = { left: 12, right: 52, top: 24, bottom: 40 };
/** Browsers draw no canvas wider than some 16,000 pixels, and phones put three in each of these. */
const MAX_WIDTH_PX = 5000;

/** The gaps the axis may mark, in seconds: times are read in quarters and halves, not in tens. */
const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 10800];

function fullWidth(passes: number): number {
  return GRID.left + GRID.right + passes * COLUMN_PX;
}

function scale(longest: number): { interval: number; max: number } {
  const last = STEPS[STEPS.length - 1];
  const interval = STEPS.find((s) => s >= longest / 4) ?? Math.ceil(longest / 4 / last) * last;
  return { interval, max: Math.max(1, Math.ceil(longest / interval)) * interval };
}

function date(time: string, options: Intl.DateTimeFormatOptions): string {
  return new Date(time).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', ...options });
}

/**
 * A column for each pass, oldest first, as high as its gap from the best time.
 * The whole time would start from zero too, but then an hour and an hour and
 * three minutes look the same: it is written over the column instead. The
 * columns stand side by side whatever the days between them.
 */
export function gapsOption(passes: readonly SegmentPass[]): ChartOption {
  const { interval, max } = scale(Math.max(0, ...passes.map((p) => p.behind_s)));
  const lapped = (pass: SegmentPass) =>
    passes.some((p) => p !== pass && p.activity_id === pass.activity_id);
  const tip = (pass: SegmentPass) => {
    const lap = lapped(pass) ? ` · giro ${pass.number}` : '';
    const gap = pass.rank === 1 ? 'il migliore' : `+${formatDuration(pass.behind_s)}`;
    return [
      `${date(pass.start_time, { year: 'numeric' })}${lap}`,
      `Tempo ${formatDuration(pass.seconds)} (${gap})`,
      `In movimento ${formatDuration(pass.moving_s)}`,
    ].join('<br>');
  };
  return {
    animation: false,
    grid: GRID,
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      // Inside the chart: what sticks out of it would be cut off
      confine: true,
      formatter: (params: unknown) => {
        const [point] = params as { dataIndex: number }[];
        return point ? tip(passes[point.dataIndex]) : '';
      },
    },
    xAxis: {
      type: 'category',
      // Two passes may share a date: the columns go by their place
      data: passes.map((_, i) => String(i)),
      axisTick: { show: false },
      axisLine: { lineStyle: { color: withAlpha(NAVY, 0.2) } },
      axisLabel: {
        // All of them, also those ECharts finds too close
        interval: fullWidth(passes.length) > MAX_WIDTH_PX ? 'auto' : 0,
        formatter: (_: string, i: number) => {
          const time = passes[i].start_time;
          return `${date(time, {})}\n${new Date(time).getFullYear()}`;
        },
        color: withAlpha(NAVY, 0.6),
        lineHeight: 14,
      },
    },
    yAxis: {
      type: 'value',
      // Beside the latest passes: the chart opens there when it has to scroll
      position: 'right',
      min: 0,
      max,
      interval,
      axisLabel: {
        formatter: (v: number) => (v === 0 ? '0' : `+${formatDuration(v)}`),
        color: withAlpha(NAVY, 0.6),
      },
      splitLine: { lineStyle: { color: withAlpha(NAVY, 0.06) } },
    },
    series: [
      {
        type: 'bar',
        barMaxWidth: 24,
        // The best has no gap: a thin column says it is there
        barMinHeight: 4,
        data: passes.map((p) => ({
          value: p.behind_s,
          itemStyle: {
            color: p.rank === 1 ? CORAL : withAlpha(NAVY, 0.3),
            borderRadius: [4, 4, 0, 0],
          },
        })),
        label: {
          show: true,
          position: 'top',
          color: NAVY,
          formatter: ({ dataIndex }: { dataIndex: number }) =>
            formatDuration(passes[dataIndex].seconds),
        },
        // Past the widest canvas the columns get closer: some times are left out
        labelLayout: { hideOverlap: true },
      },
    ],
  };
}

/** How far each pass on a segment was from the best one, by date; a click opens its activity. */
@Component({
  selector: 'app-segment-times',
  imports: [Chart],
  template: `
    <div #scroller class="overflow-x-auto">
      <app-chart
        class="block"
        [style.min-width.px]="width()"
        [option]="option()"
        [label]="label()"
        [height]="height()"
        [events]="['click']"
        (chartEvent)="open($event.params)"
      />
    </div>
  `,
})
export class SegmentTimes {
  private readonly router = inject(Router);

  /** Fastest first, as the backend sends it. */
  readonly ranking = input.required<readonly SegmentPass[]>();
  readonly height = input('15rem');

  private readonly passes = computed(() =>
    [...this.ranking()].sort((a, b) => Date.parse(a.start_time) - Date.parse(b.start_time)),
  );
  protected readonly option = computed(() => gapsOption(this.passes()));
  protected readonly width = computed(() =>
    Math.min(MAX_WIDTH_PX, fullWidth(this.passes().length)),
  );
  protected readonly label = computed(
    () =>
      `Distacco dei ${this.ranking().length} passaggi dal migliore, ${formatDuration(this.ranking()[0]?.seconds ?? null)}, in ordine di data`,
  );

  private readonly scroller = viewChild.required<ElementRef<HTMLElement>>('scroller');

  constructor() {
    // When they do not all fit, the latest passes come first into view
    afterRenderEffect(() => {
      this.width();
      const scroller = this.scroller().nativeElement;
      scroller.scrollLeft = scroller.scrollWidth;
    });
  }

  protected open(params: unknown): void {
    const pass = this.passes()[(params as { dataIndex: number }).dataIndex];
    if (pass) {
      void this.router.navigate(['/activities', pass.activity_id]);
    }
  }
}
