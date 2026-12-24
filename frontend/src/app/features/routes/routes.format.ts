/** Words of planned routes, kept pure for the tests. */

import { HttpErrorResponse } from '@angular/common/http';

import { SEGMENT_SPORT_LABELS, SEGMENT_SPORTS } from '../segments/segments.format';
import type { RouteSport } from './routes.service';

/** The largest file and the longest name the backend accepts. */
export const MAX_GPX_MEGABYTES = 5;
export const MAX_ROUTE_NAME = 100;

export const ROUTE_SPORTS: readonly RouteSport[] = [...SEGMENT_SPORTS, 'other'];

export const ROUTE_SPORT_LABELS: Record<RouteSport, string> = {
  ...SEGMENT_SPORT_LABELS,
  other: 'Altro',
};

export const TOO_LARGE = `Il file è troppo grande: al massimo ${MAX_GPX_MEGABYTES} MB.`;

/** What the person was doing when the backend refused, to word the message. */
export type RouteAction = 'load' | 'import' | 'update' | 'delete';

const FAILED: Record<RouteAction, string> = {
  load: 'Non è stato possibile caricare i percorsi. Riprova.',
  import: 'Non è stato possibile importare il percorso. Riprova.',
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
  if (status === 404 && action === 'update') {
    return 'Questo percorso non esiste più.';
  }
  return FAILED[action];
}
