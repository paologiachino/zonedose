import { Component, computed, input, output } from '@angular/core';

import { Chart } from '../../shared/charts/chart';
import { ChartOption } from '../../shared/charts/chart-renderer';
import { CORAL, NAVY, withAlpha } from '../../shared/charts/palette';
import { shortDate } from '../home/daily-summary';

/**
 * One value per day, with the open day in coral. Transparent columns as tall
 * as the chart take the clicks: a dot is too small a target, and a day
 * without a value would have none.
 */
export function trendOption(
  dates: readonly string[],
  values: readonly (number | null)[],
  day: string,
  unit: string,
): ChartOption {
  const present = values.filter((v): v is number => v !== null);
  const min = present.length > 0 ? Math.max(0, Math.floor(Math.min(...present) - 3)) : 0;
  const max = present.length > 0 ? Math.ceil(Math.max(...present) + 3) : 1;
  return {
    animation: false,
    grid: { left: 36, right: 8, top: 8, bottom: 24 },
    tooltip: {
      trigger: 'axis',
      formatter: (params: unknown) => {
        const index = (params as { dataIndex: number }[])[0]?.dataIndex ?? -1;
        if (!dates[index]) {
          return '';
        }
        const value = values[index];
        return `${shortDate(dates[index])}: ${value === null ? '—' : [value, unit].filter((v) => v !== '').join(' ')}`;
      },
    },
    xAxis: {
      type: 'category',
      data: [...dates],
      axisLabel: {
        formatter: (date: string) => shortDate(date),
        color: withAlpha(NAVY, 0.6),
        hideOverlap: true,
      },
      axisLine: { lineStyle: { color: withAlpha(NAVY, 0.2) } },
      axisTick: { show: false },
    },
    yAxis: {
      type: 'value',
      min,
      max,
      axisLabel: { color: withAlpha(NAVY, 0.6) },
      splitLine: { lineStyle: { color: withAlpha(NAVY, 0.06) } },
    },
    series: [
      {
        type: 'line',
        data: values.map((value, i) =>
          dates[i] === day && value !== null
            ? { value, symbolSize: 11, itemStyle: { color: CORAL } }
            : value,
        ),
        connectNulls: false,
        symbol: 'circle',
        showAllSymbol: true,
        symbolSize: 5,
        lineStyle: { color: withAlpha(NAVY, 0.5), width: 2 },
        itemStyle: { color: NAVY },
        // Above the columns
        z: 3,
        silent: true,
      },
      {
        type: 'bar',
        data: values.map(() => max),
        barCategoryGap: '0%',
        itemStyle: { color: 'transparent' },
        emphasis: { itemStyle: { color: withAlpha(NAVY, 0.06) } },
      },
    ],
  };
}

/** A measure over 30 days; a click on a day opens it. */
@Component({
  selector: 'app-day-trend',
  imports: [Chart],
  template: `<app-chart
    [option]="option()"
    [label]="label()"
    height="11rem"
    [events]="['click']"
    (chartEvent)="pick($event.params)"
  />`,
})
export class DayTrend {
  readonly dates = input.required<readonly string[]>();
  readonly values = input.required<readonly (number | null)[]>();
  /** The open day. */
  readonly day = input.required<string>();
  readonly title = input.required<string>();
  readonly unit = input.required<string>();
  readonly picked = output<string>();

  protected readonly option = computed(() =>
    trendOption(this.dates(), this.values(), this.day(), this.unit()),
  );

  protected readonly label = computed(() => {
    const count = this.values().filter((v) => v !== null).length;
    return `${this.title()}: ${count} giorni con un valore su ${this.dates().length}`;
  });

  protected pick(params: unknown): void {
    const date = this.dates()[(params as { dataIndex: number }).dataIndex];
    if (date) {
      this.picked.emit(date);
    }
  }
}
