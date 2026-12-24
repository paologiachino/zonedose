import type {
  PlannedRoute,
  PlannedRouteDetail,
  RouteSegment,
} from '../app/features/routes/routes.service';

/** Synthetic planned routes for the tests: 4.4 km with 50 m of climbing. */
export function plannedRoute(changes: Partial<PlannedRoute> = {}): PlannedRoute {
  return {
    id: 3,
    name: 'Synthetic tour',
    sport: 'cycling',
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
