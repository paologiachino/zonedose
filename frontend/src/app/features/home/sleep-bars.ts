import { Component, computed, input } from '@angular/core';

/** Drawing area of the chart, in its own units (it scales to the width). */
const WIDTH = 400;
const HEIGHT = 140;
/** Share of each night's slot the bar fills; the rest is the gap between bars. */
const BAR_SHARE = 0.7;

export interface SleepNight {
  date: string;
  deep_s: number | null;
  light_s: number | null;
  rem_s: number | null;
  awake_s: number | null;
}

/** Stage order from the bottom of the bar up, with its Tailwind fill. */
const STAGES = [
  { key: 'deep_s', fill: 'fill-navy', swatch: 'bg-navy', label: 'profondo' },
  { key: 'light_s', fill: 'fill-navy/35', swatch: 'bg-navy/35', label: 'leggero' },
  { key: 'rem_s', fill: 'fill-navy/70', swatch: 'bg-navy/70', label: 'REM' },
  { key: 'awake_s', fill: 'fill-coral', swatch: 'bg-coral', label: 'sveglio' },
] as const;

/**
 * Sleep stages per night as stacked bars, in plain SVG, scaled to the longest
 * night. A night without data keeps its (empty) slot so days stay aligned.
 * The legend is plain HTML so it reads and tests without the SVG.
 */
@Component({
  selector: 'app-sleep-bars',
  template: `
    <svg
      [attr.viewBox]="'0 0 ' + width + ' ' + height"
      class="h-auto w-full"
      role="img"
      [attr.aria-label]="ariaLabel()"
    >
      @for (night of bars(); track night.date) {
        <g>
          @for (seg of night.segments; track seg.label) {
            <rect
              [attr.x]="night.x"
              [attr.y]="seg.y"
              [attr.width]="night.width"
              [attr.height]="seg.height"
              [class]="seg.fill"
            />
          }
        </g>
      }
    </svg>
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

  protected readonly width = WIDTH;
  protected readonly height = HEIGHT;
  protected readonly stages = STAGES;

  /** Counts the nights with any stage measured, not the calendar days. */
  protected readonly ariaLabel = computed(() => {
    const count = this.nights().filter((n) => STAGES.some((s) => n[s.key] !== null)).length;
    return `Sonno per notte, ${count} ${count === 1 ? 'notte' : 'notti'}`;
  });

  protected readonly bars = computed(() => {
    const nights = this.nights();
    const totals = nights.map((n) => STAGES.reduce((sum, s) => sum + (n[s.key] ?? 0), 0));
    const longest = Math.max(0, ...totals);
    const slot = nights.length > 0 ? WIDTH / nights.length : 0;
    const barWidth = slot * BAR_SHARE;
    return nights.map((night, i) => {
      let top = HEIGHT;
      const segments = STAGES.flatMap((stage) => {
        const seconds = night[stage.key] ?? 0;
        if (seconds <= 0 || longest === 0) {
          return [];
        }
        const height = (seconds / longest) * HEIGHT;
        top -= height;
        return [{ label: stage.label, fill: stage.fill, y: top, height }];
      });
      return { date: night.date, x: i * slot + (slot - barWidth) / 2, width: barWidth, segments };
    });
  });
}
