import { Component, computed, input, output } from '@angular/core';

import { Chart } from '../../shared/charts/chart';
import { CORAL, GRID, MUTED, NAVY, SERIES, withAlpha } from '../../shared/charts/palette';

import type { ChartOption } from '../../shared/charts/chart-renderer';
import { indexFromAxis, MARKS_TOP, MAX_MARK_LABELS, ProfileMark, TrackRange } from './elevation';
import { Axis, Series } from './format';

/** The first activity's line, and the second one's in a comparison. */
/** One activity alone is coral; in a comparison the first is navy and the second coral. */
const ALONE_COLOUR = CORAL;
const FIRST_COLOUR = SERIES.first;
const SECOND_COLOUR = SERIES.second;

/**
 * One measure along the activity, drawn with ECharts. On the activity page it
 * joins the page's group, so its pointer moves with the elevation profile's
 * and the other charts', and it shades the stretch selected on the profile.
 */
/** The frame of every chart on the activity pages: a white raised card. */
export const CHART_FRAME =
  'block rounded-2xl border border-hairline bg-white p-4 shadow-raised sm:p-5';

@Component({
  selector: 'app-line-chart',
  imports: [Chart],
  template: `
    <figure
      [class]="bare() ? '' : 'rounded-2xl border border-hairline bg-white p-4 shadow-raised sm:p-5'"
    >
      <figcaption [class.sr-only]="bare()" class="mb-1 flex items-baseline justify-between text-sm">
        <span class="font-bold">{{ series().label }}</span>
        @if (range(); as r) {
          <span class="text-muted">{{ r.low }} – {{ r.high }}</span>
        }
      </figcaption>
      <app-chart
        [option]="option()"
        [label]="ariaLabel()"
        [group]="group()"
        [height]="height()"
        [pointer]="pointerX()"
        [events]="['updateAxisPointer', 'globalout']"
        (chartEvent)="onChartEvent($event)"
      />
    </figure>
  `,
})
export class LineChart {
  readonly axis = input.required<Axis>();
  readonly series = input.required<Series>();
  /** Another activity's line on the same scales (comparison), with its legend. */
  readonly second = input<{ axis: Axis; series: Series; label: string } | null>(null);
  readonly firstLabel = input<string | null>(null);
  /** Charts of the same group move their pointers together. */
  readonly group = input<string | null>(null);
  /** Full-track index of each point, to report the hovered one. */
  readonly indexes = input<number[] | null>(null);
  /** The stretch selected on the elevation profile, as full-track indexes. */
  readonly selection = input<TrackRange | null>(null);
  /** Places of the activity told apart by a label, such as where its laps begin. */
  readonly marks = input<readonly ProfileMark[]>([]);
  /** The point where the warm-up ends, as a full-track index. */
  readonly warmupEnd = input<number | null>(null);
  /** The x scale shared with the other charts of the page. */
  readonly xRange = input<{ min: number; max: number } | null>(null);
  /** Without a card of its own, for one that is in another already. */
  readonly bare = input(false);
  readonly height = input('10rem');
  /** A point of the track pointed at elsewhere, as a full-track index. */
  readonly pointer = input<number | null>(null);
  /** The full-track index under the pointer, or null when it leaves; once per point. */
  readonly hover = output<number | null>();

  protected readonly ariaLabel = computed(() => {
    const { label, average, format } = this.series();
    const mean = average != null && !this.second() ? `, media ${format(average)}` : '';
    return `${label} lungo l'attività${mean}`;
  });

  /** The lowest and highest value, best last (the fastest pace is the lowest number). */
  protected readonly range = computed(() => {
    const present = [...this.series().values, ...(this.second()?.series.values ?? [])].filter(
      (v): v is number => v !== null,
    );
    if (present.length === 0) {
      return null;
    }
    const { format, inverted } = this.series();
    const [min, max] = [Math.min(...present), Math.max(...present)];
    return inverted
      ? { low: format(max), high: format(min) }
      : { low: format(min), high: format(max) };
  });

