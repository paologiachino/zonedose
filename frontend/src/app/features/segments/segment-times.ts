import { Component, computed, input } from '@angular/core';

import { Chart } from '../../shared/charts/chart';
import { ChartOption } from '../../shared/charts/chart-renderer';
import { CORAL, NAVY, withAlpha } from '../../shared/charts/palette';
import { formatDuration } from '../activities/format';
import type { SegmentPass } from './segments.service';

function longDate(time: number): string {
  return new Date(time).toLocaleDateString('it-IT', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/** Under this span the axis names days, over it months. */
const DAYS_SPAN_MS = 120 * 24 * 3600 * 1000;

/**
 * The time of each pass by date, oldest first. Less is better, so the axis is
 * upside down, as in the pace charts: a line going up means getting faster.
 */
export function timesOption(ranking: readonly SegmentPass[]): ChartOption {
  const points = ranking
    .map((p) => ({ value: [Date.parse(p.start_time), Math.round(p.seconds)] as [number, number] }))
    .sort((a, b) => a.value[0] - b.value[0]);
  const span = (points.at(-1)?.value[0] ?? 0) - (points[0]?.value[0] ?? 0);
  // ECharts names months in English: the labels are ours
  const tick: Intl.DateTimeFormatOptions =
    span < DAYS_SPAN_MS ? { day: 'numeric', month: 'short' } : { month: 'short', year: 'numeric' };
  return {
    animation: false,
    grid: { left: 56, right: 16, top: 12, bottom: 28 },
    tooltip: {
      trigger: 'axis',
      formatter: (params: unknown) => {
        const [point] = params as { value: [number, number] }[];
        return point ? `${longDate(point.value[0])}: ${formatDuration(point.value[1])}` : '';
      },
    },
    xAxis: {
      type: 'time',
      axisLabel: {
        formatter: (v: number) => new Date(v).toLocaleDateString('it-IT', tick),
        color: withAlpha(NAVY, 0.6),
        hideOverlap: true,
      },
      axisLine: { onZero: false, lineStyle: { color: withAlpha(NAVY, 0.2) } },
      splitLine: { show: false },
    },
    yAxis: {
      type: 'value',
      inverse: true,
      scale: true,
      axisLabel: { formatter: (v: number) => formatDuration(v), color: withAlpha(NAVY, 0.6) },
      splitLine: { lineStyle: { color: withAlpha(NAVY, 0.06) } },
    },
    series: [
      {
        type: 'line',
        symbol: 'circle',
        symbolSize: 8,
        showAllSymbol: true,
        lineStyle: { color: CORAL, width: 2 },
        itemStyle: { color: CORAL },
        data: points,
      },
    ],
  };
}

/** The times of a segment's passes along the years. */
@Component({
  selector: 'app-segment-times',
  imports: [Chart],
  template: `<app-chart [option]="option()" [label]="label()" height="14rem" />`,
})
export class SegmentTimes {
  /** Fastest first, as the backend sends it. */
  readonly ranking = input.required<readonly SegmentPass[]>();

  protected readonly option = computed(() => timesOption(this.ranking()));
  protected readonly label = computed(
    () =>
      `Tempi dei ${this.ranking().length} passaggi per data, il migliore ${formatDuration(this.ranking()[0]?.seconds ?? null)}`,
  );
}
