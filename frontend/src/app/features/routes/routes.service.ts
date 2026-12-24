import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import type { Segment, SegmentSport } from '../segments/segments.service';

/** The sports a route can have (RouteSports in the backend): `other` has no segments. */
export type RouteSport = SegmentSport | 'other';

/** One item of GET /api/routes: the user's own, never anyone else's. */
export interface PlannedRoute {
  id: number;
  name: string;
  sport: RouteSport;
  length_m: number;
  /** Null when the file had no altitudes, like the loss. */
  gain_m: number | null;
  loss_m: number | null;
  imported_at: string;
}

/** A segment the route covers from end to end, and where. */
export interface RouteSegment {
  id: number;
  name: string;
  kind: Segment['kind'];
  length_m: number;
  /** Percent. */
  average_grade: number | null;
  passes: number;
  best_s: number | null;
  /** The stretch, in metres from the start of the route. */
  from_m: number;
  to_m: number;
  /** The stretch, as positions in the route's coordinates. */
  from: number;
  to: number;
}

/** GET /api/routes/{id}: the line, point by point, and the segments in the order met. */
export interface PlannedRouteDetail extends PlannedRoute {
  /** [longitude, latitude], as in GeoJSON. */
  coordinates: [number, number][];
  distance_m: number[];
  altitude_m: (number | null)[];
  segments: RouteSegment[];
}

export interface NewRoute {
  /** The text of the GPX file. */
  gpx: string;
  sport: RouteSport;
  /** Without it, the name in the file. */
  name?: string;
}

const BASE = '/api/routes';

function isMissing(error: unknown): boolean {
  return error instanceof HttpErrorResponse && error.status === 404;
}

/** The user's planned routes, imported from GPX files. */
@Injectable({ providedIn: 'root' })
export class RoutesService {
  private readonly http = inject(HttpClient);

  /** The latest imported first. */
  list(): Promise<PlannedRoute[]> {
    return firstValueFrom(this.http.get<PlannedRoute[]>(BASE));
  }

  /** One route, or null when there is none with that id. */
  async get(id: number): Promise<PlannedRouteDetail | null> {
    try {
      return await firstValueFrom(this.http.get<PlannedRouteDetail>(`${BASE}/${id}`));
    } catch (error) {
      if (isMissing(error)) {
        return null;
      }
      throw error;
    }
  }

  import(route: NewRoute): Promise<PlannedRouteDetail> {
    return firstValueFrom(this.http.post<PlannedRouteDetail>(BASE, route));
  }

  update(id: number, changes: { name?: string; sport?: RouteSport }): Promise<PlannedRoute> {
    return firstValueFrom(this.http.patch<PlannedRoute>(`${BASE}/${id}`, changes));
  }

  /** Deletes a route; one already gone is fine. */
  async delete(id: number): Promise<void> {
    try {
      await firstValueFrom(this.http.delete<void>(`${BASE}/${id}`));
    } catch (error) {
      if (!isMissing(error)) {
        throw error;
      }
    }
  }
}
