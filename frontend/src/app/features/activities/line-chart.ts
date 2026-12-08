import { Component, computed, input } from '@angular/core';

import type { ChartOption } from '../../shared/charts/chart-renderer';
import type { TrackRange } from './elevation';
import { Axis, Series } from './format';

/** Drawing area of the SVG, in its own units (it scales to the width). */
const WIDTH = 600;
const HEIGHT = 140;

/**
 * One measure along the activity as a line, in plain SVG: no chart library
 * for a few lines. Gaps where the watch measured nothing; the y range is the
 * measure's own, with pace drawn upside down (faster is higher).
 */
@Component({
  selector: 'app-line-chart',
  template: `
    <figure class="rounded-md border border-slate-200 bg-white p-3">
      <figcaption class="mb-1 flex items-baseline justify-between text-sm">
        <span class="font-medium">{{ series().label }}</span>
        @if (range(); as r) {
          <span class="text-slate-500">{{ r.low }} – {{ r.high }}</span>
        }
      </figcaption>
      <svg
        [attr.viewBox]="'0 0 ' + width + ' ' + height"
        preserveAspectRatio="none"
        class="h-32 w-full"
        role="img"
        [attr.aria-label]="ariaLabel()"
      >
        <path
          [attr.d]="path()"
          fill="none"
          [attr.stroke]="firstColour"
          stroke-width="1.5"
          vector-effect="non-scaling-stroke"
        />
        @if (second()) {
          <path
            [attr.d]="secondPath()"
            fill="none"
            [attr.stroke]="secondColour"
            stroke-width="1.5"
            vector-effect="non-scaling-stroke"
          />
        }
      </svg>
      <div class="flex justify-between text-xs text-slate-500">
        <span>{{ axis().format(xRange().min) }}</span>
        <span>{{ axis().format(xRange().max) }}</span>
      </div>
      @if (second(); as s) {
        <div class="mt-1 flex flex-wrap gap-x-4 text-xs text-slate-600">
          <span class="flex items-center gap-1">
            <span class="inline-block h-0.5 w-4" [style.background]="firstColour"></span>
            {{ firstLabel() }}
          </span>
          <span class="flex items-center gap-1">
            <span class="inline-block h-0.5 w-4" [style.background]="secondColour"></span>
            {{ s.label }}
          </span>
        </div>
      }
    </figure>
  `,
})
export class LineChart {
  readonly axis = input.required<Axis>();
  readonly series = input.required<Series>();
  /** Another activity's line on the same scales (comparison), with its legend. */
  readonly second = input<{ axis: Axis; series: Series; label: string } | null>(null);
  readonly firstLabel = input<string | null>(null);

  protected readonly firstColour = '#4f46e5';
  protected readonly secondColour = '#f97316';

  protected readonly width = WIDTH;
  protected readonly ariaLabel = computed(() => `${this.series().label} lungo l'attività`);
  protected readonly height = HEIGHT;

  /** The y range of every line drawn. */
  private readonly bounds = computed(() => {
    const present = [...this.series().values, ...(this.second()?.series.values ?? [])].filter(
      (v): v is number => v !== null,
    );
    if (present.length === 0) {
      return null;
    }
    return { min: Math.min(...present), max: Math.max(...present) };
  });

  /** The x range of every line drawn. */
  protected readonly xRange = computed(() => {
    const xs = [...this.axis().values, ...(this.second()?.axis.values ?? [])];
    return xs.length === 0 ? { min: 0, max: 0 } : { min: Math.min(...xs), max: Math.max(...xs) };
  });

  /** The lowest and highest value, best last (the fastest pace is the lowest number). */
  protected readonly range = computed(() => {
    const b = this.bounds();
    if (!b) {
      return null;
    }
    const { format, inverted } = this.series();
    return inverted
      ? { low: format(b.max), high: format(b.min) }
      : { low: format(b.min), high: format(b.max) };
  });

  /** The SVG path: a new segment ("M") after every gap. */
  protected readonly path = computed(() =>
    linePath(this.axis().values, this.series(), this.bounds(), this.xRange()),
  );

  protected readonly secondPath = computed(() => {
    const s = this.second();
    return s ? linePath(s.axis.values, s.series, this.bounds(), this.xRange()) : '';
  });
}

export function linePath(
  xs: readonly number[],
  series: Pick<Series, 'values' | 'inverted'>,
  bounds: { min: number; max: number } | null,
  xRange?: { min: number; max: number },
): string {
  if (!bounds || xs.length === 0) {
    return '';
  }
  const x0 = xRange?.min ?? xs[0];
  const xSpan = (xRange?.max ?? xs.at(-1) ?? x0) - x0 || 1;
  const ySpan = bounds.max - bounds.min || 1;
  let path = '';
  let pen = false;
  series.values.forEach((v, i) => {
    if (v === null) {
      pen = false;
      return;
    }
    const x = ((xs[i] - x0) / xSpan) * WIDTH;
    const share = (v - bounds.min) / ySpan;
    // SVG y grows downwards; a small margin keeps the line off the edges
    const y = 4 + (series.inverted ? share : 1 - share) * (HEIGHT - 8);
    path += `${pen ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
    pen = true;
  });
  return path;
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
