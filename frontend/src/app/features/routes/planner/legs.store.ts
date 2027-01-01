import { HttpErrorResponse } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';

import { trackLength } from '../../activities/format';
import { RoutesService, RouteSport } from '../routes.service';
import type { Waypoint, Waypoints } from './drawing';
import type { Tour } from './similar';
import { DrawnLine, joinLegs, Leg, straightPlaces } from './drawn-line';
import { Terrain } from '../../../shared/map/terrain';

/** Why there is no way: the last three are about the two points, and asking again does not help. */
export type LegFailure = 'unavailable' | 'no_way' | 'outside_area' | 'too_far';

export type LegState =
  { status: 'pending' } | { status: 'ready'; leg: Leg } | { status: 'failed'; why: LegFailure };

/** RouteDrawing in the backend refuses a longer one. */
export const MAX_LEG_M = 100_000;
/** At a time: a change of sport asks for every leg again. */
const MAX_REQUESTS = 4;

interface Wanted {
  key: string;
  from: [number, number];
  to: [number, number];
  straight: boolean;
  /** Asked the other way round: see Waypoint.back. */
  back: boolean;
  sport: RouteSport;
  type: string | null;
}

const PENDING: LegState = { status: 'pending' };

/** What to ask for each leg. */
function questions(points: Waypoints, sport: RouteSport, type: string | null): Wanted[] {
  return points.slice(1).map((end, i) => {
    const back = end.back ?? false;
    const [a, b] = back ? [end, points[i]] : [points[i], end];
    const from: [number, number] = [a.lon, a.lat];
    const to: [number, number] = [b.lon, b.lat];
    // A straight line is the same whatever the sport
    const how = end.straight ? 'straight' : `${sport}/${type ?? ''}`;
    const key = [...from, ...to, how].join(' ');
    return { key, from, to, straight: end.straight, back, sport, type };
  });
}

/** Whether one leg goes over the other the other way round. */
function isReverse({ coordinates: a }: Leg, { coordinates: b }: Leg): boolean {
  return (
    a.length === b.length &&
    a.every(([lon, lat], i) => {
      const other = b[b.length - 1 - i];
      return lon === other[0] && lat === other[1];
    })
  );
}

function reversed({ coordinates, altitude_m }: Leg): Leg {
  return { coordinates: [...coordinates].reverse(), altitude_m: [...altitude_m].reverse() };
}

/**
 * The legs of the route being drawn. Each is kept by its two ends and by what it was asked
 * for: a moved point asks two of them, one put back where it was asks none, and the answer for
 * a place left meanwhile is simply not the one shown.
 */
@Injectable()
export class LegsStore {
  private readonly api = inject(RoutesService);
  private readonly terrain = inject(Terrain);

  private readonly wanted = signal<readonly Wanted[]>([]);
  private readonly known = signal<ReadonlyMap<string, LegState>>(new Map());
  private readonly asking = new Set<string>();

  /** One for each leg, in order. */
  readonly legs = computed<readonly LegState[]>(() =>
    this.wanted().map(({ key, back }) => {
      const found = this.known().get(key) ?? PENDING;
      return back && found.status === 'ready' ? { ...found, leg: reversed(found.leg) } : found;
    }),
  );
  readonly pending = computed(() => this.legs().some((l) => l.status === 'pending'));
  readonly failed = computed(() =>
    this.legs().flatMap((l, leg) => (l.status === 'failed' ? [{ leg, why: l.why }] : [])),
  );
  /** The whole line, once every leg is there. */
  readonly line = computed<DrawnLine | null>(() => {
    const ready = this.legs().flatMap((l) => (l.status === 'ready' ? [l.leg] : []));
    return ready.length > 0 && ready.length === this.legs().length ? joinLegs(ready) : null;
  });

  /** The points of a drawn route, whose legs are then known from its line: nothing to ask. */
  load({ drawing, coordinates, altitude_m, sport, type }: Omit<Tour, 'name'>): Waypoints {
    const drawn = drawing ?? [];
    const legs = drawn.slice(1).map(({ at }, i): Leg => ({
      coordinates: coordinates.slice(drawn[i].at, at + 1),
      altitude_m: altitude_m.slice(drawn[i].at, at + 1),
    }));
    const points = drawn.map(({ lon, lat, straight, back: saved, name }, i): Waypoint => {
      // Routes of before it was saved say it by their line
      const back =
        i > 0 && (saved ?? legs.slice(0, i - 1).some((leg) => isReverse(leg, legs[i - 1])));
      return { id: i + 1, lon, lat, straight, back, ...(name && { name }) };
    });
    this.known.update((known) => {
      const next = new Map(known);
      questions(points, sport, type).forEach(({ key, back }, i) =>
        next.set(key, { status: 'ready', leg: back ? reversed(legs[i]) : legs[i] }),
      );
      return next;
    });
    return points;
  }

  /** The points as they are now. */
  update(points: Waypoints, sport: RouteSport, type: string | null): void {
    this.wanted.set(questions(points, sport, type));
    this.ask();
  }

  /** Asks again for the legs the engine did not answer about. */
  retry(): void {
    this.known.update(
      (known) =>
        new Map([...known].filter(([, l]) => l.status !== 'failed' || l.why !== 'unavailable')),
    );
    this.ask();
  }

  private ask(): void {
    for (const leg of this.wanted()) {
      if (this.asking.size >= MAX_REQUESTS) {
        return;
      }
      if (!this.known().has(leg.key) && !this.asking.has(leg.key)) {
        this.asking.add(leg.key);
        void this.find(leg).then((found) => {
          this.asking.delete(leg.key);
          this.known.update((known) => new Map(known).set(leg.key, found));
          // Only what is still wanted
          this.ask();
        });
      }
    }
  }

  private async find({ from, to, straight, sport, type }: Wanted): Promise<LegState> {
    if (trackLength([from, to]) > MAX_LEG_M) {
      return { status: 'failed', why: 'too_far' };
    }
    if (straight) {
      const coordinates = straightPlaces(from, to);
      const altitude_m = await this.terrain.elevations(coordinates);
      return { status: 'ready', leg: { coordinates, altitude_m } };
    }
    try {
      return { status: 'ready', leg: await this.api.leg({ from, to, sport, type }) };
    } catch (error) {
      const code: unknown =
        error instanceof HttpErrorResponse && error.status === 422 ? error.error?.code : null;
      const why = code === 'no_way' || code === 'outside_area' ? code : 'unavailable';
      return { status: 'failed', why };
    }
  }
}
