import { Component, computed, input } from '@angular/core';

/** Drawing area of the sparkline, in its own units (it scales to the width). */
const WIDTH = 120;
const HEIGHT = 30;
/** Keeps the 2px line and the r=2.5 end dot inside the viewBox. */
const MARGIN = 3;

/** One point of a series on a drawing area. */
interface Point {
  x: number;
  y: number;
}

/**
 * Maps a series to points on a `width` x `height` area, skipping gaps (null).
 * The y range is the series' own unless `min`/`max` widen it; x spreads the
 * entries evenly, so one entry per calendar day keeps days evenly spaced.
 */
export function seriesPoints(
  values: readonly (number | null)[],
  width: number,
  height: number,
  xMargin: number,
  yMargin: number,
  min: number,
  max: number,
): (Point | null)[] {
  const ySpan = max - min || 1;
  const xStep = values.length > 1 ? (width - 2 * xMargin) / (values.length - 1) : 0;
  return values.map((v, i) =>
    v === null
      ? null
      : { x: xMargin + i * xStep, y: yMargin + (1 - (v - min) / ySpan) * (height - 2 * yMargin) },
  );
}

/** The SVG path through the points: a new segment ("M") after every gap;
 * an isolated point is a zero-length segment so it still shows. */
export function pointsPath(points: readonly (Point | null)[]): string {
  let path = '';
  points.forEach((p, i) => {
    if (p === null) {
      return;
    }
    const at = `${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
    if (points[i - 1]) {
      path += `L${at}`;
    } else {
      path += `M${at}`;
      // A zero-length segment: the round line cap draws an isolated point as a dot
      if (!points[i + 1]) {
        path += `L${at}`;
      }
    }
  });
  return path;
}

/**
 * A tiny trend line for a dashboard card, in plain SVG. Gaps where the day has
 * no value; a coral dot marks the last present point. With fewer than two
 * points there is nothing to draw, so only the empty frame stays.
 */
@Component({
  selector: 'app-sparkline',
  template: `
    <svg
      [attr.viewBox]="'0 0 ' + width + ' ' + height"
      class="h-auto w-full"
      role="img"
      [attr.aria-label]="label()"
    >
      @if (drawn(); as d) {
        <path
          [attr.d]="d.path"
          fill="none"
          class="stroke-navy"
          stroke-width="2"
          stroke-linejoin="round"
          stroke-linecap="round"
        />
        <circle [attr.cx]="d.last.x" [attr.cy]="d.last.y" r="2.5" class="fill-coral" />
      }
    </svg>
  `,
})
export class Sparkline {
  readonly values = input.required<readonly (number | null)[]>();
  readonly label = input.required<string>();

  protected readonly width = WIDTH;
  protected readonly height = HEIGHT;

  protected readonly drawn = computed(() => {
    const present = this.values().filter((v): v is number => v !== null);
    if (present.length < 2) {
      return null;
    }
    const points = seriesPoints(
      this.values(),
      WIDTH,
      HEIGHT,
      MARGIN,
      MARGIN,
      Math.min(...present),
      Math.max(...present),
    );
    const last = points.filter((p) => p !== null).at(-1);
    return last ? { path: pointsPath(points), last } : null;
  });
}
