/** A route to plan that starts from a line already there: an activity, a segment or a route. */

import { inject, Injectable } from '@angular/core';

import { GarminService, Sport } from '../../garmin/garmin.service';
import { SegmentsService } from '../../segments/segments.service';
import { MAX_ROUTE_NAME, ROUTE_TYPES } from '../routes.format';
import { DrawnPoint, PlannedRouteDetail, RoutesService, RouteSport } from '../routes.service';

/** What the planner needs of a route to open it. */
export type Tour = Pick<
  PlannedRouteDetail,
  'name' | 'sport' | 'type' | 'coordinates' | 'altitude_m' | 'drawing'
>;

/** Where the line comes from; also the name of the parameter in the address of the planner. */
export type TourKind = 'activity' | 'segment' | 'route';

export interface TourSource {
  kind: TourKind;
  id: number;
}

/** Enough to change a stretch and leave the others, and few enough for the list. */
const MAX_TOUR_POINTS = 20;
/**
 * A bend less than this from the straight way between two points is not worth a point: a
 * hundredth of the line, within these limits.
 */
const BEND_M = { least: 50, most: 250 };
/** Along the line: the engine takes no more than 100 km between two points. */
const MAX_STRETCH_M = 50_000;

const METRES_PER_DEGREE = 111_195;

interface Stretch {
  from: number;
  to: number;
  /** Where it would be divided, and how much it needs it. */
  middle: number;
  need: number;
}

/**
 * The positions in the line of the points to change it with: its ends and its main bends, the one
 * farthest from the straight way first (Douglas-Peucker, up to a number of points). Between them
 * the line stays as it is.
 */
export function tourPoints(line: readonly (readonly [number, number])[]): number[] {
  if (line.length < 2) {
    return [];
  }
  const scale = Math.cos((line[0][1] * Math.PI) / 180);
  const x = line.map(([lon]) => lon * scale * METRES_PER_DEGREE);
  const y = line.map(([, lat]) => lat * METRES_PER_DEGREE);
  const along = [0];
  for (let i = 1; i < line.length; i++) {
    along.push(along[i - 1] + Math.hypot(x[i] - x[i - 1], y[i] - y[i - 1]));
  }

  const stretch = (from: number, to: number): Stretch => {
    if (along[to] - along[from] > MAX_STRETCH_M && to - from > 1) {
      const half = (along[from] + along[to]) / 2;
      let middle = from + 1;
      while (middle < to - 1 && along[middle] < half) {
        middle++;
      }
      return { from, to, middle, need: Infinity };
    }
    const [dx, dy] = [x[to] - x[from], y[to] - y[from]];
    const square = dx * dx + dy * dy;
    let [middle, need] = [from, 0];
    for (let i = from + 1; i < to; i++) {
      const [px, py] = [x[i] - x[from], y[i] - y[from]];
      const t = square > 0 ? Math.min(1, Math.max(0, (px * dx + py * dy) / square)) : 0;
      const far = Math.hypot(px - t * dx, py - t * dy);
      if (far > need) {
        [middle, need] = [i, far];
      }
    }
    return { from, to, middle, need };
  };

  const bend = Math.min(BEND_M.most, Math.max(BEND_M.least, along[along.length - 1] / 100));
  const stretches = [stretch(0, line.length - 1)];
  const divide = (s: Stretch, middle: number) =>
    stretches.splice(stretches.indexOf(s), 1, stretch(s.from, middle), stretch(middle, s.to));
  for (;;) {
    const most = stretches.reduce((a, b) => (b.need > a.need ? b : a));
    if (most.need < bend || (most.need < Infinity && stretches.length >= MAX_TOUR_POINTS - 1)) {
      break;
    }
    divide(most, most.middle);
  }
  // The planner knows a leg by its ends: on laps, two ways between the same places need a point more
  for (let s = twice(line, stretches); s; s = twice(line, stretches)) {
    divide(s, Math.floor((s.from + s.to) / 2));
  }
  return [0, ...stretches.map((s) => s.to)];
}

