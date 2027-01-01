import { Component, computed, input } from '@angular/core';

/** Drawing area of the sparkline, in its own units (it scales to the width). */
const WIDTH = 200;
const HEIGHT = 36;
/** Keeps the 2.5px line, with its round caps, inside the viewBox. */
const MARGIN = 2;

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
  const ySpan = max - min;
  const xStep = values.length > 1 ? (width - 2 * xMargin) / (values.length - 1) : 0;
  // A flat series has no range to spread over: it runs across the middle
  const yOf = (v: number) =>
    ySpan === 0 ? height / 2 : yMargin + (1 - (v - min) / ySpan) * (height - 2 * yMargin);
  return values.map((v, i) => (v === null ? null : { x: xMargin + i * xStep, y: yOf(v) }));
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
 * The soft area under the line: one closed shape per run of present points,
 * down to `baseline`. A gap ends the shape, so the area never bridges a
 * missing day; a lone point has no width, so it gets no area.
 */
export function areaPath(points: readonly (Point | null)[], baseline: number): string {
  const runs: Point[][] = [[]];
  for (const p of points) {
    if (p === null) {
      runs.push([]);
    } else {
      runs[runs.length - 1].push(p);
    }
  }
  const at = (x: number, y: number) => `${x.toFixed(1)} ${y.toFixed(1)}`;
  return runs
    .filter((run) => run.length > 1)
    .map(
      (run) =>
        `M${at(run[0].x, baseline)}` +
        run.map((p) => `L${at(p.x, p.y)}`).join('') +
        `L${at(run[run.length - 1].x, baseline)}Z`,
    )
    .join('');
}

/**
 * A tiny trend line for a recovery card on the navy band, in plain SVG: a
 * coral line over a coral area. Gaps where the day has no value. With fewer
 * than two points there is nothing to draw, so only the empty frame stays.
 */
@Component({
  selector: 'app-sparkline',
  template: `
    <svg
      [attr.viewBox]="'0 0 ' + width + ' ' + height"
      preserveAspectRatio="none"
      class="h-9 w-full"
      role="img"
      [attr.aria-label]="label()"
    >
      @if (drawn(); as d) {
        <path [attr.d]="d.area" class="fill-coral" fill-opacity="0.16" stroke="none" />
        <path
          [attr.d]="d.path"
          fill="none"
          class="stroke-coral"
          stroke-width="2.5"
          stroke-linejoin="round"
          stroke-linecap="round"
        />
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
    return { path: pointsPath(points), area: areaPath(points, HEIGHT) };
  });
}
