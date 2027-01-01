import type { LayerSpecification } from 'maplibre-gl';

import { NAVY } from '../../shared/charts/palette';
import type { PlannedRouteDetail } from './routes.service';

type Line = readonly [number, number][];

/**
 * The stretches where a route goes back over a way it has already gone, the other way round. Only
 * the same places count, as the routing engine and a planning site write them: two roads side by
 * side are two roads. A way gone twice in the same direction is a lap, not a way back. A line that
 * `returning` says is of the way back counts whole, with its detours.
 */
export function waysBack(
  lines: readonly Line[],
  returning: readonly boolean[] = [],
): [number, number][][] {
  const gone = new Set<string>();
  const found: [number, number][][] = [];
  let run: [number, number][] | null = null;
  for (const [n, line] of lines.entries()) {
    for (let i = 1; i < line.length; i++) {
      const [from, to] = [line[i - 1], line[i]];
      if (from[0] === to[0] && from[1] === to[1]) {
        // Standing still
        continue;
      }
      if (returning[n] || gone.has(`${to} ${from}`)) {
        const last = run?.at(-1);
        if (run && last?.[0] === from[0] && last[1] === from[1]) {
          run.push(to);
        } else {
          run = [from, to];
          found.push(run);
        }
      } else {
        run = null;
      }
      gone.add(`${from} ${to}`);
    }
  }
  return found;
}

/** The same for a saved route: a drawn one knows which of its legs are of the way back. */
export function routeWaysBack({
  coordinates,
  drawing,
}: Pick<PlannedRouteDetail, 'coordinates' | 'drawing'>): [number, number][][] {
  const ends = drawing?.slice(1) ?? [];
  return ends.length > 0
    ? waysBack(
        ends.map(({ at }, i) => coordinates.slice(drawing![i].at, at + 1)),
        ends.map((p) => p.back ?? false),
      )
    : waysBack([coordinates]);
}

/** Navy stripes over the line of a route, as wide as it is, from a source named "back". */
export function wayBackLayer(width: number): LayerSpecification {
  return {
    id: 'back',
    type: 'line',
    source: 'back',
    layout: { 'line-join': 'round' },
    // In widths of the line
    paint: { 'line-color': NAVY, 'line-width': width, 'line-dasharray': [1.6, 2.4] },
  };
}

/** What the source of the stripes holds. */
export function wayBackData(back: readonly Line[]) {
  return {
    type: 'Feature' as const,
    properties: {},
    geometry: {
      type: 'MultiLineString' as const,
      coordinates: back.map((line) => line.map((place) => [...place])),
    },
  };
}
