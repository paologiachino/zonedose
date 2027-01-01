import type { FeatureCollection } from 'geojson';
import type { LineLayerSpecification } from 'maplibre-gl';

import { NAVY } from '../../shared/charts/palette';

/** One of the person's segments, as a map shows it. */
export interface MapSegment {
  name: string;
  coordinates: readonly [number, number][];
}

/** A weather station has a number, a webcam a text: no two places have the same. */
export type PlaceId = number | string;

/** A place beside the line, a weather station or a webcam: a button on the map. */
export interface MapPlace {
  kind: 'station' | 'webcam';
  id: PlaceId;
  /** What it is, for who cannot see the map. */
  label: string;
  at: [number, number];
  /** It speaks of the line of the page: the first view of the map has it too. */
  near: boolean;
}

export function segmentsData(segments: readonly MapSegment[]): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: segments.map((s) => ({
      type: 'Feature',
      properties: { name: s.name },
      geometry: { type: 'LineString', coordinates: s.coordinates.map((c) => [...c]) },
    })),
  };
}

/** Navy and light, under the line of the page: `width` larger than it, for those along it to be seen. */
export function segmentsLayer(width: number): LineLayerSpecification {
  return {
    id: 'segments',
    type: 'line',
    source: 'segments',
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': NAVY, 'line-width': width, 'line-opacity': 0.55 },
  };
}

/** Square: the points of interest are drops, the points of a route being planned are round. */
const PLACE =
  'flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border-2 border-navy bg-white text-navy shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-coral aria-expanded:bg-navy aria-expanded:text-white';

/** The sun behind a cloud: the stations measure wind, rain and snow too. */
export const WEATHER =
  'M7 17h7.200a3.200 3.200 0 0 0 .5-6.350A4.700 4.700 0 0 0 5.700 11.600 2.750 2.750 0 0 0 7 17zM4.300 9.300A3.200 3.200 0 0 1 9 5.600M7 1.500v1.300M1.800 6.700h1.300M3.300 3l.95.95M10.700 3l-.95.95';

/** A camera. */
export const WEBCAM =
  'M3.500 6.500h2.700L7.700 4.300h4.600l1.500 2.200h2.700a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1zM10 13.300a2.800 2.800 0 1 0 0-5.600 2.800 2.800 0 0 0 0 5.600z';
const PLACE_SIGNS: Record<MapPlace['kind'], string> = { station: WEATHER, webcam: WEBCAM };

/** The button of a place: for the keyboard too. */
export function placeButton(place: MapPlace, press: () => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = PLACE;
  button.innerHTML = `<svg aria-hidden="true" viewBox="0 0 20 20" class="h-5.5 w-5.5" fill="none"><path d="${PLACE_SIGNS[place.kind]}" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" /></svg>`;
  button.setAttribute('aria-label', place.label);
  button.setAttribute('aria-expanded', 'false');
  button.addEventListener('click', (event) => {
    // Not a click on the map under it
    event.stopPropagation();
    press();
  });
  return button;
}