  protected readonly option = computed(() => {
    const second = this.second();
    const indexes = this.indexes();
    return lineOption(this.axis(), this.series(), {
      colour: second ? FIRST_COLOUR : ALONE_COLOUR,
      firstLabel: this.firstLabel(),
      second: second ? { ...second, colour: SECOND_COLOUR } : null,
      selection: indexes ? selectionOnAxis(indexes, this.axis(), this.selection()) : null,
      xRange: this.xRange(),
      marks: indexes?.length
        ? this.marks().map(({ index, label }) => ({ x: this.xOf(indexes, index), label }))
        : [],
      warmup:
        indexes?.length && this.warmupEnd() !== null
          ? [this.axis().values[0], this.xOf(indexes, this.warmupEnd()!)]
          : null,
    });
  });

  /** Where a point of the full track falls on the axis of those drawn. */
  private xOf(indexes: readonly number[], index: number): number {
    return this.axis().values[nearestIndex(indexes, index)];
  }

  protected readonly pointerX = computed(() => {
    const index = this.pointer();
    const indexes = this.indexes();
    return index === null || !indexes?.length ? null : this.xOf(indexes, index);
  });

  private lastHover: number | null = null;

  protected onChartEvent(event: { type: string; params: unknown }): void {
    const indexes = this.indexes();
    if (!indexes) {
      return;
    }
    let index: number | null = null;
    if (event.type === 'updateAxisPointer') {
      const x = (event.params as { axesInfo?: { value?: number }[] }).axesInfo?.[0]?.value;
      index = x === undefined ? null : indexFromAxis({ axis: this.axis(), indexes }, x);
    }
    if (index !== this.lastHover) {
      this.lastHover = index;
      this.hover.emit(index);
    }
  }
}

/** How a line chart is drawn besides its measure. */
export interface LineOptions {
  colour: string;
  /** Another activity on the same scales (comparison), with its legend label. */
  second?: { axis: Axis; series: Series; label: string; colour: string } | null;
  /** Legend label of the first line, when there is a second. */
  firstLabel?: string | null;
  /** The stretch selected on the elevation profile, in axis units. */
  selection?: [number, number] | null;
  /** The x scale shared with the other charts of the page. */
  xRange?: { min: number; max: number } | null;
  /** Places told apart by a label, in axis units. */
  marks?: readonly { x: number; label: string }[];
  /** The stretch of the warm-up, in axis units. */
  warmup?: [number, number] | null;
}

/** Under the heart rate: the same fill as the elevation profile's. */
const AREA_ALPHA = 0.1;

/** The selected stretch, shaded in navy as on the elevation profile. */
const SELECTION_FILL = withAlpha(NAVY, 0.08);

/** The warm-up, fainter: a stretch can be selected over it. */
const WARMUP_FILL = withAlpha(MUTED, 0.14);

/** What ECharts gives the tooltip formatter, with trigger 'axis': the pointer's x is what is used. */
interface TooltipPoint {
  axisValue: number;
}

/** The index of the value nearest to x in ascending values (binary search). */
function nearestIndex(values: readonly number[], x: number): number {
  let low = 0;
  let high = values.length - 1;
  while (high - low > 1) {
    const mid = (low + high) >> 1;
    if (values[mid] <= x) {
      low = mid;
    } else {
      high = mid;
    }
  }
  return Math.abs(values[high] - x) < Math.abs(values[low] - x) ? high : low;
}

/**
 * One measure along the activity, optionally with another activity's line on
 * the same scales. A value x axis (so charts of a page line up by distance
 * or time), gaps kept, pace drawn upside down (faster is higher), the selected
 * stretch shaded. No brush: a stretch is selected on the elevation profile only.
 */
