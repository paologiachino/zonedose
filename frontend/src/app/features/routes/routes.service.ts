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
  /** What kind of ride, ski or walk (a Garmin type, as in the activities); null when not said. */
  type: string | null;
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

/** Where a value was measured. */
export interface Measured {
  unit: string;
  station: {
    id: number;
    name: string;
    elevation_m: number | null;
    /** Null from an older weather service. */
    latitude: number | null;
    longitude: number | null;
  };
  distance_km: number;
  /** The station's elevation less the place's; null when one is not known. */
  elevation_difference_m: number | null;
}

export interface CurrentValue extends Measured {
  value: number;
  measured_at: string;
}

/** A period ends with its last measured hour, which can be well before now. */
export interface MeasuredPeriod extends Measured {
  first_measured_at: string;
  last_measured_at: string;
}

export interface PeriodConditions {
  temperature: (MeasuredPeriod & { min: number; max: number; hours: number }) | null;
  /** `hours`: how many of the period were measured. */
  precipitation: (MeasuredPeriod & { total: number; hours: number }) | null;
  snow_depth_change: (MeasuredPeriod & { value: number }) | null;
}

/** A place of a route and what was measured near it. Null is "no data", never zero. */
export interface PlaceConditions {
  /** More than one when they are close, as on a loop. */
  roles: ('start' | 'highest' | 'finish')[];
  from_start_m: number;
  elevation_m: number | null;
  current: {
    /** °C, %, cm, m/s, degrees and mm. */
    temperature: CurrentValue | null;
    humidity: CurrentValue | null;
    snow_depth: CurrentValue | null;
    wind_speed: CurrentValue | null;
    wind_direction: CurrentValue | null;
    precipitation: CurrentValue | null;
  };
  last_24_hours: PeriodConditions;
  last_72_hours: PeriodConditions;
}

/**
 * GET /api/routes/{id}/conditions, and the same of an activity: the places in the order met,
 * and whose data they are.
 */
export interface RouteConditions {
  /** Whether a station can be read again now. */
  can_read_stations: boolean;
  /** The website of the weather service, ending with a slash; null without one. */
  site_url: string | null;
  source: { name: string; url: string; licence: string; note: string };
  points: PlaceConditions[];
}

/** POST /api/routes/stations/{id}/read: when it was read; not now if it was less than an hour ago. */
export interface StationReading {
  read: boolean;
  read_at: string;
}

export interface NewRoute {
  /** The text of the GPX file. */
  gpx: string;
  sport: RouteSport;
  /** One of those of the sport. */
  type?: string;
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

  /** The weather measured near a route; null where there is no weather service. */
  conditions(id: number): Promise<RouteConditions | null> {
    return firstValueFrom(this.http.get<RouteConditions | null>(`${BASE}/${id}/conditions`));
  }

  /** The weather of now near an activity already done; null where there is no weather service. */
  activityConditions(id: number): Promise<RouteConditions | null> {
    return firstValueFrom(
      this.http.get<RouteConditions | null>(`/api/garmin/activities/${id}/conditions`),
    );
  }

  /** Has a station read from the source now, which can take some seconds. */
  readStation(id: number): Promise<StationReading> {
    return firstValueFrom(this.http.post<StationReading>(`${BASE}/stations/${id}/read`, null));
  }

  import(route: NewRoute): Promise<PlannedRouteDetail> {
    return firstValueFrom(this.http.post<PlannedRouteDetail>(BASE, route));
  }

  /** Without a type, another sport takes away the one there was; an empty one takes it away too. */
  update(
    id: number,
    changes: { name?: string; sport?: RouteSport; type?: string },
  ): Promise<PlannedRoute> {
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
