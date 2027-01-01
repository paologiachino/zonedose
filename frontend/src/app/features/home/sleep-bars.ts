import { Component, computed, input } from '@angular/core';

import { Chart } from '../../shared/charts/chart';
import { ChartOption } from '../../shared/charts/chart-renderer';
import {
  CORAL,
  CORAL_SOFT,
  MUTED_ON_NAVY,
  SLEEP_AWAKE,
  SLEEP_REM,
  WHITE,
  withAlpha,
} from '../../shared/charts/palette';
import { hoursMinutes, shortDate } from './daily-summary';

export interface SleepNight {
  date: string;
  deep_s: number | null;
  light_s: number | null;
  rem_s: number | null;
  awake_s: number | null;
}

/** Stage order from the bottom of the bar up, with its colour on the navy band and legend swatch. */
const STAGES = [
  { key: 'deep_s', colour: CORAL, swatch: 'bg-coral', label: 'profondo' },
  { key: 'light_s', colour: CORAL_SOFT, swatch: 'bg-coral-soft', label: 'leggero' },
  { key: 'rem_s', colour: SLEEP_REM, swatch: 'bg-sleep-rem', label: 'REM' },
  { key: 'awake_s', colour: SLEEP_AWAKE, swatch: 'bg-sleep-awake', label: 'sveglio' },
] as const;

/**
 * Sleep stages per night as stacked bars. A night without data keeps its
 * (empty) slot so days stay aligned.
 */
export function sleepOption(nights: readonly SleepNight[]): ChartOption {
  return {
    animation: false,
    grid: { left: 36, right: 8, top: 8, bottom: 24 },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: (params: unknown) => {
        const [point] = params as { dataIndex: number }[];
        const night = nights[point?.dataIndex ?? -1];
        if (!night) {
          return '';
        }
        const stages = STAGES.filter((s) => night[s.key] !== null).map(
          (s) => `${s.label} ${hoursMinutes(night[s.key])}`,
        );
        return [shortDate(night.date), ...(stages.length > 0 ? stages : ['nessun dato'])].join(
          '<br>',
        );
      },
    },
    xAxis: {
      type: 'category',
      data: nights.map((n) => n.date),
      axisLabel: { formatter: (date: string) => shortDate(date), color: MUTED_ON_NAVY },
      axisLine: { lineStyle: { color: withAlpha(WHITE, 0.15) } },
      axisTick: { show: false },
    },
    yAxis: {
      type: 'value',
      // ticks every two hours: ECharts' own decimal ticks would land between hours
      interval: 7200,
      axisLabel: {
        formatter: (s: number) => `${Math.round(s / 3600)} h`,
        color: MUTED_ON_NAVY,
      },
      splitLine: { lineStyle: { color: withAlpha(WHITE, 0.08) } },
    },
    series: STAGES.map((stage) => ({
      type: 'bar',
      name: stage.label,
      stack: 'sleep',
      barCategoryGap: '30%',
      itemStyle: { color: stage.colour },
      data: nights.map((n) => n[stage.key]),
    })),
  };
}

/** Sleep stages per night, drawn with ECharts; the legend is plain HTML. */
@Component({
  selector: 'app-sleep-bars',
  imports: [Chart],
  template: `
    <ul class="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs font-semibold text-muted-on-navy">
      @for (stage of stages; track stage.label) {
        <li class="flex items-center gap-1.5">
          <span class="h-2.5 w-2.5 rounded-[3px]" [class]="stage.swatch"></span>{{ stage.label }}
        </li>
      }
    </ul>
    <app-chart [option]="option()" [label]="ariaLabel()" height="12rem" />
  `,
})
export class SleepBars {
  readonly nights = input.required<readonly SleepNight[]>();

  protected readonly stages = STAGES;

  /** Counts the nights with any stage measured, not the calendar days. */
  protected readonly ariaLabel = computed(() => {
    const count = this.nights().filter((n) => STAGES.some((s) => n[s.key] !== null)).length;
    return `Sonno per notte, ${count} ${count === 1 ? 'notte' : 'notti'}`;
  });

  protected readonly option = computed(() => sleepOption(this.nights()));
}