/** The longer of two stretches with the same ends and not as many places. */
function twice(
  line: readonly (readonly [number, number])[],
  stretches: readonly Stretch[],
): Stretch | null {
  const known = new Map<string, Stretch>();
  for (const s of stretches) {
    const ends = `${line[s.from]} ${line[s.to]}`;
    const other = known.get(ends);
    if (other && other.to - other.from !== s.to - s.from) {
      return s.to - s.from > other.to - other.from ? s : other;
    }
    known.set(ends, s);
  }
  return null;
}

/** By words of Garmin's types: the kinds a route can have, for those with other names. */
const KINDS: readonly [word: string, sport: RouteSport, type: string | null][] = [
  ['trail_running', 'other', 'trail_running'],
  ['running', 'other', 'street_running'],
  ['e_bike', 'cycling', 'e_bike_fitness'],
  ['e_enduro', 'cycling', 'e_bike_fitness'],
  ['downhill_biking', 'cycling', 'mountain_biking'],
  ['enduro_mtb', 'cycling', 'mountain_biking'],
  ['classic_skiing', 'cross_country_skiing', 'cross_country_classic_skiing'],
  ['skate_skiing', 'cross_country_skiing', 'skate_skiing'],
  ['cross_country_skiing', 'cross_country_skiing', null],
  ['backcountry_skiing', 'other', 'backcountry_skiing'],
  ['snow_shoe', 'other', 'snow_shoe'],
  ['hiking', 'hiking', null],
  ['mountaineering', 'hiking', null],
  ['walking', 'other', 'walking'],
];

/** The sport of a route like an activity: routes have fewer. */
export function routeSportOf(
  sport: Sport,
  type: string | null,
): { sport: RouteSport; type: string | null } {
  if (sport === 'cycling' && ROUTE_TYPES.cycling.some((t) => t.value === type)) {
    return { sport, type };
  }
  const kind = KINDS.find(([word]) => type?.includes(word));
  if (kind) {
    return { sport: kind[1], type: kind[2] };
  }
  return { sport: sport === 'cycling' ? 'cycling' : 'other', type: null };
}

const SIMILAR = ' (simile)';

export function similarName(name: string): string {
  return name.slice(0, MAX_ROUTE_NAME - SIMILAR.length).trimEnd() + SIMILAR;
}

@Injectable({ providedIn: 'root' })
export class SimilarTours {
  private readonly garmin = inject(GarminService);
  private readonly segments = inject(SegmentsService);
  private readonly routes = inject(RoutesService);

  /** The tour to start from; null when it is not there, or has no line. */
  async load({ kind, id }: TourSource): Promise<Tour | null> {
    const tour = await this.find(kind, id);
    if (!tour) {
      return null;
    }
    const drawing = tour.drawing ?? drawn(tour.coordinates);
    return drawing.length < 2 ? null : { ...tour, name: similarName(tour.name), drawing };
  }

  private async find(kind: TourKind, id: number): Promise<Tour | null> {
    if (kind === 'route') {
      return this.routes.get(id);
    }
    if (kind === 'segment') {
      const segment = await this.segments.get(id);
      return (
        segment && {
          name: segment.name || 'Segmento',
          sport: segment.sport,
          type: null,
          coordinates: segment.coordinates,
          altitude_m: segment.altitude_m,
          drawing: null,
        }
      );
    }
    const [detail, track] = await Promise.all([this.garmin.activity(id), this.garmin.track(id)]);
    return (
      detail &&
      track && {
        name: detail.activity.name || 'Attività',
        ...routeSportOf(detail.activity.sport, detail.activity.type),
        coordinates: track.coordinates,
        altitude_m: track.altitude_m,
        drawing: null,
      }
    );
  }
}

function drawn(line: Tour['coordinates']): DrawnPoint[] {
  return tourPoints(line).map((at) => ({
    lon: line[at][0],
    lat: line[at][1],
    straight: false,
    at,
  }));
}
