import { Component, computed, input } from '@angular/core';

import { Chart } from '../../shared/charts/chart';
import { ChartOption } from '../../shared/charts/chart-renderer';
import { CORAL, NAVY, withAlpha } from '../../shared/charts/palette';
import { hoursMinutes, shortDate } from './daily-summary';

export interface SleepNight {
  date: string;
  deep_s: number | null;
  light_s: number | null;
  rem_s: number | null;
  awake_s: number | null;
}

/** Stage order from the bottom of the bar up, with its colour and legend swatch. */
const STAGES = [
  { key: 'deep_s', colour: NAVY, swatch: 'bg-navy', label: 'profondo' },
  { key: 'light_s', colour: withAlpha(NAVY, 0.35), swatch: 'bg-navy/35', label: 'leggero' },
  { key: 'rem_s', colour: withAlpha(NAVY, 0.7), swatch: 'bg-navy/70', label: 'REM' },
  { key: 'awake_s', colour: CORAL, swatch: 'bg-coral', label: 'sveglio' },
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
      axisLabel: { formatter: (date: string) => shortDate(date), color: withAlpha(NAVY, 0.6) },
      axisLine: { lineStyle: { color: withAlpha(NAVY, 0.2) } },
      axisTick: { show: false },
    },
    yAxis: {
      type: 'value',
      // ticks every two hours: ECharts' own decimal ticks would land between hours
      interval: 7200,
      axisLabel: {
        formatter: (s: number) => `${Math.round(s / 3600)} h`,
        color: withAlpha(NAVY, 0.6),
      },
      splitLine: { lineStyle: { color: withAlpha(NAVY, 0.06) } },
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
    <app-chart [option]="option()" [label]="ariaLabel()" height="12rem" />
    <ul class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-navy/60">
      @for (stage of stages; track stage.label) {
        <li class="flex items-center gap-1.5">
          <span class="h-2 w-2 rounded-sm" [class]="stage.swatch"></span>{{ stage.label }}
        </li>
      }
    </ul>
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
