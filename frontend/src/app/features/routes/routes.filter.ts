/** Which planned routes to show, kept pure for the tests. */

import type { ParamMap } from '@angular/router';

import { matches } from '../../shared/search';
import type { ChipOption } from '../../shared/ui/chip-group';
import { ROUTE_SPORT_LABELS, ROUTE_SPORTS, ROUTE_TYPES } from './routes.format';
import type { PlannedRoute, RouteSport } from './routes.service';

/** The filters as the address keeps them, so they survive opening a route and coming back. */
export interface RoutesQuery {
  q: string;
  sport: RouteSport | '';
  /** One of those of the sport, or NO_TYPE. */
  type: string;
}

/** The routes whose type was not said: '' is every type. */
export const NO_TYPE = 'none';

/** What the address asks for; a sport or a type that does not exist is no filter. */
export function readQuery(params: ParamMap): RoutesQuery {
  const sport = ROUTE_SPORTS.find((s) => s === params.get('sport')) ?? '';
  const type = params.get('type') ?? '';
  const exists = sport !== '' && kindsOf(sport).some((kind) => kind.value === type);
  return { q: params.get('q') ?? '', sport, type: exists ? type : '' };
}

export function filterRoutes(routes: readonly PlannedRoute[], query: RoutesQuery): PlannedRoute[] {
  return routes.filter(
    (r) =>
      (!query.sport || r.sport === query.sport) &&
      (!query.type || typeOf(r) === query.type) &&
      matches(r.name, query.q.trim()),
  );
}

/** Every sport (''), then those of the person's routes, with how many each has. */
export function sportOptions(routes: readonly PlannedRoute[]): ChipOption[] {
  const sports = ROUTE_SPORTS.map((value) => ({
    value,
    label: ROUTE_SPORT_LABELS[value],
    sport: value,
    count: routes.filter((r) => r.sport === value).length,
  }));
  return [{ value: '', label: 'Tutti', count: routes.length }, ...sports.filter((s) => s.count)];
}

/** Every type (''), then those of the sport's routes; none when there is no choice to make. */
export function typeOptions(routes: readonly PlannedRoute[], sport: RouteSport | ''): ChipOption[] {
  if (!sport) {
    return [];
  }
  const ofSport = routes.filter((r) => r.sport === sport);
  const types = kindsOf(sport)
    .map((kind) => ({ ...kind, count: ofSport.filter((r) => typeOf(r) === kind.value).length }))
    .filter((kind) => kind.count);
  return types.length > 1
    ? [{ value: '', label: 'Tutti i tipi', count: ofSport.length }, ...types]
    : [];
}

function typeOf(route: PlannedRoute): string {
  return route.type ?? NO_TYPE;
}

function kindsOf(sport: RouteSport): ChipOption[] {
  return [
    ...ROUTE_TYPES[sport].map((kind) => ({ ...kind, sport, type: String(kind.value) })),
    { value: NO_TYPE, label: 'Non indicato' },
  ];
}
