import { Component, computed, input } from '@angular/core';

import { Chart } from '../../shared/charts/chart';
import { ChartOption } from '../../shared/charts/chart-renderer';
import { CORAL, MUTED_ON_NAVY, NAVY_TRACK, WHITE, withAlpha } from '../../shared/charts/palette';
import { shortDate } from './daily-summary';

/**
 * Overnight HRV along the period, for the navy band: a coral line over a soft area (a missing
 * night stays a gap), the personal range as a soft band and the weekly
 * average dashed. The y range always includes the band and the average, so
 * neither is clipped.
 */
export function hrvOption(
  values: readonly (number | null)[],
  dates: readonly string[],
  band: { low: number; high: number } | null,
  weeklyAvg: number | null,
): ChartOption {
  const range = band ? [Math.min(band.low, band.high), Math.max(band.low, band.high)] : null;
  const extremes = [
    ...values.filter((v): v is number => v !== null),
    ...(range ?? []),
    ...(weeklyAvg !== null ? [weeklyAvg] : []),
  ];
  // A little room above and below, on whole numbers (values are in ms)
  const min = extremes.length > 0 ? Math.floor(Math.min(...extremes) - 2) : 0;
  const max = extremes.length > 0 ? Math.ceil(Math.max(...extremes) + 2) : 1;
  return {
    animation: false,
    grid: { left: 36, right: 8, top: 8, bottom: 24 },
    tooltip: {
      trigger: 'axis',
      formatter: (params: unknown) => {
        const [point] = params as { dataIndex: number; value: number | null }[];
        const value = point?.value;
        const day = dates[point?.dataIndex ?? -1];
        const text = value === null || value === undefined ? '—' : `${value} ms`;
        return day ? `${shortDate(day)}: ${text}` : text;
      },
    },
    xAxis: {
      type: 'category',
      data: [...dates],
      boundaryGap: false,
      axisLabel: { formatter: (date: string) => shortDate(date), color: MUTED_ON_NAVY },
      axisLine: { lineStyle: { color: withAlpha(WHITE, 0.15) } },
      axisTick: { show: false },
    },
    yAxis: {
      type: 'value',
      min,
      max,
      // min and max are padded off the round ticks: their labels (e.g. 53 above 51) would overlap
      axisLabel: { color: MUTED_ON_NAVY, showMinLabel: false, showMaxLabel: false },
      splitLine: { lineStyle: { color: withAlpha(WHITE, 0.08) } },
    },
    series: [
      {
        type: 'line',
        data: [...values],
        connectNulls: false,
        symbol: 'circle',
        // every day gets its dot even when 90 days crowd the axis: an isolated night stays visible
        showAllSymbol: true,
        symbolSize: 4,
        lineStyle: { color: CORAL, width: 2.5 },
        itemStyle: { color: CORAL },
        areaStyle: { color: withAlpha(CORAL, 0.14) },
        ...(range
          ? {
              markArea: {
                silent: true,
                itemStyle: { color: NAVY_TRACK },
                data: [[{ yAxis: range[0] }, { yAxis: range[1] }]],
              },
            }
          : {}),
        ...(weeklyAvg !== null
          ? {
              markLine: {
                silent: true,
                symbol: 'none',
                label: { show: false },
                lineStyle: { type: 'dashed', color: withAlpha(WHITE, 0.5), width: 1 },
                data: [{ yAxis: weeklyAvg }],
              },
            }
          : {}),
      },
    ],
  };
}

/** Overnight HRV along the period, drawn with ECharts. */
@Component({
  selector: 'app-hrv-trend',
  imports: [Chart],
  template: `<app-chart [option]="option()" [label]="ariaLabel()" height="10rem" />`,
})
export class HrvTrend {
  readonly values = input.required<readonly (number | null)[]>();
  /** The day of each value, to name it in the tooltip. */
  readonly dates = input.required<readonly string[]>();
  readonly low = input<number | null>();
  readonly high = input<number | null>();
  readonly weeklyAvg = input<number | null>();

  protected readonly ariaLabel = computed(() => {
    const present = this.values().filter((v): v is number => v !== null);
    return present.length === 0
      ? 'HRV notturno: nessun dato'
      : `HRV notturno: da ${present[0]} a ${present.at(-1)} ms`;
  });

  protected readonly option = computed(() => {
    const low = this.low() ?? null;
    const high = this.high() ?? null;
    return hrvOption(
      this.values(),
      this.dates(),
      low !== null && high !== null ? { low, high } : null,
      this.weeklyAvg() ?? null,
    );
  });
}
