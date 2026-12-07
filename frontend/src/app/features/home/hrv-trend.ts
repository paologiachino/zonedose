import { Component, computed, input } from '@angular/core';

import { pointsPath, seriesPoints } from './sparkline';

/** Drawing area of the chart, in its own units (it scales to the width). */
const WIDTH = 400;
const HEIGHT = 140;
const MARGIN = 8;

/**
 * Overnight HRV along the period, in plain SVG: a coral line over a light
 * area, the personal range as a soft band and the weekly average dashed.
 * The y range always includes the band and the average, so neither is clipped.
 */
@Component({
  selector: 'app-hrv-trend',
  template: `
    <svg
      [attr.viewBox]="'0 0 ' + width + ' ' + height"
      class="h-auto w-full"
      role="img"
      [attr.aria-label]="ariaLabel()"
    >
      @if (chart(); as c) {
        @if (c.band; as b) {
          <rect
            x="0"
            [attr.y]="b.y"
            [attr.width]="width"
            [attr.height]="b.height"
            class="fill-navy/5"
          />
        }
        @if (c.avgY !== null) {
          <line
            x1="0"
            [attr.x2]="width"
            [attr.y1]="c.avgY"
            [attr.y2]="c.avgY"
            class="stroke-navy/50"
            stroke-width="1"
            stroke-dasharray="4 3"
            vector-effect="non-scaling-stroke"
          />
        }
        <path [attr.d]="c.area" class="fill-coral/10" />
        <path
          [attr.d]="c.line"
          fill="none"
          class="stroke-coral"
          stroke-width="2.5"
          stroke-linejoin="round"
          stroke-linecap="round"
        />
      }
    </svg>
    @if (firstDate(); as first) {
      <div class="mt-1 flex justify-between text-[11px] text-navy/50">
        <span>{{ first }}</span>
        <span>{{ lastDate() }}</span>
      </div>
    }
  `,
})
export class HrvTrend {
  readonly values = input.required<readonly (number | null)[]>();
  readonly low = input<number | null>();
  readonly high = input<number | null>();
  readonly weeklyAvg = input<number | null>();
  readonly dates = input.required<readonly string[]>();

  protected readonly width = WIDTH;
  protected readonly height = HEIGHT;

  private readonly present = computed(() => this.values().filter((v): v is number => v !== null));

  protected readonly ariaLabel = computed(() => {
    const present = this.present();
    return present.length === 0
      ? 'HRV notturno: nessun dato'
      : `HRV notturno: da ${present[0]} a ${present.at(-1)} ms`;
  });

  protected readonly firstDate = computed(() => this.dates()[0] ?? null);
  protected readonly lastDate = computed(() => this.dates().at(-1) ?? null);

  protected readonly chart = computed(() => {
    const present = this.present();
    if (present.length === 0) {
      return null;
    }
    const low = this.low() ?? null;
    const high = this.high() ?? null;
    const avg = this.weeklyAvg() ?? null;
    const hasBand = low !== null && high !== null;
    const extremes = [...present, ...(hasBand ? [low, high] : []), ...(avg !== null ? [avg] : [])];
    const min = Math.min(...extremes);
    const max = Math.max(...extremes);
    const yOf = (v: number) => seriesPoints([v], 0, HEIGHT, MARGIN, min, max)[0]?.y ?? 0;

    const points = seriesPoints(this.values(), WIDTH, HEIGHT, MARGIN, min, max);
    // One closed shape per run of consecutive points, down to the bottom edge
    const area: string[] = [];
    let run: { x: number; y: number }[] = [];
    for (const p of [...points, null]) {
      if (p) {
        run.push(p);
        continue;
      }
      if (run.length > 1) {
        const first = run[0];
        const last = run[run.length - 1];
        const top = run.map((q) => `L${q.x.toFixed(1)} ${q.y.toFixed(1)}`).join('');
        area.push(`M${first.x.toFixed(1)} ${HEIGHT}${top}L${last.x.toFixed(1)} ${HEIGHT}Z`);
      }
      run = [];
    }

    return {
      line: pointsPath(points),
      area: area.join(''),
      band: hasBand ? { y: yOf(high), height: yOf(low) - yOf(high) } : null,
      avgY: avg !== null ? yOf(avg) : null,
    };
  });
}
