import { Component, computed, input } from '@angular/core';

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
          stroke="#4f46e5"
          stroke-width="1.5"
          vector-effect="non-scaling-stroke"
        />
      </svg>
      <div class="flex justify-between text-xs text-slate-500">
        <span>{{ axis().format(axis().values[0] ?? 0) }}</span>
        <span>{{ axis().format(axis().values.at(-1) ?? 0) }}</span>
      </div>
    </figure>
  `,
})
export class LineChart {
  readonly axis = input.required<Axis>();
  readonly series = input.required<Series>();

  protected readonly width = WIDTH;
  protected readonly ariaLabel = computed(() => `${this.series().label} lungo l'attività`);
  protected readonly height = HEIGHT;

  private readonly bounds = computed(() => {
    const present = this.series().values.filter((v): v is number => v !== null);
    if (present.length === 0) {
      return null;
    }
    return { min: Math.min(...present), max: Math.max(...present) };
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
    linePath(this.axis().values, this.series(), this.bounds()),
  );
}

export function linePath(
  xs: readonly number[],
  series: Pick<Series, 'values' | 'inverted'>,
  bounds: { min: number; max: number } | null,
): string {
  if (!bounds || xs.length === 0) {
    return '';
  }
  const x0 = xs[0];
  const xSpan = (xs.at(-1) ?? x0) - x0 || 1;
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