export function lineOption(axis: Axis, series: Series, options: LineOptions): ChartOption {
  const second = options.second ?? null;
  const xs = [...axis.values, ...(second?.axis.values ?? [])];
  const xRange = options.xRange ?? {
    min: xs.length ? Math.min(...xs) : 0,
    max: xs.length ? Math.max(...xs) : 0,
  };
  const lines = [
    { axis, series, colour: options.colour, label: options.firstLabel ?? series.label },
    ...(second ? [second] : []),
  ];
  const selection = options.selection ?? null;
  // Not in a comparison: one fill over the other would hide which is which
  const filled = series.key === 'heart_rate' && !second;
  // Nor here: the comparison has the two averages among its figures
  const average = second ? null : (series.average ?? null);
  const marks = options.marks ?? [];
  const every = Math.ceil(marks.length / MAX_MARK_LABELS);
  const areas = [
    ...(options.warmup
      ? [
          [
            { xAxis: options.warmup[0], itemStyle: { color: WARMUP_FILL } },
            { xAxis: options.warmup[1] },
          ],
        ]
      : []),
    ...(selection ? [[{ xAxis: selection[0] }, { xAxis: selection[1] }]] : []),
  ];
  return {
    animation: false,
    grid: {
      left: 56,
      right: 16,
      top: second ? 28 : marks.length > 0 ? MARKS_TOP : 12,
      bottom: 28,
    },
    ...(second
      ? { legend: { data: lines.map((l) => l.label), top: 0, textStyle: { color: NAVY } } }
      : {}),
    xAxis: {
      type: 'value',
      min: xRange.min,
      max: xRange.max,
      axisLabel: { formatter: (v: number) => axis.format(v), color: MUTED },
      splitLine: { show: false },
    },
    yAxis: {
      type: 'value',
      scale: true,
      inverse: series.inverted || undefined,
      axisLabel: { formatter: (v: number) => series.format(v), color: MUTED },
      splitLine: { lineStyle: { color: GRID } },
    },
    tooltip: {
      trigger: 'axis',
      formatter: (params: TooltipPoint[]) => {
        const x = params[0]?.axisValue ?? 0;
        // ECharts offers only the line whose point is nearest the pointer; two
        // activities are sampled apart, so each line's value is looked up here
        const rows = lines
          .filter((line) => {
            // Past the end of a shorter line there is nothing to show for it
            const end = line.axis.values.at(-1);
            return end !== undefined && x <= end;
          })
          .map((line) => {
            const v = line.series.values[nearestIndex(line.axis.values, x)] ?? null;
            const text = v === null ? '—' : line.series.format(v);
            return second ? `${line.label}: ${text}` : text;
          });
        return [axis.format(x), ...rows].join('<br>');
      },
    },
    series: lines.map((l, i) => ({
      type: 'line',
      name: l.label,
      showSymbol: false,
      connectNulls: false,
      lineStyle: { color: l.colour, width: 2 },
      itemStyle: { color: l.colour },
      ...(filled ? { areaStyle: { color: withAlpha(l.colour, AREA_ALPHA) } } : {}),
      data: l.axis.values.map((x, k) => [x, l.series.values[k] ?? null]),
      ...(i === 0 && areas.length > 0
        ? {
            markArea: {
              silent: true,
              itemStyle: { color: SELECTION_FILL },
              data: areas,
            },
          }
        : {}),
      ...(average !== null || (i === 0 && marks.length > 0)
        ? {
            markLine: {
              silent: true,
              symbol: 'none',
              // By default ECharts rounds, and drops a mark that so passes the end
              precision: 20,
              // Of the average: the marks have their own
              lineStyle: { color: NAVY, type: 'dashed', width: 1.5 },
              label: {
                formatter: `Media ${average === null ? '' : series.format(average)}`,
                position: 'insideEndTop',
                color: NAVY,
                fontWeight: 'bold',
                // The line often passes right behind it: an outline hides less of it than a box
                textBorderColor: '#ffffff',
                textBorderWidth: 3,
              },
              data: [
                ...marks.map(({ x, label }, k) => ({
                  xAxis: x,
                  lineStyle: { color: MUTED, type: 'dashed', width: 1, opacity: 0.6 },
                  label: {
                    show: k % every === 0,
                    formatter: label,
                    // Always above: a line goes up to the end of the axis, which upside down is below
                    position: series.inverted ? 'start' : 'end',
                    fontWeight: 'normal',
                  },
                })),
                ...(average !== null ? [{ yAxis: average }] : []),
              ],
            },
          }
        : {}),
    })),
  };
}

/**
 * A stretch of the full track on a chart's axis: from the first kept point at
 * or after its start to the last one at or before its end; null when no kept
 * point falls inside.
 */
export function selectionOnAxis(
  indexes: readonly number[],
  axis: Axis,
  range: TrackRange | null,
): [number, number] | null {
  if (!range) {
    return null;
  }
  const first = indexes.findIndex((i) => i >= range.from);
  let last = indexes.length - 1;
  while (last >= 0 && indexes[last] > range.to) {
    last--;
  }
  if (first === -1 || last < 0 || first > last) {
    return null;
  }
  return [axis.values[first], axis.values[last]];
}
