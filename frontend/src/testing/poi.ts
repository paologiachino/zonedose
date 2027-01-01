import type { HttpTestingController } from '@angular/common/http/testing';

import type { Poi, SharedPoi } from '../app/features/poi/poi.service';

/** A made-up point of interest of the person. */
export function poi(changes: Partial<Poi> = {}): Poi {
  return {
    id: 1,
    name: 'Synthetic picnic place',
    kind: 'destination',
    note: null,
    lon: 7.31,
    lat: 45.71,
    altitude_m: 1200,
    osm_ref: null,
    shared: false,
    ...changes,
  };
}

/** One that somebody else shares. */
export function sharedPoi(changes: Partial<SharedPoi> = {}): SharedPoi {
  return {
    id: 50,
    name: 'Synthetic viewpoint',
    kind: 'peak',
    lon: 7.35,
    lat: 45.75,
    altitude_m: null,
    owner: 'Synthetic Friend',
    ...changes,
  };
}

/** A map asks for the person's own, to know where the home is: here there are none. */
export function noPoi(backend: HttpTestingController): void {
  backend
    .match({ method: 'GET', url: '/api/poi' })
    .filter((request) => !request.cancelled)
    .forEach((request) => request.flush([]));
}
