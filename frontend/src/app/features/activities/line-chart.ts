import { Component, computed, input, output } from '@angular/core';

import { Chart } from '../../shared/charts/chart';

import type { ChartOption } from '../../shared/charts/chart-renderer';
import { indexFromAxis, TrackRange } from './elevation';
import { Axis, Series } from './format';

/** The first activity's line, and the second one's in a comparison. */
const FIRST_COLOUR = '#4f46e5';
const SECOND_COLOUR = '#f97316';

/**
 * One measure along the activity, drawn with ECharts. On the activity page it
 * joins the page's group, so its pointer moves with the elevation profile's
 * and the other charts', and it shades the stretch selected on the profile.
 */
@Component({
  selector: 'app-line-chart',
  imports: [Chart],
  template: `
    <figure class="rounded-md border border-slate-200 bg-white p-3">
      <figcaption class="mb-1 flex items-baseline justify-between text-sm">
        <span class="font-medium">{{ series().label }}</span>
        @if (range(); as r) {
          <span class="text-slate-500">{{ r.low }} – {{ r.high }}</span>
        }
      </figcaption>
      <app-chart
        [option]="option()"
        [label]="ariaLabel()"
        [group]="group()"
        height="10rem"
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
  /** The x scale shared with the other charts of the page. */
  readonly xRange = input<{ min: number; max: number } | null>(null);
  /** The full-track index under the pointer, or null when it leaves; once per point. */
  readonly hover = output<number | null>();

  protected readonly ariaLabel = computed(() => `${this.series().label} lungo l'attività`);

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
      colour: FIRST_COLOUR,
      firstLabel: this.firstLabel(),
      second: second ? { ...second, colour: SECOND_COLOUR } : null,
      selection: indexes ? selectionOnAxis(indexes, this.axis(), this.selection()) : null,
      xRange: this.xRange(),
    });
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
}

/** The selected stretch, shaded as on the elevation profile. */
const SELECTION_FILL = 'rgba(249, 115, 22, 0.15)';

/** What ECharts gives the tooltip formatter for each line, with trigger 'axis'. */
interface TooltipPoint {
  axisValue: number;
  seriesIndex: number;
  value: [number, number | null];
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
  return {
    animation: false,
    grid: { left: 56, right: 16, top: second ? 28 : 12, bottom: 28 },
    ...(second
      ? { legend: { data: lines.map((l) => l.label), top: 0, textStyle: { color: '#475569' } } }
      : {}),
    xAxis: {
      type: 'value',
      min: xRange.min,
      max: xRange.max,
      axisLabel: { formatter: (v: number) => axis.format(v), color: '#64748b' },
      splitLine: { show: false },
    },
    yAxis: {
      type: 'value',
      scale: true,
      inverse: series.inverted || undefined,
      axisLabel: { formatter: (v: number) => series.format(v), color: '#64748b' },
      splitLine: { lineStyle: { color: '#f1f5f9' } },
    },
    tooltip: {
      trigger: 'axis',
      formatter: (params: TooltipPoint[]) => {
        const x = params[0]?.axisValue ?? 0;
        const rows = params
          .filter((p) => {
            // Past the end of a shorter line ECharts still offers its last point
            const end = lines[p.seriesIndex]?.axis.values.at(-1);
            return end === undefined || x <= end;
          })
          .map((p) => {
            const line = lines[p.seriesIndex];
            const v = p.value[1];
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
      lineStyle: { color: l.colour, width: 1.5 },
      itemStyle: { color: l.colour },
      data: l.axis.values.map((x, k) => [x, l.series.values[k] ?? null]),
      ...(i === 0 && selection
        ? {
            markArea: {
              silent: true,
              itemStyle: { color: SELECTION_FILL },
              data: [[{ xAxis: selection[0] }, { xAxis: selection[1] }]],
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
