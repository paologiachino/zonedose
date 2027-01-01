/** Words of planned routes, kept pure for the tests. */

import { HttpErrorResponse } from '@angular/common/http';

import type { ChipOption } from '../../shared/ui/chip-group';
import { activityTypeLabel } from '../activities/format';
import { SEGMENT_SPORT_LABELS, SEGMENT_SPORTS } from '../segments/segments.format';
import type { SegmentSport } from '../segments/segments.service';
import type { PlannedRoute, RouteSport } from './routes.service';

/** The largest file and the longest name the backend accepts. */
export const MAX_GPX_MEGABYTES = 5;
export const MAX_ROUTE_NAME = 100;

export const ROUTE_SPORTS: readonly RouteSport[] = [...SEGMENT_SPORTS, 'other'];

export const ROUTE_SPORT_LABELS: Record<RouteSport, string> = {
  ...SEGMENT_SPORT_LABELS,
  other: 'Altro',
};

const named = (value: string): ChipOption => ({ value, label: activityTypeLabel(value) });

export const E_BIKE = 'e_bike_fitness';

/** The sport whose segments a route can have; null for one without, and for an e-bike. */
export function routeSegmentSport(
  sport: RouteSport | null,
  type: string | null,
): SegmentSport | null {
  return sport === null || sport === 'other' || type === E_BIKE ? null : sport;
}

/** The kinds of each sport (RouteSports in the backend), named as in the activities. */
export const ROUTE_TYPES: Record<RouteSport, readonly ChipOption[]> = {
  cycling: ['road_biking', 'gravel_cycling', 'mountain_biking', E_BIKE].map(named),
  // Next to the name of the sport, which their full names repeat
  cross_country_skiing: [
    { value: 'cross_country_classic_skiing', label: 'Classico' },
    { value: 'skate_skiing', label: 'Pattinato' },
  ],
  hiking: [],
  other: ['street_running', 'trail_running', 'walking', 'snow_shoe', 'backcountry_skiing'].map(
    named,
  ),
};

/** "Bici da strada" if the person said so, or else "Ciclismo". */
export function routeKind(route: Pick<PlannedRoute, 'sport' | 'type'>): string {
  return route.type ? activityTypeLabel(route.type) : ROUTE_SPORT_LABELS[route.sport];
}

export const TOO_LARGE = `Il file è troppo grande: al massimo ${MAX_GPX_MEGABYTES} MB.`;

/** What the person was doing when the backend refused, to word the message. */
export type RouteAction = 'load' | 'import' | 'draw' | 'redraw' | 'update' | 'delete';

const FAILED: Record<RouteAction, string> = {
  load: 'Non è stato possibile caricare i percorsi. Riprova.',
  import: 'Non è stato possibile importare il percorso. Riprova.',
  draw: 'Non è stato possibile salvare il percorso. Riprova.',
  redraw: 'Non è stato possibile salvare il percorso. Riprova.',
  update: 'Non è stato possibile modificare il percorso. Riprova.',
  delete: 'Non è stato possibile eliminare il percorso. Riprova.',
};

/** The backend's refusal as a sentence in Italian. */
export function describeRouteError(error: unknown, action: RouteAction): string {
  const status = error instanceof HttpErrorResponse ? error.status : null;
  if (status === 0) {
    return 'Il server non risponde. Riprova tra poco.';
  }
  if (status === 413 && action === 'import') {
    return TOO_LARGE;
  }
  if (status === 422 && action === 'import') {
    return 'Questo file non è un GPX che si può usare: deve contenere un percorso, con al massimo 50.000 punti. Esportalo di nuovo e riprova.';
  }
  if (status === 422 && action === 'update') {
    return `Il nome deve avere da 1 a ${MAX_ROUTE_NAME} caratteri.`;
  }
  if (status === 404 && (action === 'update' || action === 'redraw')) {
    return 'Questo percorso non esiste più.';
  }
  return FAILED[action];
}
