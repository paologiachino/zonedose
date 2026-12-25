import type {
  Measured,
  PlaceConditions,
  PlannedRoute,
  PlannedRouteDetail,
  RouteConditions,
  RouteSegment,
} from '../app/features/routes/routes.service';

/** Synthetic planned routes for the tests: 4.4 km with 50 m of climbing. */
export function plannedRoute(changes: Partial<PlannedRoute> = {}): PlannedRoute {
  return {
    id: 3,
    name: 'Synthetic tour',
    sport: 'cycling',
    type: null,
    length_m: 4448,
    gain_m: 50,
    loss_m: 20,
    imported_at: '2026-12-24T08:00:00Z',
    ...changes,
  };
}

export function routeSegment(changes: Partial<RouteSegment> = {}): RouteSegment {
  return {
    id: 7,
    name: 'Synthetic climb',
    kind: 'climb',
    length_m: 1100,
    average_grade: 4.5,
    passes: 2,
    best_s: 302,
    from_m: 1000,
    to_m: 2100,
    from: 0,
    to: 1,
    ...changes,
  };
}

export function plannedRouteDetail(changes: Partial<PlannedRouteDetail> = {}): PlannedRouteDetail {
  return {
    ...plannedRoute(),
    coordinates: [
      [7.25, 45.5],
      [7.25, 45.52],
      [7.25, 45.54],
    ],
    distance_m: [0, 2224, 4448],
    altitude_m: [600, 650, 630],
    segments: [routeSegment()],
    ...changes,
  };
}

/** Where a made-up value was measured. */
export function measured(changes: Partial<Measured> = {}): Measured {
  return {
    unit: '',
    station: {
      id: 1,
      name: 'Synthetic station',
      elevation_m: 630,
      latitude: 45.51,
      longitude: 7.27,
    },
    distance_km: 2.1,
    elevation_difference_m: 30,
    ...changes,
  };
}

/** A place where nothing was measured, but for what is given. */
export function placeConditions(changes: Partial<PlaceConditions> = {}): PlaceConditions {
  return {
    roles: ['start'],
    from_start_m: 0,
    elevation_m: 580,
    current: {
      temperature: null,
      humidity: null,
      snow_depth: null,
      wind_speed: null,
      wind_direction: null,
      precipitation: null,
    },
    last_24_hours: { temperature: null, precipitation: null, snow_depth_change: null },
    last_72_hours: { temperature: null, precipitation: null, snow_depth_change: null },
    ...changes,
  };
}

export function routeConditions(
  points: PlaceConditions[],
  can_read_stations = false,
): RouteConditions {
  return {
    can_read_stations,
    site_url: 'https://weather-site.test/',
    source: {
      name: 'Synthetic source',
      url: 'https://source.test/',
      licence: 'CC BY 4.0',
      note: 'The data are not validated.',
    },
    points,
  };
}
